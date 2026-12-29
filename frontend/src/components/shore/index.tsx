import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useChainCapabilities, usePetCooldowns, usePetList, usePulseRound, type Pet } from '@shared/core';

import type { HubArt, HubView } from '@components/game/sky-hub/scene';
import { canDraw, prefersStill } from '@components/game/can-draw';
import { useSkyHub } from '@components/game/sky-hub/useSkyHub';
import TimeTint from '@components/game/time-tint';
import MarriageWitness, { useSpouses } from '@components/pet/marriage-witness';
import NeonButton from '@components/ui/neon-button';
import type { PlaceId } from '@constants/places';
import { useParty } from '@contexts/party';
import { useLevelGlow } from '@hooks/useLevelGlow';
import { useSkyLight } from '@hooks/useTimeOfDay';
import { shoreGroups } from './groups';
import { boxStyle, fitWorld, WIDE } from './layout';
import Islands from './parts/islands';
import PulseCrystal from './parts/pulse-crystal';
import ShorePet, { footprintOf } from './parts/shore-pet';
import { Crowd, placeWalkers, startingPoints, walkwayOf } from './roam';
import { THEME } from './theme';
import { groundFor, usePaintingEdges } from './usePaintingEdges';
import styles from './index.module.css';

/** More than this and the islands turn into a crowd; the party (the dock's Pets key) has everyone. */
const MAX_WALKERS = 8;

/** The islands pets start on, one pet to each in turn in this order: the Arena's first, as battles
 *  are the heart of the game. The Tower is still closed. */
const WALK_ON: readonly PlaceId[] = ['arena', 'hall', 'stones', 'training', 'market', 'nest'];

/** The world's width assumed before the scene is measured (and in tests). */
const UNMEASURED_WIDTH = 1440;


/**
 * In development only, Spine rigs stand in for the walking pets' pictures, their legs swinging as
 * they go (`rigs.ts`); `?rigs=off` in the address leaves the pictures. The Spine runtime may not
 * ship until a Spine licence is bought, so a production build never loads it. Where WebGL is
 * missing, or under reduced motion, there is nothing for a rig to add.
 */
const useIslandRigs = (host: HTMLElement | null) => {
    useEffect(() => {
        if (!import.meta.env.DEV || !host || prefersStill() || !canDraw()) return undefined;
        if (new URLSearchParams(globalThis.location?.search).get('rigs') === 'off') return undefined;
        let stop: (() => void) | undefined;
        let gone = false;
        import('./rigs')
            .then(({ startIslandRigs }) => {
                if (!gone) stop = startIslandRigs(host);
            })
            .catch(() => undefined);
        return () => {
            gone = true;
            stop?.();
        };
    }, [host]);
};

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
 * walking the paths painted on the islands. Each island is a door to a page that already exists: a button over
 * it with a sign of real text. It owns no game state: everything comes from the same shared hooks
 * the HUD and the party use. Tapping a pet opens its sheet. Full screen, it is the home page.
 *
 * The painting is on screen at once, still. Once the browser is idle, Phaser brings it to life on
 * a canvas between the painting and the buttons (useSkyHub): steam rises where the waterfalls land,
 * the crystal glows and light drifts up. The painting itself stays still.
 * Where the painting stops short of the scene's edge, the ground round it carries on the colours
 * of its own edges (usePaintingEdges).
 */
