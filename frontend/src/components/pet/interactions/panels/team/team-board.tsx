import clsx from 'clsx';
import { LazyMotion, m } from 'motion/react';
import React, { useRef, useState } from 'react';

import PetArt from '@components/pet/pet-art';

import type { ArtPet } from './art';
import styles from './index.module.css';

const COL_NAMES = ['back', 'middle', 'front'] as const;
const ROW_NAMES = ['top', 'middle', 'bottom'] as const;

/** Motion's drag and layout features, fetched the first time a tactics table appears. */
const loadDragFeatures = () => import('./drag-features').then((mod) => mod.default);

type Tile = { col: number; row: number };

/**
 * The zone tile under a point on the screen, if it belongs to `zone`. Pets are looked through,
 * since the one being carried is over the point and still belongs to the tile it came from.
 */
const tileAt = (zone: HTMLElement | null, x: number, y: number): Tile | null => {
    for (const el of document.elementsFromPoint(x, y)) {
        if (el.closest('[data-token]')) continue;
        const tile = el.closest<HTMLElement>('[data-col]');
        if (tile && zone?.contains(tile)) return { col: Number(tile.dataset.col), row: Number(tile.dataset.row) };
    }
    return null;
};

/** Where a pointer, mouse or touch event happened, on the screen. */
const pointOf = (event: MouseEvent | TouchEvent | PointerEvent) =>
    'changedTouches' in event ? event.changedTouches[0] : event;

/** A tile's place in its own zone, as words: 'front column, top row'. */
export const positionLabel = (col: number, row: number) => `${COL_NAMES[col]} column, ${ROW_NAMES[row]} row`;

export interface ZoneMember {
    petId: string;
    col: number;
    row: number;
    art: ArtPet;
    label: string;
    sub?: string;
}

export interface ZoneGridProps {
    members: ZoneMember[];
    /** 0 draws the zone facing right (front on the right), 1 mirrored, as the two sides face. */
    side: 0 | 1;
    selectedPetId?: string | null;
    /** Tapping a pet, which selects it to show its details. Omit for a zone nobody selects in. */
    onPetClick?: (petId: string) => void;
    /** Tapping an empty tile. Pass it only while a move is possible: it moves the selected pet. */
    onEmptyClick?: (col: number, row: number) => void;
    /** A pet dragged onto a tile. Dropped onto another pet, the two swap. */
    onDropPet?: (petId: string, col: number, row: number) => void;
    label: string;
    /** Draws every tile as unknown, for a defender's zone the attacker may not see. */
    concealed?: boolean;
    /** Its pets stand whole on their tiles, for a zone laid on the arena's floor in perspective
     *  (the team challenge's battlefield) rather than one seen from above. */
    standing?: boolean;
}

/**
 * One side's 3×3 zone, drawn as a tactics table: slots set into a wooden frame. Tapping a pet
 * selects it, and tapping an empty tile then moves it there. A pet can also be picked up and
 * dragged, by mouse or by touch, to any tile; dropped on another pet, the two swap. Either way
 * the pet glides to its new tile. Tapping a pet never moves anything, so selecting a pet to read
 * its details cannot rearrange the zone by accident. Every interactive tile is a button with a
 * spoken position, so all of it works from a keyboard.
 */
