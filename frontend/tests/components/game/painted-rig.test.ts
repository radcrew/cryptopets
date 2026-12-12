import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { createPaintedRigKit, cutOutFor, cutPixels, fitScale } from '@components/game/battle-stage/rigs/painted';
import type { StagePet } from '@components/game/battle-stage/stage';

import { FakeObject, Scene } from './fake-phaser';

type Rgba = readonly [number, number, number, number];

/** A square RGBA picture `size` pixels across, each pixel painted by `paint`. */
const picture = (size: number, paint: (x: number, y: number) => Rgba) => {
    const d = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) d.set(paint(x, y), (y * size + x) * 4);
    return d;
};

const alphaAt = (d: Uint8ClampedArray, size: number, x: number, y: number) => d[(y * size + x) * 4 + 3];

const inside = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;

const CLEAR: Rgba = [0, 0, 0, 0];
const FUR: Rgba = [200, 120, 60, 255];

/** A pet on a transparent picture, standing on its bottom edge, with a gap through its middle. */
const standingPet = (size: number) =>
    picture(size, (x, y) => {
        if (inside(x, y, size * 0.46, size * 0.62, size * 0.54, size * 0.7)) return CLEAR;
        return inside(x, y, size * 0.3, size * 0.42, size * 0.7, size) ? FUR : CLEAR;
    });

afterEach(() => {
    vi.restoreAllMocks();
});

describe('cutPixels', () => {
    it('keeps a transparent picture as it is when its pet stands on the bottom edge, gaps and all', () => {
        const size = 96;
        const d = standingPet(size);

        expect(cutPixels(d, size)).toEqual({ x0: 29, y0: 41, x1: 67, y1: 95 });
        // The gap through the pet stays a gap: read as a dark painting, it was filled with black.
        expect(alphaAt(d, size, 48, 64)).toBe(0);
        expect(alphaAt(d, size, 35, 80)).toBe(255);
        expect(alphaAt(d, size, 5, 5)).toBe(0);
    });

    it("still cuts a dark painting's background away, keeping the pet solid", () => {
        const size = 96;
        const d = picture(size, (x, y) => (inside(x, y, 30, 30, 66, 66) ? [230, 180, 90, 255] : [20, 20, 32, 255]));

        expect(cutPixels(d, size)).not.toBeNull();
        expect(alphaAt(d, size, 5, 5)).toBe(0);
        expect(alphaAt(d, size, 48, 48)).toBe(255);
    });
});

describe('fitScale', () => {
    // The rim's padding is 14 pixels on every side of the pet.
    const PADDED = 28;

    it('fits a long, low pet by its width, so it does not spread over its neighbours', () => {
        // 364 by 90 on a 100 px token was drawn 588 px wide when only its height was fitted.
        const scale = fitScale(364 + PADDED, 90 + PADDED, 100);
        expect(364 * scale).toBeCloseTo(160);
        expect(90 * scale).toBeLessThan(135);
    });

    it('stands a tall pet a little taller than its token', () => {
        const scale = fitScale(100 + PADDED, 200 + PADDED, 100);
        expect(200 * scale).toBeCloseTo(135);
        expect(100 * scale).toBeLessThan(160);
    });
});

describe('the painted rig kit', () => {
    const WORK = 384;

    /** Gives every canvas a 2D context whose picture is a standing pet, counting each read. */
    const paintings = () => {
        const getImageData = vi.fn(() => ({ data: standingPet(WORK) }));
        const context = { drawImage: vi.fn(), putImageData: vi.fn(), getImageData, shadowColor: '', shadowBlur: 0 };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
            kind === '2d' ? context : null) as typeof HTMLCanvasElement.prototype.getContext);
        return getImageData;
    };

    const petOf = (art: string, team: 0 | 1 = 0): StagePet => ({ key: 'fighter', art, emoji: '🦊', team, painting: new Image() });

    it('cuts each painting out once per side, and hands every later stage the same cut-out', () => {
        const reads = paintings();
        const first = cutOutFor(petOf('https://art.test/pet/1.png'));

        expect(first).not.toBeNull();
        expect(cutOutFor({ ...petOf('https://art.test/pet/1.png'), key: '0-1' })).toBe(first);
        expect(reads).toHaveBeenCalledOnce();

        // The rival's rim is another colour, so the same painting is cut out again for it.
        expect(cutOutFor(petOf('https://art.test/pet/1.png', 1))).not.toBe(first);
        expect(reads).toHaveBeenCalledTimes(2);
    });

    it('keeps only the latest cut-outs', () => {
        const reads = paintings();
        cutOutFor(petOf('https://art.test/pet/oldest.png'));
        for (let i = 0; i < 24; i++) cutOutFor(petOf(`https://art.test/pet/many-${i}.png`));
        expect(reads).toHaveBeenCalledTimes(25);

        cutOutFor(petOf('https://art.test/pet/oldest.png'));
        expect(reads).toHaveBeenCalledTimes(26);
    });

    it("mirrors your own pet to face the rival, and fits each in its token's box", () => {
        paintings();
        const scene = new Scene();
        const rig = createPaintedRigKit().make(scene as unknown as Phaser.Scene, petOf('https://art.test/pet/mirror.png'))!;
        const view = rig.view as unknown as FakeObject;

        rig.fit(100, 0);
        expect(view.scaleX).toBeLessThan(0);
        expect(view.scaleY).toBeGreaterThan(0);
        rig.fit(100, 1);
        expect(view.scaleX).toBeGreaterThan(0);
        expect(Math.abs(view.scaleX)).toBe(view.scaleY);
    });
});
