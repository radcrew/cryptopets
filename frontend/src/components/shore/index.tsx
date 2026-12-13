import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useChainCapabilities, usePetCooldowns, usePetList, usePulseRound, type Pet } from '@shared/core';

import type { HubArt, HubView } from '@components/game/sky-hub/scene';
import { useSkyHub } from '@components/game/sky-hub/useSkyHub';
import TimeTint from '@components/game/time-tint';
import MarriageWitness, { useSpouses } from '@components/pet/marriage-witness';
import type { PlaceId } from '@constants/places';
import { useParty } from '@contexts/party';
import { useLevelGlow } from '@hooks/useLevelGlow';
import { useSkyLight } from '@hooks/useTimeOfDay';
import { shoreGroups } from './groups';
import { boxStyle, DRIFT_ROOM, fitWorld, lawnOn, WIDE } from './layout';
import Islands from './parts/islands';
import PulseCrystal from './parts/pulse-crystal';
import ShorePet from './parts/shore-pet';
import { THEME } from './theme';
import { groundFor, usePaintingEdges } from './usePaintingEdges';
import styles from './index.module.css';

/** More than this and the islands turn into a crowd; the party (the dock's Pets key) has everyone. */
const MAX_WALKERS = 8;

/** The width one walking pet needs for itself and its name, in pixels. A narrow lawn holds fewer
 *  pets rather than stacking them on top of each other. */
const WALKER_ROOM = 90;

/** The lawns pets walk on, filled in this order: the Arena's first, as battles are the heart of
 *  the game. The Tower is still closed. */
const WALK_ON: readonly PlaceId[] = ['arena', 'hall', 'stones', 'training', 'bag', 'nest'];

/** The world's width assumed before the scene is measured (and in tests). */
const UNMEASURED_WIDTH = 1440;

/** The HUD's and the dock's heights over a full-screen scene, read off the app shell. */
const spaceFor = (el: HTMLElement, fullscreen: boolean) => {
    if (!fullscreen) return { top: 0, bottom: 0 };
    const css = getComputedStyle(el);
    const px = (name: string, fallback: number) => parseFloat(css.getPropertyValue(name)) || fallback;
    return { top: px('--hud-space', 78), bottom: px('--dock-space', 100) };
};

/**
 * The Sky Islands: the home screen as a place rather than a dashboard (docs/plan-sky-islands.md).
 *
 * One painting of floating islands in an open sky, one place to an island, joined by rope bridges,
 * with the Pulse crystal above the Arena beating with the real drand round and the player's pets
 * wandering the islands' lawns. Each island is a door to a page that already exists: a button over
 * it with a sign of real text. It owns no game state: everything comes from the same shared hooks
 * the HUD and the party use. Tapping a pet opens its sheet. Full screen, it is the home page.
 *
 * The painting is on screen at once, still. Once the browser is idle, Phaser brings it to life on
 * a canvas between the painting and the buttons (useSkyHub): the waterfalls run, the crystal
 * glows, light and clouds drift, and the whole scene drifts gently and leans toward the pointer.
 * Where the painting stops short of the scene's edge, the ground round it carries on the colours
 * of its own edges (usePaintingEdges).
 */
