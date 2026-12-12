import { describe, expect, it } from 'vitest';

import { measureFacing } from './facing.js';

/** An alpha channel `size` square, opaque wherever `solid` says. */
const silhouette = (size: number, solid: (x: number, y: number) => boolean): Uint8Array => {
    const alpha = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) alpha[y * size + x] = solid(x, y) ? 255 : 0;
    return alpha;
};

/** A four-legged pet with its head out in front on the left and a thin tail on the right. */
const quadruped = (x: number, y: number) =>
    (x >= 10 && x < 40 && y >= 10 && y < 40)
    || (x >= 30 && x < 90 && y >= 35 && y < 60)
    || (y >= 60 && y < 90 && [32, 45, 70, 82].some((leg) => x >= leg && x < leg + 5))
    || (x >= 90 && x < 98 && y >= 38 && y < 41);

describe('measureFacing', () => {
    it('reads a head out in front of the feet on the left as facing left', () => {
        const { facing, score } = measureFacing(silhouette(100, quadruped), 100, 100);
        expect(facing).toBe('left');
        expect(score).toBeLessThan(0);
    });

    it('reads the mirror image as facing right', () => {
        const { facing, score } = measureFacing(silhouette(100, (x, y) => quadruped(99 - x, y)), 100, 100);
        expect(facing).toBe('right');
        expect(score).toBeGreaterThan(0);
    });

    // A pet facing the viewer holds its head over its feet. Mirroring it would change nothing
    // worth the risk, so the measure declines to answer.
    it('is unsure of a pet facing the viewer', () => {
        const front = (x: number, y: number) =>
            (x >= 40 && x < 60 && y >= 10 && y < 30)
            || (x >= 30 && x < 70 && y >= 30 && y < 70)
            || (y >= 70 && y < 90 && ((x >= 33 && x < 43) || (x >= 57 && x < 67)));
        expect(measureFacing(silhouette(100, front), 100, 100).facing).toBe('unsure');
    });

    it('is unsure of a slight lean, rather than mirroring on a guess', () => {
        const leaning = (x: number, y: number) =>
            (x >= 44 && x < 60 && y >= 10 && y < 30) || (x >= 40 && x < 64 && y >= 30 && y < 90);
        expect(measureFacing(silhouette(100, leaning), 100, 100).facing).toBe('unsure');
    });

    it('is unsure of an empty picture', () => {
        expect(measureFacing(new Uint8Array(100), 10, 10)).toEqual({ facing: 'unsure', score: 0 });
    });
});
