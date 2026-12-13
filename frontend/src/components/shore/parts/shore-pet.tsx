import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { getRarityColor, type Pet } from '@shared/core';

import PetArt, { petSpecies } from '@components/pet/pet-art';
import Icon, { HeartIcon, RingIcon } from '@components/ui/icon';
import type { Layout } from '../layout';
import type { Crowd, Footprint, Walk } from '../roam';
import { gaitOf, PACE, STRIDE, type Gait } from './gait';
import styles from './shore-pet.module.css';

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** How long a pet takes to turn round, facing the viewer halfway, in milliseconds. */
const TURN_MS = 260;

/** Air kept round every walker, in screen pixels, so two never even touch. */
const AIR = 4;
/** How far a walker's name hangs below its feet: the gap, its line, and the time left while it
 *  sleeps (see `.name`). */
const NAME_BELOW = 6 + 15 + 13;
/** About how wide a letter of a name is, at its 12px bold. */
const LETTER = 7.2;

/**
 * The room a walker takes on the islands, in the painting's units, from its pets' names and the size
 * pets are drawn at (`petPx` on screen, `scale` screen pixels to one unit of the painting): its pet,
 * or the pair side by side, or the widest name under them, and above it the pet standing up from
 * its feet. The crowd keeps every walker's room apart from every other's.
 */
export const footprintOf = (names: readonly string[], petPx: number, scale: number): Footprint => {
    const nameHalf = (Math.max(...names.map((name) => name.length)) * LETTER) / 2;
    // A pair stands either side of its point, each pet a hand's width from it, each name under its pet.
    const half = names.length > 1 ? petPx + 5 + Math.max(0, nameHalf - petPx / 2) : Math.max(petPx / 2, nameHalf);
    return { half: (half + AIR) / scale, above: (petPx + AIR) / scale, below: (NAME_BELOW + AIR) / scale };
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
    /** The painting it walks on, the crowd that moves it, the resting point it starts on, and the
     *  room it takes (footprintOf). */
    layout: Layout;
    crowd: Crowd;
    start: string;
    foot: Footprint;
    /** Where the pointer is across the islands, in percent, or null when it is elsewhere. */
    lookX: number | null;
};

/**
 * One of the player's pets on the islands, or a married pair walking side by side. It strolls the
 * paths at its own gait (a moose lumbers, a meerkat scurries, a swan waddles), moved by the crowd,
 * which never lets it meet another pet; between strolls it turns to face the pointer, or a pair
 * with no pointer about turns to face each other. While a pet's battle cooldown runs it sleeps
 * where it lies, with the time left, and its spouse waits beside it. A pet that has levelled up
 * since the player last saw it glows with its new level. It stands on the ground as itself, no
 * frame round it, its rarity a glow at its edges. Tapping a pet opens its sheet.
 */
const ShorePet: React.FC<ShorePetProps> = ({ walkers, layout, crowd, start, foot, lookX }) => {
    const gaits = walkers.map((w) => gaitOf(w.pet));
    // A pair walks at the slower one's pace.
    const pace = Math.min(...gaits.map((gait) => PACE[gait]));
    const who = walkers.map((w) => w.pet.id).join('+');
    const asleep = walkers.some((w) => w.resting !== null);
    const [walk, setWalk] = useState<Walk>(() => ({ at: crowd.at(start), seconds: 0, facingLeft: true, walking: false }));
    useEffect(() => crowd.join(who, start, foot, pace, setWalk), [crowd, who, start, foot, pace]);
    useEffect(() => crowd.setAsleep(who, asleep), [crowd, who, asleep]);
    const spot = useMemo(
        () => ({ x: (walk.at[0] / layout.frame.width) * 100, y: (walk.at[1] / layout.frame.height) * 100 }),
        [walk.at, layout],
    );
    const pair = walkers.length > 1;

    return (
        <div
            className={clsx(styles.walker, walk.walking && styles.walking)}
            style={{
                left: `${spot.x}%`,
                top: `${spot.y}%`,
                transitionDuration: `${walk.seconds}s`,
                // Nearer the bottom of the painting is nearer the viewer, so in front.
                zIndex: Math.round(spot.y * 10),
            }}
        >
            {walkers.map((walker, i) => {
                const sleeping = walker.resting !== null;
                // Walking, a pet faces where it is going. At rest and awake it looks toward the
                // pointer, and with no pointer about, a pair turn to each other.
                const facingLeft = walk.walking
                    ? walk.facingLeft
                    : !sleeping && lookX !== null
                      ? lookX < spot.x
                      : pair
                        ? i === 1
                        : walk.facingLeft;
                return (
                    <PetToken
                        key={walker.pet.id}
                        walker={walker}
                        gait={gaits[i]}
                        walking={walk.walking}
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
    walking: boolean;
    /** Which side of a pair it walks on, or null on its own. */
    side: 'left' | 'right' | null;
    /** The name of the spouse walking beside it. */
    partner: string | null;
    facingLeft: boolean;
};

const PetToken: React.FC<PetTokenProps> = ({ walker, gait, walking, side, partner, facingLeft }) => {
    const { pet, resting, married, risen, onOpen } = walker;
    const asleep = resting !== null;
    // Turning round, it faces the viewer for a moment, with a little hop, rather than flip over:
    // its picture is turned the other way while it faces out, so the flip is never seen.
    const [turning, setTurning] = useState(false);
    const faced = useRef(facingLeft);
    useEffect(() => {
        if (faced.current === facingLeft) return undefined;
        faced.current = facingLeft;
        if (prefersStill()) return undefined;
        setTurning(true);
        const timer = setTimeout(() => setTurning(false), TURN_MS);
        return () => clearTimeout(timer);
    }, [facingLeft]);
    const pose = turning ? 'front' : asleep ? 'sleep' : risen ? 'victory' : partner ? 'love' : 'idle';
    const species = useMemo(() => petSpecies(pet), [pet]);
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
                !facingLeft && !turning && styles.facingRight,
                styles[gait],
                turning && styles.turning,
                asleep && styles.asleep,
            )}
            style={
                {
                    '--rc': getRarityColor(pet.rarity),
                    '--stride': `${STRIDE[gait]}s`,
                    // Each pet breathes at its own tempo and out of step with the others.
                    '--idle-s': `${1.8 + (seedOf(pet.id) % 13) / 10}s`,
                    '--idle-delay': `-${(seedOf(pet.id) % 29) / 10}s`,
                } as React.CSSProperties
            }
            // What a development-only Spine rig reads to stand in for its picture (`shore/rigs.ts`).
            data-pet={pet.id}
            data-species={species ?? undefined}
            data-gait={gait}
            data-pose={pose}
            data-moving={walking && !turning && !asleep ? '' : undefined}
            data-facing={facingLeft ? 'left' : 'right'}
        >
            <button type="button" className={styles.token} onClick={onOpen} aria-haspopup="dialog" aria-label={label}>
                {risen && <span className={styles.halo} aria-hidden />}
                <span className={styles.frame} data-rarity={pet.rarity}>
                    {/* Its step: a breath at rest, its gait's step on the move. */}
                    <span className={styles.gait} data-step>
                        <PetArt
                            pet={pet}
                            fill
                            emojiClassName={styles.emoji}
                            pose={pose}
                            warm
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
