import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { getRarityColor, type Pet } from '@shared/core';

import PetArt from '@components/pet/pet-art';
import Icon, { HeartIcon, RingIcon } from '@components/ui/icon';
import styles from './shore-pet.module.css';

type Spot = { x: number; y: number };
/** The strip of sand pets walk on, in percent of the scene's height. */
export type Lane = { min: number; max: number };
/** How far across the scene pets may walk, in percent of its width. */
export type Reach = { min: number; max: number };

/** The whole width of the scene, less a margin at each side. */
const FULL_REACH: Reach = { min: 6, max: 94 };

/** The stretch of beach a group keeps to: its own columns, less a margin, so two groups never
 *  wander into each other however long the page stays open. A pair keeps to two columns. */
type Band = { min: number; max: number };

const bandFor = (slot: number, span: number, slots: number, reach: Reach): Band => {
    const width = (reach.max - reach.min) / Math.max(slots, 1);
    const left = reach.min + slot * width;
    return { min: left + width * span * 0.2, max: left + width * span * 0.8 };
};

/** A stable starting spot from the pet's id, so a re-render never teleports anyone. */
const startSpot = (id: string, band: Band, lane: Lane): Spot => {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return { x: (band.min + band.max) / 2, y: lane.min + ((h % 100) / 100) * (lane.max - lane.min) };
};

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

type Walk = { spot: Spot; seconds: number; facingLeft: boolean; walking: boolean };

/**
 * A short stroll, a rest of a few seconds, then another stroll. Slow on purpose: the
 * Shore should feel lived in, not busy. Never moves under reduced motion.
 */
const useWander = (start: Spot, band: Band, lane: Lane, asleep: boolean): Walk => {
    const [walk, setWalk] = useState<Walk>({ spot: start, seconds: 0, facingLeft: false, walking: false });
    const spot = useRef(start);

    useEffect(() => {
        // A sleeping pet stays where it lay down, and wakes into its next stroll.
        if (asleep) {
            setWalk((w) => ({ ...w, walking: false }));
            return;
        }
        if (prefersStill()) return;
        let timer: ReturnType<typeof setTimeout>;
        const stroll = () => {
            const from = spot.current;
            const x = Math.min(band.max, Math.max(band.min, from.x + (Math.random() - 0.5) * (band.max - band.min)));
            const y = Math.min(lane.max, Math.max(lane.min, from.y + (Math.random() - 0.5) * 5));
            const seconds = Math.max(4, Math.hypot(x - from.x, (y - from.y) * 2) * 0.9);
            spot.current = { x, y };
            setWalk({ spot: { x, y }, seconds, facingLeft: x < from.x, walking: true });
            timer = setTimeout(rest, seconds * 1000);
        };
        const rest = () => {
            setWalk((w) => ({ ...w, walking: false }));
            timer = setTimeout(stroll, 3000 + Math.random() * 6000);
        };
        timer = setTimeout(stroll, 1000 + Math.random() * 4000);
        return () => clearTimeout(timer);
    }, [band.min, band.max, lane, asleep]);

    return walk;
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
    /** The first of the beach's columns the group keeps to, and how many there are. */
    slot: number;
    slots: number;
    lane: Lane;
    /** How far across the scene the pets may walk; the whole width by default. */
    reach?: Reach;
    /** Where the pointer is across the beach, in percent, or null when it is elsewhere. */
    lookX: number | null;
};

/**
 * One of the player's pets on the sand, or a married pair walking side by side. It strolls,
 * and between strolls it turns to face the pointer, or a pair with no pointer about turns to
 * face each other. While a pet's battle cooldown runs it sleeps where it lies, with the time
 * left, and its spouse waits beside it. A pet that has levelled up since the player last saw
 * it glows with its new level. It stands on the sand as itself, no frame round it, its rarity a
 * glow at its edges and pooled at its feet. Tapping a pet opens its sheet.
 */
const ShorePet: React.FC<ShorePetProps> = ({ walkers, slot, slots, lane, reach = FULL_REACH, lookX }) => {
    const band = bandFor(slot, walkers.length, slots, reach);
    const [start] = useState(() => startSpot(walkers[0].pet.id, band, lane));
    const walk = useWander(start, band, lane, walkers.some((w) => w.resting !== null));
    const pair = walkers.length > 1;

    return (
        <div
            className={clsx(styles.walker, walk.walking && styles.walking)}
            style={{ left: `${walk.spot.x}%`, top: `${walk.spot.y}%`, transitionDuration: `${walk.seconds}s` }}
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
    /** Which side of a pair it walks on, or null on its own. */
    side: 'left' | 'right' | null;
    /** The name of the spouse walking beside it. */
    partner: string | null;
    facingLeft: boolean;
};

const PetToken: React.FC<PetTokenProps> = ({ walker, side, partner, facingLeft }) => {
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
                facingLeft && styles.facingLeft,
                asleep && styles.asleep,
            )}
            style={{ '--rc': getRarityColor(pet.rarity) } as React.CSSProperties}
        >
            <button type="button" className={styles.token} onClick={onOpen} aria-haspopup="dialog" aria-label={label}>
                {risen && <span className={styles.halo} aria-hidden />}
                <span className={styles.frame} data-rarity={pet.rarity}>
                    <PetArt
                        pet={pet}
                        fill
                        emojiClassName={styles.emoji}
                        pose={asleep ? 'sleep' : risen ? 'victory' : partner ? 'love' : 'idle'}
                    />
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
