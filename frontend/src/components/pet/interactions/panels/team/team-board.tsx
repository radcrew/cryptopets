import clsx from 'clsx';
import { LazyMotion, m } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import FieldCrystal from '@components/game/field-crystal';
import { itemImageUrl } from '@components/item/item-art';
import PetArt from '@components/pet/pet-art';
import { describeItemEffect, getItemRarityColor, type ItemDefinition } from '@shared/core';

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

/** How far a press must move before it picks a standing pet up, so a tap still selects it. */
const LIFT_PX = 6;

/** A standing pet being carried: which, where the pointer is, and how big it stands. */
type Carry = { petId: string; from: Tile; x: number; y: number; width: number; height: number; art: ArtPet; mirror: boolean };

/** A tile's place in its own zone, as words: 'front column, top row'. */
export const positionLabel = (col: number, row: number) => `${COL_NAMES[col]} column, ${ROW_NAMES[row]} row`;

export interface ZoneMember {
    petId: string;
    col: number;
    row: number;
    art: ArtPet;
    label: string;
    sub?: string;
    /** What it wears, drawn as small icons under its name, each in its item's tier colour. */
    gear?: readonly ItemDefinition[];
}

/** A pet's gear on its tile: each item's picture in a ring of its tier's colour, named on hover. */
const GearPips: React.FC<{ gear: readonly ItemDefinition[] }> = ({ gear }) => (
    <span className={styles.tokenGear} aria-label={`Wears ${gear.map((item) => item.name).join(', ')}`}>
        {gear.map((item) => {
            const src = itemImageUrl(item.itemType);
            return (
                <span
                    key={item.itemType}
                    className={styles.gearPip}
                    style={{ '--rarity': getItemRarityColor(item.rarity) } as React.CSSProperties}
                    title={describeItemEffect(item.effect) ? `${item.name}: ${describeItemEffect(item.effect)}` : item.name}
                >
                    {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : null}
                </span>
            );
        })}
    </span>
);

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

    // A standing pet is carried as a copy over the page, not moved inside the floor. The floor is
    // tilted in 3D and each pet is turned back upright on it, so a drag that moved the pet there
    // moved it straight up and down the screen rather than along the floor: carried towards the
    // viewer it sank through the floor and cut the tiles in front, carried away it floated off
    // the tile under the pointer. The copy stands with its feet on the pointer instead, and the
    // floor only lights the tile it would land on.
    const press = useRef<{ petId: string; from: Tile; x: number; y: number; width: number; height: number; art: ArtPet; lifted: boolean } | null>(null);
    const [carry, setCarry] = useState<Carry | null>(null);
    useEffect(() => {
        if (!standing || !onDropPet) return undefined;
        const move = (event: PointerEvent) => {
            const p = press.current;
            if (!p) return;
            if (!p.lifted && Math.hypot(event.clientX - p.x, event.clientY - p.y) < LIFT_PX) return;
            p.lifted = true;
            event.preventDefault();
            setCarry({ petId: p.petId, from: p.from, x: event.clientX, y: event.clientY, width: p.width, height: p.height, art: p.art, mirror: side === 0 });
            setCarried(p.petId);
            const tile = tileAt(zone.current, event.clientX, event.clientY);
            setOver((prev) => (prev?.col === tile?.col && prev?.row === tile?.row ? prev : tile));
        };
        const end = (event: PointerEvent) => {
            const p = press.current;
            press.current = null;
            if (!p?.lifted) return;
            const tile = event.type === 'pointerup' ? tileAt(zone.current, event.clientX, event.clientY) : null;
            justDragged.current = true;
            setTimeout(() => {
                justDragged.current = false;
            }, 0);
            setCarry(null);
            setCarried(null);
            setOver(null);
            if (tile && (tile.col !== p.from.col || tile.row !== p.from.row)) onDropPet(p.petId, tile.col, tile.row);
        };
        window.addEventListener('pointermove', move, { passive: false });
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
        return () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
        };
    }, [standing, onDropPet, side]);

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
                                className={clsx(
                                    styles.token,
                                    onDropPet && styles.draggable,
                                    carry?.petId === member.petId && styles.carriedAway,
                                )}
                                layoutId={`zone-${side}-${member.petId}`}
                                // Standing on the tilted floor, a pet is carried as a copy over the
                                // page (above); seen from above, Motion moves the pet itself.
                                drag={Boolean(onDropPet) && !standing}
                                dragSnapToOrigin
                                dragMomentum={false}
                                whileDrag={{ scale: 1.15 }}
                                onPointerDown={
                                    standing && onDropPet
                                        ? (event: React.PointerEvent<HTMLSpanElement>) => {
                                              if (event.button !== 0) return;
                                              const rect = event.currentTarget.getBoundingClientRect();
                                              press.current = {
                                                  petId: member.petId,
                                                  from: { col, row },
                                                  x: event.clientX,
                                                  y: event.clientY,
                                                  width: rect.width,
                                                  height: rect.height,
                                                  art: member.art,
                                                  lifted: false,
                                              };
                                          }
                                        : undefined
                                }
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
                                {member.gear && member.gear.length > 0 && <GearPips gear={member.gear} />}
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
            {carry &&
                createPortal(
                    <span
                        className={styles.dragGhost}
                        aria-hidden
                        style={{
                            width: carry.width,
                            height: carry.height,
                            // Its feet, the foot of its box, on the pointer.
                            transform: `translate(${carry.x - carry.width / 2}px, ${carry.y - carry.height * 0.92}px)`,
                        }}
                    >
                        <PetArt pet={carry.art} mirror={carry.mirror} whole fill />
                    </span>,
                    document.body,
                )}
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
        <div className={styles.fieldStage} data-camera>
            {/* Laid within the arena painting's floor, edge to edge (usePaintedFloor). */}
            <div className={clsx(styles.fieldPlane, styles.fightPlane)} data-ground>
                {([0, 1] as const).map((side) => (
                    <React.Fragment key={side}>
                        {side === 1 && (
                            <span className={styles.fieldLine} aria-hidden>
                                <FieldCrystal className={styles.fightCrystal} />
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
                                                {/* Its name and health over its head, as a game shows them.
                                                    While the stage draws the pets, `FightTags` shows a copy
                                                    of this over the stage, standing where this one stands. */}
                                                <span className={styles.fightTag} data-tag>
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

type Box = { left: number; top: number; width: number };
type TagPlace = Box & { key: string };

/**
 * Every fighter's name and health, drawn over the Phaser stage while it draws the pets.
 *
 * The map's own tags stand inside the tilted floor, under the stage's canvas, so once the stage
 * drew the pets, a pet standing in front of another covered the other's tag: three pets in one
 * line showed one health bar. These copies stand in a layer above the canvas, each where the map's
 * own tag stands on the screen, measured from it, so nothing the stage draws can cover them. The
 * layer stands over the field's camera frame (`data-camera`), the size container the map's own tags
 * take their type size from, so the copies are lettered the same.
 */
export const FightTags: React.FC<{ board: HTMLElement | null; fighters: BoardFighter[] }> = ({ board, fighters }) => {
    const [camera, setCamera] = useState<Box | null>(null);
    const [places, setPlaces] = useState<TagPlace[]>([]);
    useEffect(() => {
        if (!board) return undefined;
        const measure = () => {
            const frame = board.getBoundingClientRect();
            const lens = board.querySelector<HTMLElement>('[data-camera]')?.getBoundingClientRect() ?? frame;
            const next: TagPlace[] = [];
            for (const el of board.querySelectorAll<HTMLElement>('[data-fighter]')) {
                const tag = el.querySelector<HTMLElement>('[data-tag]');
                if (!tag) continue;
                const r = tag.getBoundingClientRect();
                next.push({ key: el.dataset.fighter ?? '', left: r.left - lens.left, top: r.top - lens.top, width: r.width });
            }
            setCamera({ left: lens.left - frame.left, top: lens.top - frame.top, width: lens.width });
            setPlaces(next);
        };
        measure();
        // The map moves only when the page lays out again: a resize, a picture loading, or the
        // result standing a new map, which a change in the fight measures afresh.
        const observer = new ResizeObserver(measure);
        observer.observe(board);
        for (const el of board.querySelectorAll('[data-fighter], [data-tag]')) observer.observe(el);
        window.addEventListener('resize', measure);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, [board, fighters]);

    return (
        <div className={styles.fightTags} style={camera ?? undefined} aria-hidden>
            {places.map((place) => {
                const f = fighters.find((p) => `${p.side}-${p.slot}` === place.key);
                if (!f) return null;
                const out = f.hp <= 0;
                const pct = f.startHp > 0 ? Math.max(0, Math.round((f.hp / f.startHp) * 100)) : 0;
                return (
                    <span
                        key={place.key}
                        className={clsx(styles.fightTag, styles.fightTagAbove)}
                        data-side={f.side}
                        data-out={out ? '' : undefined}
                        style={{ left: place.left, top: place.top, width: place.width }}
                    >
                        <span className={styles.fightName}>{f.name}</span>
                        <span className={styles.fightHp}>
                            <b>HP</b>
                            <span className={styles.hpTrack}>
                                <span className={styles.hpFill} style={{ width: `${pct}%` }} />
                            </span>
                        </span>
                        <span className={styles.fightHpText}>{f.note ?? (out ? 'K.O.' : `${f.hp} / ${f.startHp}`)}</span>
                    </span>
                );
            })}
        </div>
    );
};