const ShoreScene: React.FC<{ fullscreen?: boolean }> = ({ fullscreen = false }) => {
    const { isConnected } = useChainCapabilities();
    const { pets, isLoading, progressSettled } = usePetList();
    const { openPet, openSummon } = useParty();
    const light = useSkyLight();
    const scene = useRef<HTMLElement>(null);
    const [worldEl, setWorldEl] = useState<HTMLDivElement | null>(null);
    const [driftEl, setDriftEl] = useState<HTMLDivElement | null>(null);
    const [canvasHost, setCanvasHost] = useState<HTMLDivElement | null>(null);
    const [view, setView] = useState<HubView | null>(null);
    const fit = view?.fit ?? null;

    useEffect(() => {
        const el = scene.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            const fitted = fitWorld({ width, height }, spaceFor(el, fullscreen));
            setView({ layout: fitted.layout, fit: fitted, width, height });
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [fullscreen]);
    const layout = fit?.layout ?? WIDE;
    const painting = THEME.paintings[layout.name][light];
    const edges = usePaintingEdges(painting);
    const hubArt = useMemo<HubArt>(() => ({ clouds: THEME.clouds, night: light === 'night' }), [light]);
    const hub = useSkyHub(canvasHost, hubArt, view, driftEl);
    const { round } = usePulseRound();
    const { beat } = hub;
    useEffect(() => {
        beat();
    }, [round, beat]);
    const worldWidth = fit?.width ?? UNMEASURED_WIDTH;
    const box = fit ? { left: fit.left, top: fit.top, width: fit.width, height: fit.height } : undefined;

    // Each lawn holds as many pets as fit across it at this size.
    const lawns = WALK_ON.flatMap((id) => {
        const { lawn } = layout.places[id];
        if (!lawn) return [];
        const { reach, lane } = lawnOn(layout, lawn);
        const room = Math.max(1, Math.floor((((reach.max - reach.min) / 100) * worldWidth) / WALKER_ROOM));
        return [{ id, reach, lane, room }];
    });
    const cap = Math.min(MAX_WALKERS, lawns.reduce((sum, lawn) => sum + lawn.room, 0));
    // Married pairs walk together. Only the pets that would walk are read: a spouse further down
    // the list is found from its partner's marriage, which names it.
    const candidates = isConnected ? pets.slice(0, cap) : [];
    const { spouses, onRead } = useSpouses();
    const groups = isConnected ? shoreGroups(pets, spouses, cap) : [];
    const walkers = groups.flat();
    const { statusFor } = usePetCooldowns(walkers);
    const { hasRisen, acknowledge } = useLevelGlow(walkers, Boolean(progressSettled));

    // Each group takes the first lawn with room for it, and its own stretch of that lawn.
    const used = new Map<PlaceId, number>();
    const placed = groups.flatMap((group: Pet[]) => {
        const lawn = lawns.find((l) => (used.get(l.id) ?? 0) + group.length <= l.room) ?? lawns[0];
        if (!lawn) return [];
        const slot = used.get(lawn.id) ?? 0;
        used.set(lawn.id, slot + group.length);
        return [{ group, lawn, slot }];
    });

    // Where the pointer is across the islands, so pets at rest can turn toward it. Rounded to whole
    // percents, so moving within one only re-renders the pets when it matters.
    const [lookX, setLookX] = useState<number | null>(null);
    const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
        const box = (worldEl ?? e.currentTarget).getBoundingClientRect();
        const x = Math.round(((e.clientX - box.left) / box.width) * 100);
        setLookX((prev) => (prev === x ? prev : x));
        // The scene leans toward the pointer: -1 to 1 across the whole scene each way.
        const all = e.currentTarget.getBoundingClientRect();
        hub.lean(((e.clientX - all.left) / all.width) * 2 - 1, ((e.clientY - all.top) / all.height) * 2 - 1);
    };

    return (
        <section
            ref={scene}
            className={clsx(styles.shore, fullscreen && styles.full, hub.live && styles.live, layout.name === 'tall' && styles.tall)}
            aria-label="The Sky Islands"
            onPointerMove={onPointerMove}
            onPointerLeave={() => {
                setLookX(null);
                hub.lean(null, null);
            }}
            style={{ '--walker-size': `${Math.round(Math.min(64, Math.max(34, worldWidth * 0.042)))}px` } as React.CSSProperties}
        >
            <div
                className={styles.ground}
                style={edges && view ? { background: groundFor(edges, view.fit.top, view.fit.height, view.height) } : undefined}
                aria-hidden
            />
            <div ref={setDriftEl} className={styles.drift}>
                <img className={styles.painting} src={painting} style={box} alt="" draggable={false} />
                <div ref={setCanvasHost} className={styles.canvas} style={{ inset: -DRIFT_ROOM }} aria-hidden />

                <div ref={setWorldEl} className={styles.world} style={box}>
                    <Islands layout={layout} painting={painting} />
                    <PulseCrystal live={hub.live} roundShown={layout.name === 'wide'} style={boxStyle(layout, layout.pulse)} />

                    {placed.map(({ group, lawn, slot }) => (
                        <ShorePet
                            key={group.map((pet) => pet.id).join('+')}
                            walkers={group.map((pet) => ({
                                pet,
                                resting: statusFor(pet).battleOnCooldown ? statusFor(pet).battleLabel : null,
                                married: Boolean(spouses[pet.id]) || group.length > 1,
                                risen: hasRisen(pet),
                                onOpen: () => {
                                    acknowledge(pet);
                                    openPet(String(pet.id));
                                },
                            }))}
                            slot={slot}
                            slots={used.get(lawn.id) ?? 1}
                            lane={lawn.lane}
                            reach={lawn.reach}
                            lookX={lookX}
                        />
                    ))}
                </div>
            </div>

            <TimeTint />

            {candidates.map((pet) => (
                <MarriageWitness key={pet.id} pet={pet} onRead={onRead} />
            ))}

            {isConnected && !isLoading && pets.length === 0 && (
                <div className={styles.sign}>
                    <span>The islands are empty. Summon your first pet!</span>
                    <button type="button" className={styles.summon} onClick={openSummon}>
                        Summon a pet
                    </button>
                </div>
            )}

            {!isConnected && <p className={styles.sign}>Connect your wallet and your pets will come out to play.</p>}
        </section>
    );
};

export default ShoreScene;
