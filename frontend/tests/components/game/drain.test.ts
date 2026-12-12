import { describe, expect, it } from 'vitest';

import { drained, drainPixels } from '@components/game/battle-stage/drain';

describe('a knocked-out pet\'s drained colours', () => {
    it('turns each pixel a cold grey of its own brightness, keeping its alpha', () => {
        const pixels = new Uint8ClampedArray([255, 40, 40, 255, 40, 220, 90, 128, 250, 250, 250, 0]);
        drainPixels(pixels);
        for (let i = 0; i < pixels.length; i += 4) {
            const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
            // Grey, a little cooled toward blue: no channel strays far from the others.
            expect(b).toBeGreaterThanOrEqual(g);
            expect(g).toBeGreaterThanOrEqual(r);
            expect(b - r).toBeLessThan(40);
        }
        expect([pixels[3], pixels[7], pixels[11]]).toEqual([255, 128, 0]);
        // Dim: even white comes out well short of white.
        expect(pixels[8]).toBeLessThan(200);
    });

    it('keeps a bright pet brighter than a dark one, so the pet still reads', () => {
        const light = new Uint8ClampedArray([230, 230, 230, 255]);
        const dark = new Uint8ClampedArray([30, 30, 30, 255]);
        drainPixels(light);
        drainPixels(dark);
        expect(light[1]).toBeGreaterThan(dark[1]! + 100);
    });

    it('hands back the canvas itself where its pixels cannot be read', () => {
        // The test browser has no 2D context to read with.
        const canvas = document.createElement('canvas');
        expect(drained(canvas)).toBe(canvas);
    });
});
