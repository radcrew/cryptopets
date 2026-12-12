import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useChainCapabilities, usePetCooldowns, usePetList } from '@shared/core';

import TimeTint from '@components/game/time-tint';
import MarriageWitness, { useSpouses } from '@components/pet/marriage-witness';
import { useParty } from '@contexts/party';
import { useDragScroll } from '@hooks/useDragScroll';
import { useLevelGlow } from '@hooks/useLevelGlow';
import village from '@assets/isle/shore/village.webp';
import { shoreGroups } from './groups';
import Lighthouse from './parts/lighthouse';
import Places from './parts/places';
import PulseMoon from './parts/pulse-moon';
import ShorePet from './parts/shore-pet';
import VillageLife from './parts/village-life';
import { CROP_FROM_TOP, FRAME, OPEN_ON_X, WALK } from './village';
import styles from './index.module.css';

/** More than this and the beach turns into a crowd; the party (the dock's Pets key) has everyone. */
const MAX_WALKERS = 8;

/** The width one walking pet needs for itself and its name, in pixels. A narrower stretch of
 *  ground shows fewer pets rather than stacking them on top of each other. */
const WALKER_ROOM = 90;

type Size = { width: number; height: number };

/**
 * The village painting's box: the painting's own proportions, as large as it must be to cover
 * the scene. A wide scene crops sky and foreground (`CROP_FROM_TOP` of the cut from the top); a
 * narrow one is wider than the screen and pans sideways, so every place stays reachable.
 */
const worldFor = ({ width, height }: Size) => {
    const scale = Math.max(width / FRAME.width, height / FRAME.height);
    const w = FRAME.width * scale;
    const h = FRAME.height * scale;
    return { width: w, height: h, top: (height - h) * CROP_FROM_TOP, pans: w > width + 2 };
};

/**
 * The Quiet Shore: the home screen as a place rather than a dashboard.
 *
 * One painting of the island's village (docs/plan-moonlit-isle.md), and everything else laid
 * over it in its own frame: the lights that flicker in it, the moon that is the Pulse and beats
 * with the real drand round, the lighthouse that flashes with it, each building as a door to a
 * page that already exists, and the player's pets strolling on the sand. It owns no game state:
 * everything comes from the same shared hooks the HUD and the party use. Tapping a pet opens its
 * sheet. Full screen, it is the home page.
 */
const ShoreScene: React.FC<{ fullscreen?: boolean }> = ({ fullscreen = false }) => {
    const { isConnected } = useChainCapabilities();
    const { pets, isLoading, progressSettled } = usePetList();
    const { openPet, openSummon } = useParty();
    const scene = useRef<HTMLElement>(null);
    const worldEl = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState<Size | null>(null);

    useEffect(() => {
        const el = scene.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(([entry]) =>
            setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    const world = size ? worldFor(size) : null;

    // The village pans by dragging (a mouse) or swiping (a finger), and opens on `OPEN_ON_X`.
    const dragScroll = useDragScroll<HTMLDivElement>();
    const viewport = useRef<HTMLDivElement | null>(null);
    const viewportRef = useCallback(
        (el: HTMLDivElement | null) => {
            viewport.current = el;
            return dragScroll(el);
        },
        [dragScroll],
    );
    // Until the player pans it, a village wider than the screen shows a hint at each edge. The
    // scroll that opens it on its spot is not theirs, so it is let pass.
    const [panned, setPanned] = useState(false);
    const centring = useRef(false);
    const worldWidth = world?.width ?? null;
    useLayoutEffect(() => {
        const el = viewport.current;
        if (!el || worldWidth === null) return;
        const spot = (OPEN_ON_X / FRAME.width) * worldWidth - el.clientWidth / 2;
        const left = Math.min(Math.max(0, spot), Math.max(0, worldWidth - el.clientWidth));
        if (Math.abs(el.scrollLeft - left) < 1) return;
        centring.current = true;
        el.scrollLeft = left;
    }, [worldWidth]);
    const onScroll = () => {
        if (centring.current) centring.current = false;
        else setPanned(true);
    };

    const reach = world ? (world.width * (WALK.x.max - WALK.x.min)) / 100 : null;
    const room = reach === null ? MAX_WALKERS : Math.max(3, Math.floor(reach / WALKER_ROOM));
    const cap = Math.min(MAX_WALKERS, room);
    // Married pairs walk together. Only the pets that would walk are read: a spouse further down
    // the list is found from its partner's marriage, which names it.
    const candidates = isConnected ? pets.slice(0, cap) : [];
    const { spouses, onRead } = useSpouses();
    const groups = isConnected ? shoreGroups(pets, spouses, cap) : [];
    const walkers = groups.flat();
    const { statusFor } = usePetCooldowns(walkers);
    const { hasRisen, acknowledge } = useLevelGlow(walkers, Boolean(progressSettled));

    // Where the pointer is across the village, so pets at rest can turn toward it. Rounded to
    // whole percents, so moving within one only re-renders the beach when it matters.
    const [lookX, setLookX] = useState<number | null>(null);
    const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
        const box = (worldEl.current ?? e.currentTarget).getBoundingClientRect();
        const x = Math.round(((e.clientX - box.left) / box.width) * 100);
        setLookX((prev) => (prev === x ? prev : x));
    };

    return (
        <section
            ref={scene}
            className={clsx(styles.shore, fullscreen && styles.full, world?.pans && !panned && styles.unexplored)}
            aria-label="The Quiet Shore"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setLookX(null)}
        >
            <div ref={viewportRef} className={styles.viewport} onScroll={onScroll}>
                <div
                    ref={worldEl}
                    className={styles.world}
                    style={world ? { width: world.width, height: world.height, top: world.top } : undefined}
                >
                    <img className={styles.painting} src={village} alt="" draggable={false} />
                    <VillageLife />
                    <Lighthouse />
                    <PulseMoon />
                    <Places painting={village} />

                    {/* Over the village and its places, under the pets. */}
                    <TimeTint />

                    {groups.map((group) => (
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
                            slot={walkers.indexOf(group[0])}
                            slots={walkers.length}
                            lane={WALK.y}
                            reach={WALK.x}
                            lookX={lookX}
                        />
                    ))}
                </div>
            </div>

            {candidates.map((pet) => (
                <MarriageWitness key={pet.id} pet={pet} onRead={onRead} />
            ))}

            {isConnected && !isLoading && pets.length === 0 && (
                <div className={styles.sign}>
                    <span>The beach is empty. Summon your first pet!</span>
                    <button type="button" className={styles.summon} onClick={openSummon}>
                        Summon a pet
                    </button>
                </div>
            )}

            {!isConnected && (
                <p className={styles.sign}>Connect your wallet and your pets will come out to play.</p>
            )}
        </section>
    );
};

export default ShoreScene;
