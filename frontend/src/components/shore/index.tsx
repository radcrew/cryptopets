import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useChainCapabilities, usePetCooldowns, usePetList, type Pet } from '@shared/core';

import TimeTint from '@components/game/time-tint';
import MarriageWitness, { useSpouses } from '@components/pet/marriage-witness';
import type { PlaceId } from '@constants/places';
import { useParty } from '@contexts/party';
import { useLevelGlow } from '@hooks/useLevelGlow';
import { useSkyLight } from '@hooks/useTimeOfDay';
import { shoreGroups } from './groups';
import { type Fit, fitWorld, lawnOn, slotBox, WIDE } from './layout';
import Bridges from './parts/bridges';
import Clouds from './parts/clouds';
import Islands from './parts/islands';
import PulseCrystal from './parts/pulse-crystal';
import ShorePet from './parts/shore-pet';
import { THEME } from './theme';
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
 * A cluster of floating islands in an open sky, one place to an island, joined by rope bridges,
 * with the Pulse crystal above the Arena beating with the real drand round, clouds drifting at two
 * depths, and the player's pets wandering the islands' lawns. Each island is a door to a page that
 * already exists. It owns no game state: everything comes from the same shared hooks the HUD and
 * the party use. Tapping a pet opens its sheet. Full screen, it is the home page.
 */
const ShoreScene: React.FC<{ fullscreen?: boolean }> = ({ fullscreen = false }) => {
    const { isConnected } = useChainCapabilities();
    const { pets, isLoading, progressSettled } = usePetList();
    const { openPet, openSummon } = useParty();
    const light = useSkyLight();
    const art = THEME.islands[light];
    const scene = useRef<HTMLElement>(null);
    const worldEl = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState<Fit | null>(null);

    useEffect(() => {
        const el = scene.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(([entry]) =>
            setFit(fitWorld({ width: entry.contentRect.width, height: entry.contentRect.height }, spaceFor(el, fullscreen))),
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [fullscreen]);
    const layout = fit?.layout ?? WIDE;
    const worldWidth = fit?.width ?? UNMEASURED_WIDTH;

    // Each lawn holds as many pets as fit across it at this size.
    const lawns = WALK_ON.flatMap((id) => {
        const shape = art[id];
        if (!shape.lawn) return [];
        const { reach, lane } = lawnOn(layout, id, { aspect: shape.aspect, lawn: shape.lawn });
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
        const box = (worldEl.current ?? e.currentTarget).getBoundingClientRect();
        const x = Math.round(((e.clientX - box.left) / box.width) * 100);
        setLookX((prev) => (prev === x ? prev : x));
    };

    return (
        <section
            ref={scene}
            className={clsx(styles.shore, fullscreen && styles.full)}
            aria-label="The Sky Islands"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setLookX(null)}
            style={{ '--walker-size': `${Math.round(Math.min(64, Math.max(34, worldWidth * 0.042)))}px` } as React.CSSProperties}
        >
            <img className={styles.sky} src={THEME.sky[light]} alt="" draggable={false} />
            <Clouds clouds={THEME.clouds} front={false} />

            <div
                ref={worldEl}
                className={styles.world}
                style={fit ? { left: fit.left, top: fit.top, width: fit.width, height: fit.height } : undefined}
            >
                <Bridges layout={layout} />
                <Islands layout={layout} art={art} />
                <PulseCrystal src={THEME.pulse} style={{ ...slotBox(layout, layout.pulse), minWidth: 26 }} />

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

            <Clouds clouds={THEME.clouds} front />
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
