/**
 * Which way a cut-out pet faces, read from its silhouette alone.
 *
 * The battle stage assumes every pet faces left and mirrors the player's own, so a pet painted
 * facing right would turn its back on its rival. The prompt asks for the left, but the model does
 * not always obey, so the service checks the picture and mirrors one that plainly faces right
 * (cutout.ts).
 *
 * The measure: a pet's head leads its feet. In a side view the head sits ahead of the legs in the
 * direction the pet faces, while the other end tapers away into a tail; a pet facing the viewer
 * holds its head over its feet. So the score is how far the middle of the silhouette's top band
 * lies to one side of the middle of its bottom band, as a share of the silhouette's width.
 * Negative is left, positive is right.
 *
 * It is a weak measure, and it is used that way. A peacock's fan or a dove's raised wings weigh
 * down the wrong side of the top band, and an upright pet turning its head reads as nothing in
 * particular. So it answers 'unsure' unless the lean is large, and only a confident 'right' is
 * ever acted on: a pet left facing the wrong way is a small flaw, while a pet mirrored the wrong
 * way is the very fault this exists to fix.
 */

export type Facing = 'left' | 'right' | 'unsure';

export const FACING_TUNING = Object.freeze({
    /** A pixel belongs to the silhouette from this alpha up. */
    facingAlpha: 128,
    /** The top and bottom bands, each as a share of the silhouette's height. */
    facingBand: 0.2,
    /** The lean, as a share of the silhouette's width, below which the answer is 'unsure'. */
    facingMargin: 0.16,
});

/** Reads the facing from an alpha channel, one byte per pixel, row by row. */
export const measureFacing = (alpha: Uint8Array, width: number, height: number): { facing: Facing; score: number } => {
    const { facingAlpha, facingBand, facingMargin } = FACING_TUNING;
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (alpha[y * width + x]! < facingAlpha) continue;
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
        }
    }
    if (right < 0) return { facing: 'unsure', score: 0 };

    const tall = bottom - top + 1;
    const wide = right - left + 1;
    const band = Math.max(1, Math.round(tall * facingBand));
    /** The mean x of the silhouette in rows `from` up to but not including `to`. */
    const middle = (from: number, to: number): number | null => {
        let sum = 0;
        let count = 0;
        for (let y = from; y < to; y++) {
            for (let x = left; x <= right; x++) {
                if (alpha[y * width + x]! < facingAlpha) continue;
                sum += x;
                count++;
            }
        }
        return count === 0 ? null : sum / count;
    };
    const head = middle(top, top + band);
    const feet = middle(bottom + 1 - band, bottom + 1);
    if (head === null || feet === null) return { facing: 'unsure', score: 0 };

    const score = (head - feet) / wide;
    if (score <= -facingMargin) return { facing: 'left', score };
    if (score >= facingMargin) return { facing: 'right', score };
    return { facing: 'unsure', score };
};