export const ZoneGrid: React.FC<ZoneGridProps> = ({ members, side, selectedPetId, onPetClick, onEmptyClick, onDropPet, label, concealed = false, standing = false }) => {
    const columns = side === 0 ? [0, 1, 2] : [2, 1, 0];
    const zone = useRef<HTMLDivElement>(null);
    // The pet being carried, and the tile it would land on if let go now.
    const [carried, setCarried] = useState<string | null>(null);
    const [over, setOver] = useState<Tile | null>(null);
    // A drag ends with a click on the tile it started from; this keeps that click from
    // selecting the pet as if it had been tapped.
    const justDragged = useRef(false);
    if (concealed) {
        return (
            <div className={styles.zone} role="img" aria-label={label}>
                {Array.from({ length: 9 }, (_, i) => (
                    <div key={i} className={[styles.tile, styles.concealed].join(' ')} aria-hidden>
                        <span className={styles.unknownMark}>?</span>
                    </div>
                ))}
            </div>
        );
    }
    return (
        <LazyMotion features={loadDragFeatures}>
            <div ref={zone} className={clsx(styles.zone, styles.table)} role="group" aria-label={label}>
                {[0, 1, 2].map((row) =>
                    columns.map((col) => {
                        const member = members.find((m) => m.col === col && m.row === row);
                        const className = clsx(
                            styles.tile,
                            member && styles.occupied,
                            member && side === 1 && styles.rival,
                            member && member.petId === selectedPetId && styles.selected,
                            member && member.petId === carried && styles.lifting,
                            carried && over?.col === col && over.row === row && styles.dropTarget,
                        );
                        const position = positionLabel(col, row);
                        // The pet itself is a token that can be picked up. Its layout id lets it
                        // glide from its old tile to its new one, however it got there.
                        const content = member ? (
                            <m.span
                                data-token
                                className={clsx(styles.token, onDropPet && styles.draggable)}
                                layoutId={`zone-${side}-${member.petId}`}
                                drag={Boolean(onDropPet)}
                                dragSnapToOrigin
                                dragMomentum={false}
                                whileDrag={{ scale: 1.15 }}
                                onDragStart={() => {
                                    justDragged.current = true;
                                    setCarried(member.petId);
                                }}
                                onDrag={(event) => {
                                    const { clientX, clientY } = pointOf(event);
                                    const tile = tileAt(zone.current, clientX, clientY);
                                    setOver((prev) => (prev?.col === tile?.col && prev?.row === tile?.row ? prev : tile));
                                }}
                                onDragEnd={(event) => {
                                    const { clientX, clientY } = pointOf(event);
                                    const tile = tileAt(zone.current, clientX, clientY);
                                    setCarried(null);
                                    setOver(null);
                                    setTimeout(() => {
                                        justDragged.current = false;
                                    }, 0);
                                    if (tile && (tile.col !== col || tile.row !== row)) onDropPet?.(member.petId, tile.col, tile.row);
                                }}
                            >
                                <span className={styles.tokenArt} aria-hidden>
                                    <PetArt pet={member.art} mirror={side === 0} whole={standing} />
                                </span>
                                <span className={styles.tokenName}>{member.label}</span>
                                {member.sub && <span className={styles.tokenSub}>{member.sub}</span>}
                            </m.span>
                        ) : null;
                        const tapped = member
                            ? onPetClick && (() => onPetClick(member.petId))
                            : onEmptyClick && (() => onEmptyClick(col, row));
                        const onClick =
                            tapped &&
                            (() => {
                                if (justDragged.current) return;
                                tapped();
                            });
                        if (!onClick) {
                            return (
                                <div
                                    key={`${col}-${row}`}
                                    className={className}
                                    data-col={col}
                                    data-row={row}
                                    aria-label={member ? `${member.label}, ${position}` : `Empty, ${position}`}
                                >
                                    {content}
                                </div>
                            );
                        }
                        return (
                            <button
                                key={`${col}-${row}`}
                                type="button"
                                className={className}
                                data-col={col}
                                data-row={row}
                                aria-label={member ? `${member.label}, ${position}` : `Move here: ${position}`}
                                aria-pressed={member ? member.petId === selectedPetId : undefined}
                                onClick={onClick}
                            >
                                {content}
                            </button>
                        );
                    }),
                )}
            </div>
        </LazyMotion>
    );
};

export interface BoardFighter {
    side: 0 | 1;
    slot: number;
    x: number;
    row: number;
    art: ArtPet;
    name: string;
    hp: number;
    startHp: number;
    /** Shown in place of the HP readout, for a fighter whose HP is not known yet. */
    note?: string;
}

export interface BattleBoardProps {
    fighters: BoardFighter[];
    actor?: { side: 0 | 1; slot: number } | null;
    victim?: { side: 0 | 1; slot: number } | null;
    /** A side whose half is drawn as unknown, for defenders not yet revealed. */
    concealedSide?: 0 | 1;
    /** Drawn over the victim's head, such as the strike's damage pop. */
    victimPop?: React.ReactNode;
}

/** The Pulse's crystal, floating over the line between the two zones as the fight's mockup paints
 *  it: every battle is seeded from its beat. Drawn here rather than painted, so it can glow. */
const FieldCrystal: React.FC = () => (
    <span className={styles.fightCrystal} aria-hidden>
        <svg viewBox="0 0 40 96">
            <defs>
                <linearGradient id="fight-crystal-l" x1="0" x2="1">
                    <stop offset="0" stopColor="#dff6ff" />
                    <stop offset="1" stopColor="#6fc4ff" />
                </linearGradient>
                <linearGradient id="fight-crystal-r" x1="0" x2="1">
                    <stop offset="0" stopColor="#3f8fe8" />
                    <stop offset="1" stopColor="#2a5fc0" />
                </linearGradient>
            </defs>
            <path d="M20 2 L6 40 L20 94 Z" fill="url(#fight-crystal-l)" />
            <path d="M20 2 L34 40 L20 94 Z" fill="url(#fight-crystal-r)" />
            <path d="M20 2 L6 40 L20 46 L34 40 Z" fill="#f4fbff" opacity="0.55" />
            <path d="M20 2 L6 40 L20 94 L34 40 Z" fill="none" stroke="#eafaff" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
    </span>
);

