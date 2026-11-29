import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { getRarityColor, type Pet } from '@shared/core';

import PetArt from '@components/pet/pet-art';
import styles from './shore-pet.module.css';

/** The width of the beach pets walk across, in percent of the scene. */
const X_MIN = 6;
const X_MAX = 94;

type Spot = { x: number; y: number };
/** The strip of sand pets walk on, in percent of the scene's height. */
export type Lane = { min: number; max: number };

/** The stretch of beach a pet keeps to: its own column, less a margin, so two pets never
 *  wander into each other however long the page stays open. */
type Band = { min: number; max: number };

const bandFor = (index: number, count: number): Band => {
    const width = (X_MAX - X_MIN) / Math.max(count, 1);
    const left = X_MIN + index * width;
    return { min: left + width * 0.2, max: left + width * 0.8 };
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

type ShorePetProps = {
    pet: Pet;
    index: number;
    count: number;
    lane: Lane;
    /** Opens the pet's sheet. */
    onOpen: () => void;
    /** How long its battle cooldown has left, while one runs: it sleeps until then. */
    resting: string | null;
    /** Where the pointer is across the beach, in percent, or null when it is elsewhere. */
    lookX: number | null;
};

/**
 * One of the player's pets on the sand. It strolls, and between strolls it turns to face the
 * pointer; while its battle cooldown runs it sleeps where it lies, with the time left. Its
 * frame is drawn in its rarity's material (styles/rarity.css). Tapping it opens its sheet.
 */
const ShorePet: React.FC<ShorePetProps> = ({ pet, index, count, lane, onOpen, resting, lookX }) => {
    const band = bandFor(index, count);
    const [start] = useState(() => startSpot(pet.id, band, lane));
    const asleep = resting !== null;
    const walk = useWander(start, band, lane, asleep);
    const color = getRarityColor(pet.rarity);
    // Walking, it faces where it is going; at rest and awake, it looks toward the pointer.
    const facingLeft = !walk.walking && !asleep && lookX !== null ? lookX < walk.spot.x : walk.facingLeft;

    return (
        <div
            className={clsx(
                styles.pet,
                walk.walking && styles.walking,
                facingLeft && styles.facingLeft,
                asleep && styles.asleep,
            )}
            style={
                {
                    left: `${walk.spot.x}%`,
                    top: `${walk.spot.y}%`,
                    transitionDuration: `${walk.seconds}s`,
                    '--rc': color,
                } as React.CSSProperties
            }
        >
            <button
                type="button"
                className={styles.token}
                onClick={onOpen}
                aria-haspopup="dialog"
                aria-label={`${pet.name}, level ${pet.level}${asleep ? `, resting for ${resting}` : ''}`}
            >
                <span className={styles.frame} data-rarity={pet.rarity}>
                    <PetArt pet={pet} fill emojiClassName={styles.emoji} />
                </span>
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