const ShoreScene: React.FC<{ fullscreen?: boolean }> = ({ fullscreen = false }) => {
    const { isConnected } = useChainCapabilities();
    const { pets, isLoading, progressSettled, error, refetch } = usePetList();
    const { openPet, openSummon } = useParty();
    const light = useSkyLight();
    const scene = useRef<HTMLElement>(null);
    const [worldEl, setWorldEl] = useState<HTMLDivElement | null>(null);
    const [canvasHost, setCanvasHost] = useState<HTMLDivElement | null>(null);
    const [rigHost, setRigHost] = useState<HTMLDivElement | null>(null);
    useIslandRigs(rigHost);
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
    const hubArt = useMemo<HubArt>(() => ({ night: light === 'night' }), [light]);
    const hub = useSkyHub(canvasHost, hubArt, view);
    const { round } = usePulseRound();
    const { beat } = hub;
    useEffect(() => {
        beat();
    }, [round, beat]);
    const worldWidth = fit?.width ?? UNMEASURED_WIDTH;
    const box = fit ? { left: fit.left, top: fit.top, width: fit.width, height: fit.height } : undefined;
    const noticeAt =
        fit && layout.notice
            ? {
                  left: fit.left + (layout.notice[0] / layout.frame.width) * fit.width,
                  top: fit.top + (layout.notice[1] / layout.frame.height) * fit.height,
              }
            : undefined;

    // The paths pets walk and the resting points they start on, kept while the painting stays the
    // same, and the size pets are drawn at: on screen, and in screen pixels to one unit of the
    // painting, rounded so a window resized by a pixel does not start everyone over.
    const walkway = useMemo(() => walkwayOf(layout.paths), [layout]);
    const starts = useMemo(() => startingPoints(layout.paths, WALK_ON), [layout]);
    const petPx = Math.round(Math.min(64, Math.max(34, worldWidth * 0.042)));
    const scale = Math.round((worldWidth / layout.frame.width) * 100) / 100;
    const cap = Math.min(MAX_WALKERS, starts.length);
    // Married pairs walk together. Only the pets that would walk are read: a spouse further down
    // the list is found from its partner's marriage, which names it.
    const candidates = isConnected ? pets.slice(0, cap) : [];
    const { spouses, onRead } = useSpouses();
    const groups = isConnected ? shoreGroups(pets, spouses, cap) : [];
    const walkers = groups.flat();
    const { statusFor } = usePetCooldowns(walkers);
    const { hasRisen, acknowledge } = useLevelGlow(walkers, Boolean(progressSettled));

    // Each group's room, and a resting point of its own whose room meets no other group's, the
    // islands taking one group each in turn; a group with no room left stays in the party rather
    // than stand on another. The crowd then moves them all, never letting two meet. A new size, a
    // new painting or a different set of pets starts everyone over on a crowd of its own.
    const groupsKey = groups.map((group) => group.map((pet) => `${pet.id}:${pet.name}`).join('+')).join('|');
    const placement = useMemo(
        () => {
            const feet = groups.map((group) => footprintOf(group.map((pet) => pet.name), petPx, scale));
            const points = placeWalkers(walkway, starts, feet);
            return { crowd: new Crowd(walkway, prefersStill()), spots: points.map((start, i) => (start ? { start, foot: feet[i] } : null)) };
        },
        // `groups` is a new array on every render; `groupsKey` names what in it matters here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [groupsKey, walkway, starts, petPx, scale],
    );
    // Out of sight the pets stop where their steps end, and set off again when the tab is back:
    // left walking, they slid about the islands on return (Crowd.setPaused).
    useEffect(() => {
        const { crowd } = placement;
        const sync = () => crowd.setPaused(document.visibilityState === 'hidden');
        sync();
        document.addEventListener('visibilitychange', sync);
        return () => document.removeEventListener('visibilitychange', sync);
    }, [placement]);
    const placed = groups.flatMap((group: Pet[], i) => {
        const spot = placement.spots[i];
        return spot ? [{ group, ...spot }] : [];
    });

    // Where the pointer is across the islands, so pets at rest can turn toward it. Rounded to whole
    // percents, so moving within one only re-renders the pets when it matters.
    const [lookX, setLookX] = useState<number | null>(null);
    const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
        const box = (worldEl ?? e.currentTarget).getBoundingClientRect();
        const x = Math.round(((e.clientX - box.left) / box.width) * 100);
        setLookX((prev) => (prev === x ? prev : x));
    };

    return (
        <section
            ref={scene}
            className={clsx(styles.shore, fullscreen && styles.full, hub.live && styles.live, layout.name === 'tall' && styles.tall)}
            aria-label="The Sky Islands"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setLookX(null)}
            style={{ '--walker-size': `${petPx}px` } as React.CSSProperties}
        >
            <div
                className={styles.ground}
                style={edges && view ? { background: groundFor(edges, view.fit.top, view.fit.height, view.height) } : undefined}
                aria-hidden
            />
            <img className={styles.painting} src={painting} style={box} alt="" draggable={false} />
            <div ref={setCanvasHost} className={styles.canvas} aria-hidden />

            <div ref={setWorldEl} className={styles.world} style={box}>
                <Islands layout={layout} painting={painting} />
                <PulseCrystal live={hub.live} roundShown={layout.name === 'wide'} style={boxStyle(layout, layout.pulse)} />

                <div className={styles.walkers}>
                {import.meta.env.DEV && <div ref={setRigHost} className={styles.rigs} aria-hidden />}
                {placed.map(({ group, start, foot }) => (
                    <ShorePet
                        // A new painting has paths of its own, so its pets start afresh on them.
                        key={`${layout.name}:${group.map((pet) => pet.id).join('+')}`}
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
                        layout={layout}
                        crowd={placement.crowd}
                        start={start}
                        foot={foot}
                        lookX={lookX}
                    />
                ))}
                </div>
            </div>

            <TimeTint paintedNight={light === 'night'} />

            {candidates.map((pet) => (
                <MarriageWitness key={pet.id} pet={pet} onRead={onRead} />
            ))}

            {/* A failed read is not an empty roster: telling a player with pets to summon their
                first would invite a paid mint they do not need. */}
            {isConnected && !isLoading && error && pets.length === 0 && (
                <div className={clsx(styles.sign, noticeAt && styles.placed)} style={noticeAt} role="alert">
                    <span>Your pets could not be found just now.</span>
                    <NeonButton tone="ghost" size="sm" onClick={() => void refetch()}>
                        Try again
                    </NeonButton>
                </div>
            )}

            {isConnected && !isLoading && !error && pets.length === 0 && (
                <div className={clsx(styles.sign, noticeAt && styles.placed)} style={noticeAt}>
                    <span>The islands are empty. Summon your first pet!</span>
                    <NeonButton tone="amber" size="sm" onClick={() => openSummon()}>
                        Summon a pet
                    </NeonButton>
                </div>
            )}

            {!isConnected && (
                <p className={clsx(styles.sign, noticeAt && styles.placed)} style={noticeAt}>
                    Connect your wallet and your pets will come out to play.
                </p>
            )}
        </section>
    );
};

export default ShoreScene;
