import { useCallback, useEffect, useRef, useState } from 'react';

import type { PlaceId } from '@constants/places';
import { canDraw, savingData } from '../can-draw';
import type { HubArt, HubView, SkyHub } from './scene';

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Runs `then` once the browser is idle, so the page's own islands paint first. */
const whenIdle = (then: () => void) => {
    if (typeof globalThis.requestIdleCallback === 'function') {
        const id = globalThis.requestIdleCallback(then, { timeout: 1500 });
        return () => globalThis.cancelIdleCallback(id);
    }
    const timer = setTimeout(then, 300);
    return () => clearTimeout(timer);
};

/**
 * Draws the Sky Islands with Phaser in `host` (scene.ts), started once the browser is idle after
 * the page's own HTML islands are on screen, so the first screen is never held up by Phaser.
 * Nothing is started where WebGL is missing, under reduced motion or where the browser asks to
 * save data: the HTML islands are then the scene. `view` lays the scene out and is followed as it
 * changes; `world` is the page's layer of buttons and signs, moved with the world's drift so it
 * stays on the islands the canvas draws. A change of `art` (day to night) starts the scene again.
 *
 * `live` turns true once the canvas draws, and the page then hides its own pictures, keeping their
 * buttons and signs. If the browser later takes the WebGL context away, it turns false again and
 * the HTML islands come back.
 */
export function useSkyHub(host: HTMLElement | null, art: HubArt, view: HubView | null, world: HTMLElement | null) {
    const [hub, setHub] = useState<SkyHub | null>(null);
    const viewRef = useRef(view);
    viewRef.current = view;
    const worldRef = useRef(world);
    worldRef.current = world;
    // A new scene for a new set of pictures; the same pictures keep the same scene.
    const signature = `${art.sky} ${art.night}`;
    const artRef = useRef(art);
    artRef.current = art;

    useEffect(() => {
        if (!host || prefersStill() || !canDraw() || savingData()) return undefined;
        let cancelled = false;
        let started: SkyHub | null = null;
        const stop = whenIdle(() => {
            void import('./scene')
                .then(({ createSkyHub }) =>
                    createSkyHub(host, artRef.current, () => {
                        if (cancelled) return;
                        started?.destroy();
                        started = null;
                        setHub(null);
                    }),
                )
                .then((made) => {
                    if (cancelled) {
                        made?.destroy();
                        return;
                    }
                    if (!made) return;
                    started = made;
                    made.onDrift((x, y) => {
                        const el = worldRef.current;
                        if (el) el.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
                    });
                    if (viewRef.current) made.place(viewRef.current);
                    setHub(made);
                })
                .catch(() => undefined);
        });
        return () => {
            cancelled = true;
            stop();
            started?.destroy();
            setHub(null);
            const el = worldRef.current;
            if (el) el.style.translate = '';
        };
    }, [host, signature]);

    useEffect(() => {
        if (hub && view) hub.place(view);
    }, [hub, view]);

    const highlight = useCallback((id: PlaceId | null) => hub?.highlight(id), [hub]);
    const beat = useCallback(() => hub?.beat(), [hub]);
    const lean = useCallback((x: number | null, y: number | null) => hub?.lean(x, y), [hub]);

    return { live: hub !== null, highlight, beat, lean };
}
