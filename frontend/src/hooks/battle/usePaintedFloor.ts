import { useLayoutEffect } from 'react';

/** The arena painting the fight and result scenes stand on (`assets/sky/pages/arena.webp`). */
const PAINTING = { width: 1920, height: 1080 };

/** How far past covering its panel the painting may be enlarged to bring its floor under the
 *  pets; past this the court would loom over them, so it stops short instead. */
const MAX_ZOOM = 1.6;

/**
 * Frames a scene's arena painting so its court floor lies under the scene's pets.
 *
 * The scenes lay out their pets for the room they have (under the fighters' plates, over the
 * battle log), while their painting covered the panel from its foot, so where the court landed
 * depended on the window's shape: on a wide window the pets stood on its front wall, outside the
 * court. Here the painting is moved, and enlarged if it must be, so its line `floor` (a fraction
 * of its height, from its top) lands on the line the pets stand on, and still covers the panel
 * edge to edge.
 *
 * What the pets stand on is marked in the scene with `data-ground`: the line is the element's
 * foot, or the share of its height the attribute gives (a pet's picture puts its feet at
 * `FOOTLINE`). Several marks stand on their average. A floor of its own, such as the team
 * battle's map, is fitted instead (`floor` given as a span): the marks' top edge on the span's
 * `back` and their foot on its `front`. The panel takes the framing as `--paint-size` and
 * `--paint-at`, which its stylesheet gives the painting's layer.
 */
export function usePaintedFloor(panel: HTMLElement | null, floor: number | FloorSpan): void {
    const back = typeof floor === 'number' ? floor : floor.back;
    const front = typeof floor === 'number' ? floor : floor.front;
    useLayoutEffect(() => {
        if (!panel) return undefined;
        const frame = () => {
            const box = panel.getBoundingClientRect();
            const marks = [...panel.querySelectorAll<HTMLElement>('[data-ground]')];
            const width = panel.clientWidth;
            const height = panel.clientHeight;
            if (!marks.length || box.height <= 0 || width <= 0 || height <= 0) {
                panel.style.removeProperty('--paint-size');
                panel.style.removeProperty('--paint-at');
                return;
            }
            // In the panel's own pixels: a scene grows in as it opens, and measured on screen
            // mid-way every line would be short by its scale.
            const unscale = panel.offsetHeight / box.height;
            const boxes = marks.map((mark) => {
                const r = mark.getBoundingClientRect();
                const share = Number(mark.dataset.ground) || 1;
                return { top: (r.top - box.top) * unscale, line: (r.top + r.height * share - box.top) * unscale, foot: (r.bottom - box.top) * unscale };
            });
            const cover = Math.max(height, (width * PAINTING.height) / PAINTING.width);
            const within = (y: number) => Math.min(height, Math.max(0, y));
            let tall: number;
            let at: number;
            let line: number;
            if (back === front) {
                // A line: tall enough for its floor to reach the ground with the painting still
                // covering the panel above it and below it.
                const ground = within(boxes.reduce((sum, b) => sum + b.line, 0) / boxes.length);
                tall = Math.max(cover, ground / back, (height - ground) / (1 - back));
                at = ground;
                line = back;
            } else {
                // A span: as tall as puts the span's depth on the marks', about their middle.
                const near = within(Math.min(...boxes.map((b) => b.top)));
                const far = within(Math.max(...boxes.map((b) => b.foot)));
                tall = Math.max(cover, (far - near) / (front - back));
                at = (near + far) / 2;
                line = (back + front) / 2;
            }
            tall = Math.min(cover * MAX_ZOOM, tall);
            const top = Math.min(0, Math.max(height - tall, at - line * tall));
            panel.style.setProperty('--paint-size', `auto ${tall.toFixed(1)}px`);
            panel.style.setProperty('--paint-at', `50% ${top.toFixed(1)}px`);
        };
        frame();
        if (typeof ResizeObserver === 'undefined') return undefined;
        // Later framings wait for the next frame and happen once in it, however many changes asked
        // for one: a fight changes the scene on every strike, and each framing measures every mark.
        let queued = 0;
        const reframe = () => {
            if (queued) return;
            queued = requestAnimationFrame(() => {
                queued = 0;
                frame();
            });
        };
        const holdsMark = (node: Node) => node instanceof Element && (node.matches('[data-ground]') || node.querySelector('[data-ground]') !== null);
        // Framed again as the panel or anything the pets stand on changes size, and as marks come
        // and go (a result's pets arrive with its outcome).
        const watcher = new ResizeObserver(reframe);
        const watchAll = () => {
            watcher.disconnect();
            watcher.observe(panel);
            panel.querySelectorAll('[data-ground]').forEach((mark) => watcher.observe(mark));
        };
        watchAll();
        const marks = new MutationObserver((records) => {
            if (!records.some((r) => [...r.addedNodes, ...r.removedNodes].some(holdsMark))) return;
            watchAll();
            reframe();
        });
        marks.observe(panel, { childList: true, subtree: true });
        // Moved without changing size, as the scene or the parts the pets stand on settle from
        // their entrance; a strike's pop or a health bar's slide moves nothing they stand on.
        const settled = (event: Event) => {
            const target = event.target;
            if (target instanceof Node && (target.contains(panel) || (panel.contains(target) && holdsMark(target)))) reframe();
        };
        document.addEventListener('animationend', settled, true);
        document.addEventListener('transitionend', settled, true);
        return () => {
            cancelAnimationFrame(queued);
            watcher.disconnect();
            marks.disconnect();
            document.removeEventListener('animationend', settled, true);
            document.removeEventListener('transitionend', settled, true);
            panel.style.removeProperty('--paint-size');
            panel.style.removeProperty('--paint-at');
        };
    }, [panel, back, front]);
}

/** A stretch of the painting's floor, as fractions of its height from its top. */
export type FloorSpan = { back: number; front: number };
