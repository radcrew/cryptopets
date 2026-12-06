/**
 * A knocked-out pet's colour drains away: its picture is redrawn in a cold, dim grey, which reads
 * as out of the fight at a glance where a darker tint of its own colours only read as in shadow.
 */

/** Greys RGBA pixels in place: each pixel's brightness, flattened toward a dim middle and cooled
 *  a little toward blue. Alpha is kept, so the outline is unchanged. */
export const drainPixels = (d: Uint8ClampedArray): void => {
    for (let i = 0; i < d.length; i += 4) {
        const light = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
        const v = 36 + light * 0.6;
        d[i] = v * 0.9;
        d[i + 1] = v * 0.95;
        d[i + 2] = Math.min(255, v * 1.1);
    }
};

/** Drained copies, by the canvas they were made from, so a stage built again reuses them. */
const copies = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

/**
 * A drained copy of a canvas, or the canvas itself where its pixels cannot be read (a browser
 * without a 2D context, as in tests): the stage then dims it with a tint alone.
 */
export const drained = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
    const kept = copies.get(canvas);
    if (kept) return kept;
    try {
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const g = copy.getContext('2d', { willReadFrequently: true });
        if (!g) return canvas;
        g.drawImage(canvas, 0, 0);
        const pixels = g.getImageData(0, 0, copy.width, copy.height);
        drainPixels(pixels.data);
        g.putImageData(pixels, 0, 0);
        copies.set(canvas, copy);
        return copy;
    } catch {
        return canvas;
    }
};