/**
 * The 6×3 battle map, read-only, laid on the arena's floor in perspective as the team fight's
 * mockup lays it: the attackers' zone on the left (front at the centre line), the defenders' on
 * the right, the Pulse's crystal floating over the line between them (beating while a side is still
 * hidden, as the fight waits on the Pulse). Each pet stands upright on
 * a glowing ring in its side's colour, with its name and health over its head.
 *
 * Every fighter's tile names it (`data-fighter`). Its picture (`data-art`) is what the page's own
 * strikes move while there is no stage, and `data-spot`, a box at its feet that nothing moves, is
 * where the stage stands the pet as the screen shows it (`StageOptions.anchor`). The box is smaller
 * than the picture, because the stage draws the animal itself a third taller than the box it is
 * given, while the picture is the animal with the room round it.
 */
export const BattleBoard: React.FC<BattleBoardProps> = ({ fighters, actor, victim, concealedSide, victimPop }) => (
    <div className={clsx(styles.fightField, concealedSide !== undefined && styles.fightWaiting)} role="img" aria-label="Battle map">
        <div className={styles.fieldStage}>
            <div className={clsx(styles.fieldPlane, styles.fightPlane)}>
                {([0, 1] as const).map((side) => (
                    <React.Fragment key={side}>
                        {side === 1 && (
                            <span className={styles.fieldLine} aria-hidden>
                                <FieldCrystal />
                            </span>
                        )}
                        <div className={styles.zone}>
                            {[0, 1, 2].map((row) =>
                                (side === 0 ? [0, 1, 2] : [3, 4, 5]).map((x) => {
                                    if (concealedSide === side) {
                                        return (
                                            <div key={`${x}-${row}`} className={clsx(styles.tile, styles.concealed)} aria-hidden>
                                                <span className={styles.unknownMark}>?</span>
                                            </div>
                                        );
                                    }
                                    const f = fighters.find((p) => p.x === x && p.row === row);
                                    if (!f) return <div key={`${x}-${row}`} className={styles.tile} />;
                                    const is = (who?: { side: 0 | 1; slot: number } | null) => who?.side === f.side && who.slot === f.slot;
                                    const out = f.hp <= 0;
                                    const pct = f.startHp > 0 ? Math.max(0, Math.round((f.hp / f.startHp) * 100)) : 0;
                                    return (
                                        <div
                                            key={`${x}-${row}`}
                                            className={clsx(
                                                styles.tile,
                                                styles.occupied,
                                                f.side === 1 && styles.rival,
                                                out && styles.knockedOut,
                                                is(actor) && styles.actor,
                                                is(victim) && styles.victim,
                                            )}
                                            data-fighter={`${f.side}-${f.slot}`}
                                            title={f.note ? f.name : `${f.name}: ${f.hp}/${f.startHp} HP`}
                                        >
                                            <span className={styles.fightRing} aria-hidden />
                                            <span className={clsx(styles.token, styles.fightToken)}>
                                                {/* Its name and health over its head, as a game shows them. */}
                                                <span className={styles.fightTag}>
                                                    <span className={styles.fightName}>{f.name}</span>
                                                    <span className={styles.fightHp}>
                                                        <b>HP</b>
                                                        <span className={styles.hpTrack}>
                                                            <span className={styles.hpFill} style={{ width: `${pct}%` }} />
                                                        </span>
                                                    </span>
                                                    <span className={styles.fightHpText}>
                                                        {f.note ?? (out ? 'K.O.' : `${f.hp} / ${f.startHp}`)}
                                                    </span>
                                                </span>
                                                <span className={styles.tokenArt}>
                                                    <span className={styles.fightArt} data-art>
                                                        <PetArt pet={f.art} mirror={f.side === 0} whole />
                                                    </span>
                                                    <span className={styles.fightSpot} data-spot />
                                                </span>
                                                {is(victim) && victimPop}
                                            </span>
                                        </div>
                                    );
                                }),
                            )}
                        </div>
                    </React.Fragment>
                ))}
            </div>
        </div>
    </div>
);
