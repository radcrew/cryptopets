import { useCallback } from 'react';

/** How far the mouse moves, in pixels, before a press becomes a drag rather than a click. */
const THRESHOLD = 6;
/** How much of its speed a thrown list keeps each frame as it glides to a stop. */
const FRICTION = 0.92;

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Lets a mouse scroll `el` by holding and dragging, as a finger already does: the list follows
 * the pointer, glides on a little when let go, and the click that ends a drag is swallowed, so
 * dragging across a pet never also chooses it. A press that barely moves is still a click.
 * Touch and pens are left to the browser's own scrolling. Returns the cleanup.
 *
 * The element is marked `data-drag-scroll`, and `data-dragging` while a drag or its glide runs;
 * styles/drag-scroll.css gives it its grab cursor and holds scroll snapping off meanwhile.
 */
export function attachDragScroll(el: HTMLElement): () => void {
    let press: { x: number; y: number; left: number; top: number; id: number } | null = null;
    let dragging = false;
    let last = { x: 0, y: 0, t: 0 };
    let speed = { x: 0, y: 0 };
    let glide = 0;
    el.dataset.dragScroll = '';

    const settle = () => {
        cancelAnimationFrame(glide);
        delete el.dataset.dragging;
    };

    const onDown = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        settle();
        press = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, id: e.pointerId };
        dragging = false;
        last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        speed = { x: 0, y: 0 };
    };

    const onMove = (e: PointerEvent) => {
        if (!press || e.pointerId !== press.id) return;
        const dx = e.clientX - press.x;
        const dy = e.clientY - press.y;
        if (!dragging) {
            if (Math.hypot(dx, dy) < THRESHOLD) return;
            dragging = true;
            el.dataset.dragging = 'true';
            el.setPointerCapture?.(e.pointerId);
        }
        el.scrollLeft = press.left - dx;
        el.scrollTop = press.top - dy;
        const dt = Math.max(1, e.timeStamp - last.t);
        speed = { x: (e.clientX - last.x) / dt, y: (e.clientY - last.y) / dt };
        last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    };

    const onUp = (e: PointerEvent) => {
        if (!press || e.pointerId !== press.id) return;
        press = null;
        if (!dragging) return;
        dragging = false;
        // The click that ends a drag is not a choice. Removed straight after, in case no click
        // comes (the button was let go outside the list), so it never eats a later one.
        const swallow = (c: MouseEvent) => {
            c.stopPropagation();
            c.preventDefault();
        };
        el.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 0);

        // Glide on at the speed of the throw (pixels a frame), slowing to a stop.
        let v = { x: speed.x * 16, y: speed.y * 16 };
        if (prefersStill() || (Math.abs(v.x) < 1 && Math.abs(v.y) < 1)) {
            settle();
            return;
        }
        const step = () => {
            el.scrollLeft -= v.x;
            el.scrollTop -= v.y;
            v = { x: v.x * FRICTION, y: v.y * FRICTION };
            if (Math.abs(v.x) < 0.5 && Math.abs(v.y) < 0.5) settle();
            else glide = requestAnimationFrame(step);
        };
        glide = requestAnimationFrame(step);
    };

    // A pet's picture would otherwise start the browser's own image drag and end ours.
    const onDragStart = (e: DragEvent) => {
        if (press) e.preventDefault();
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('dragstart', onDragStart);
    return () => {
        settle();
        delete el.dataset.dragScroll;
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('dragstart', onDragStart);
    };
}

/**
 * A callback ref that makes its element scrollable by dragging with a mouse (`attachDragScroll`).
 * A ref rather than an effect, so it attaches whenever the element appears, such as a pet list
 * that renders only once the pets have loaded.
 */
export function useDragScroll<T extends HTMLElement>() {
    return useCallback((el: T | null) => (el ? attachDragScroll(el) : undefined), []);
}
