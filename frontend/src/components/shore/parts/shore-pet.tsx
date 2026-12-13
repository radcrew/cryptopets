import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { getRarityColor, type Pet } from '@shared/core';

import PetArt from '@components/pet/pet-art';
import Icon, { HeartIcon, RingIcon } from '@components/ui/icon';
import type { Layout, Point } from '../layout';
import { strollFrom, type Claims, type Walkway } from '../roam';
import { gaitOf, PACE, type Gait } from './gait';
import styles from './shore-pet.module.css';

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Where a walker is, in percent of the painting, and how it is getting there. */
type Roam = { spot: { x: number; y: number }; seconds: number; easing: string; facingLeft: boolean; walking: boolean };

/** A short rest between strolls, in milliseconds. */
const restFor = () => 4000 + Math.random() * 8000;

/**
 * A walker's life on the paths: it rests on its point, then strolls a few links along the paths to
 * a resting point no other pet holds, at its gait's pace, one link at a time, and rests again. It
 * only ever moves along a link, so it never leaves the ground. A sleeping pet stays where it lay
 * down, and nothing moves under reduced motion.
 */
const useRoam = (layout: Layout, walkway: Walkway, start: string, claims: Claims, who: string, pace: number, asleep: boolean): Roam => {
    const percent = ([x, y]: Point) => ({ x: (x / layout.frame.width) * 100, y: (y / layout.frame.height) * 100 });
    const [roam, setRoam] = useState<Roam>(() => ({
        spot: percent(walkway.at(start)),
        seconds: 0,
        easing: 'linear',
        facingLeft: true,
        walking: false,
    }));
    /** The point it stands on or is walking to, and the resting point it holds. */
    const here = useRef(start);
    const held = useRef(start);

    useEffect(() => {
        claims.take(start, who);
        return () => claims.leave(held.current, who);
    }, [claims, start, who]);

    useEffect(() => {
        if (asleep) {
            setRoam((r) => ({ ...r, walking: false }));
            return undefined;
        }
        if (prefersStill()) return undefined;
        let timer: ReturnType<typeof setTimeout>;
        const leg = (route: readonly string[], i: number) => {
            if (i >= route.length) {
                setRoam((r) => ({ ...r, walking: false }));
                timer = setTimeout(stroll, restFor());
                return;
            }
            const [fx, fy] = walkway.at(route[i - 1]);
            const [tx, ty] = walkway.at(route[i]);
            const seconds = Math.max(0.5, Math.hypot(tx - fx, ty - fy) / pace);
            const first = i === 1;
            const last = i === route.length - 1;
            here.current = route[i];
            setRoam((r) => ({
                spot: percent([tx, ty]),
                seconds,
                // One smooth walk from start to stop, not a stop at every point on the way.
                easing: first && last ? 'ease-in-out' : first ? 'ease-in' : last ? 'ease-out' : 'linear',
                // Straight up or down a bridge, it keeps facing the way it was.
                facingLeft: Math.abs(tx - fx) < 4 ? r.facingLeft : tx < fx,
                walking: true,
            }));
            timer = setTimeout(() => leg(route, i + 1), seconds * 1000);
        };
        const stroll = () => {
            const route = strollFrom(walkway, here.current, (point) => claims.free(point, who));
            if (route.length < 2) {
                timer = setTimeout(stroll, restFor());
                return;
            }
            claims.leave(held.current, who);
            held.current = route[route.length - 1];
            claims.take(held.current, who);
            leg(route, 1);
        };
        timer = setTimeout(stroll, 1500 + Math.random() * 6000);
        return () => clearTimeout(timer);
        // `percent` reads only the layout, which is listed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asleep, walkway, claims, who, pace, layout]);

    return roam;
};

/** A steady number from a pet's id, so its idle breath keeps one tempo across renders. */
const seedOf = (id: string) => {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h;
};

export type ShoreWalker = {
    pet: Pet;
    /** How long its battle cooldown has left, while one runs: it sleeps until then. */
    resting: string | null;
    /** Whether it is married, whether or not its spouse walks beside it. */
    married: boolean;
    /** Whether it has levelled up since the player last saw it. */
    risen: boolean;
    /** Opens the pet's sheet. */
    onOpen: () => void;
};

type ShorePetProps = {
    /** One pet, or a married pair, who walk together. */
    walkers: readonly ShoreWalker[];
    /** The painting it walks on, its paths, and the resting point it starts on. */
    layout: Layout;
    walkway: Walkway;
    start: string;
    /** The resting points the walkers hold, shared by all of them. */
    claims: Claims;
    /** Where the pointer is across the islands, in percent, or null when it is elsewhere. */
    lookX: number | null;
};

/**
 * One of the player's pets on the islands, or a married pair walking side by side. It strolls the
 * paths at its own gait (a moose lumbers, a meerkat scurries, a swan waddles), and between strolls
 * it turns to face the pointer, or a pair with no pointer about turns to face each other. While a
 * pet's battle cooldown runs it sleeps where it lies, with the time left, and its spouse waits
 * beside it. A pet that has levelled up since the player last saw it glows with its new level. It
 * stands on the ground as itself, no frame round it, its rarity a glow at its edges. Tapping a pet
 * opens its sheet.
 */
const ShorePet: React.FC<ShorePetProps> = ({ walkers, layout, walkway, start, claims, lookX }) => {
    const gaits = walkers.map((w) => gaitOf(w.pet));
    // A pair walks at the slower one's pace.
    const pace = Math.min(...gaits.map((gait) => PACE[gait]));
    const who = walkers.map((w) => w.pet.id).join('+');
    const walk = useRoam(layout, walkway, start, claims, who, pace, walkers.some((w) => w.resting !== null));
    const pair = walkers.length > 1;

    return (
        <div
            className={clsx(styles.walker, walk.walking && styles.walking)}
            style={{
                left: `${walk.spot.x}%`,
                top: `${walk.spot.y}%`,
                transitionDuration: `${walk.seconds}s`,
                transitionTimingFunction: walk.easing,
                // Nearer the bottom of the painting is nearer the viewer, so in front.
                zIndex: Math.round(walk.spot.y * 10),
            }}
        >
            {walkers.map((walker, i) => {
                const asleep = walker.resting !== null;
                // Walking, a pet faces where it is going. At rest and awake it looks toward the
                // pointer, and with no pointer about, a pair turn to each other.
                const facingLeft = walk.walking
                    ? walk.facingLeft
                    : !asleep && lookX !== null
                      ? lookX < walk.spot.x
                      : pair
                        ? i === 1
                        : walk.facingLeft;
                return (
                    <PetToken
                        key={walker.pet.id}
                        walker={walker}
                        gait={gaits[i]}
                        side={pair ? (i === 0 ? 'left' : 'right') : null}
                        partner={pair ? walkers[1 - i].pet.name : null}
                        facingLeft={facingLeft}
                    />
                );
            })}
            {pair && (
                <span className={styles.heart} aria-hidden>
                    <Icon as={HeartIcon} glow="none" noGap />
                </span>
            )}
        </div>
    );
};

type PetTokenProps = {
    walker: ShoreWalker;
    gait: Gait;
    /** Which side of a pair it walks on, or null on its own. */
    side: 'left' | 'right' | null;
    /** The name of the spouse walking beside it. */
    partner: string | null;
    facingLeft: boolean;
};

const PetToken: React.FC<PetTokenProps> = ({ walker, gait, side, partner, facingLeft }) => {
    const { pet, resting, married, risen, onOpen } = walker;
    const asleep = resting !== null;
    const label = [
        `${pet.name}, level ${pet.level}`,
        risen && 'just levelled up',
        partner ? `married to ${partner}` : married && 'married',
        asleep && `resting for ${resting}`,
    ]
        .filter(Boolean)
        .join(', ');

    return (
        <div
            className={clsx(
                styles.pet,
                side === 'left' && styles.pairLeft,
                side === 'right' && styles.pairRight,
                // Every picture faces left, so a pet facing right is turned round.
                !facingLeft && styles.facingRight,
                styles[gait],
                asleep && styles.asleep,
            )}
            style={
                {
                    '--rc': getRarityColor(pet.rarity),
                    // Each pet breathes at its own tempo and out of step with the others.
                    '--idle-s': `${1.8 + (seedOf(pet.id) % 13) / 10}s`,
                    '--idle-delay': `-${(seedOf(pet.id) % 29) / 10}s`,
                } as React.CSSProperties
            }
        >
            <button type="button" className={styles.token} onClick={onOpen} aria-haspopup="dialog" aria-label={label}>
                {risen && <span className={styles.halo} aria-hidden />}
                <span className={styles.frame} data-rarity={pet.rarity}>
                    {/* Its step: a breath at rest, its gait's step on the move. */}
                    <span className={styles.gait}>
                        <PetArt
                            pet={pet}
                            fill
                            emojiClassName={styles.emoji}
                            pose={asleep ? 'sleep' : risen ? 'victory' : partner ? 'love' : 'idle'}
                        />
                    </span>
                </span>
                {risen && (
                    <span className={styles.levelUp} aria-hidden>
                        Lv {pet.level}
                    </span>
                )}
                {married && !partner && (
                    <span className={styles.ring} aria-hidden>
                        <Icon as={RingIcon} glow="none" noGap />
                    </span>
                )}
                {asleep && (
                    <span className={styles.zzz} aria-hidden>
                        <i>z</i>
                        <i>z</i>
                        <i>Z</i>
                    </span>
                )}
                <span className={styles.name}>
                    {pet.name}
                    {asleep && <small>{resting}</small>}
                </span>
            </button>
        </div>
    );
};

export default ShorePet;
