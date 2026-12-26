import { useEffect, useRef, useState } from 'react';

/** The bar never fills faster than this, so it reads as a bar filling rather than a flash. */
export const MIN_MS = 1500;
/** Nor waits longer than this: a picture that never arrives must not keep a player out. */
export const MAX_MS = 9000;
/** How long everything must stay loaded before the bar calls it done: a page that has just
 *  drawn often asks for another picture a moment later. */
export const SETTLE_MS = 400;
/** How often what has loaded is read. */
const TICK_MS = 100;

/** What has arrived, read once a tick. */
export interface BootReading {
    /** Milliseconds since the title appeared. */
    elapsed: number;
    /** The share of what the islands need that has arrived, 0 to 1. */
    loaded: number;
    /** For how long everything has been loaded, in milliseconds; 0 while something is not. */
    settledFor: number;
}

/**
 * Where the bar stands, from `start` (where the splash's bar left it) to full: never back,
 * never past what has arrived, never faster than MIN_MS, and short of full until it is done, so
 * it never shows 100% beside a key that has not appeared.
 */
export function barAt(previous: number, start: number, reading: BootReading): { progress: number; ready: boolean } {
    const ready =
        reading.elapsed >= MAX_MS || (reading.loaded >= 1 && reading.settledFor >= SETTLE_MS && reading.elapsed >= MIN_MS);
    if (ready) return { progress: 1, ready };
    const share = Math.min(reading.loaded, reading.elapsed / MIN_MS, 0.99);
    return { progress: Math.max(previous, start + (1 - start) * share), ready };
}

/** Whether a picture is drawn inside the window: one scrolled out of sight, or a lazy one that
 *  has not been asked for, would otherwise hold the bar until MAX_MS. */
const onScreen = (image: HTMLImageElement) => {
    const box = image.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
};

/**
 * The share of what the islands need that has arrived: the web fonts, the title's own painting,
 * and every picture on screen under it (the islands' painting, the pets, the dock and the HUD).
 * A picture that failed counts as arrived; there is nothing more to wait for.
 */
function measure(painting: HTMLImageElement): number {
    const fonts = typeof document.fonts === 'undefined' || document.fonts.status === 'loaded' ? 1 : 0;
    const pictures = [...document.images].filter(onScreen);
    const arrived = pictures.filter((image) => image.complete).length;
    return (fonts + (painting.complete ? 1 : 0) + arrived) / (2 + pictures.length);
}

/**
 * The title screen's loading bar: how far it has filled and whether the islands are ready, read
 * from what has actually loaded rather than from a timer alone. Stops reading once ready, or
 * while `active` is false.
 */
export function useBootProgress(active: boolean, paintingUrl: string, start: number): { progress: number; ready: boolean } {
    const [state, setState] = useState(() => ({ progress: start, ready: false }));
    const latest = useRef(state);
    latest.current = state;

    useEffect(() => {
        if (!active || latest.current.ready) return undefined;
        const painting = new Image();
        painting.src = paintingUrl;
        const began = performance.now();
        let settledSince: number | null = null;
        const timer = setInterval(() => {
            const now = performance.now();
            const loaded = measure(painting);
            settledSince = loaded >= 1 ? (settledSince ?? now) : null;
            const next = barAt(latest.current.progress, start, {
                elapsed: now - began,
                loaded,
                settledFor: settledSince === null ? 0 : now - settledSince,
            });
            if (next.progress !== latest.current.progress || next.ready) setState(next);
            if (next.ready) clearInterval(timer);
        }, TICK_MS);
        return () => clearInterval(timer);
    }, [active, paintingUrl, start]);

    return state;
}
