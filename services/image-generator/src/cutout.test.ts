import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { cutOutPet, CutoutError } from './cutout.js';

/** A picture `size` square, painted by `at`, as PNG bytes. */
const picture = (size: number, at: (x: number, y: number) => [number, number, number]): Buffer => {
    const png = new PNG({ width: size, height: size });
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const [r, g, b] = at(x, y);
            const i = (y * size + x) * 4;
            png.data[i] = r;
            png.data[i + 1] = g;
            png.data[i + 2] = b;
            png.data[i + 3] = 255;
        }
    }
    return PNG.sync.write(png);
};

const WHITE: [number, number, number] = [255, 255, 255];
const TEAL: [number, number, number] = [30, 140, 150];
const alphaAt = (png: Buffer, x: number, y: number) => {
    const image = PNG.sync.read(png);
    return image.data[(y * image.width + x) * 4 + 3];
};

describe('cutOutPet', () => {
    // A teal "pet" 40..160 on a white ground, with a white gap between its "legs" that the flood
    // from the edges cannot reach, a pale grey shadow under it, and a speck floating apart.
    const pet = picture(200, (x, y) => {
        if (x >= 90 && x < 110 && y >= 120 && y < 150) return WHITE;
        if (x >= 40 && x < 160 && y >= 40 && y < 160) return TEAL;
        if (y >= 160 && y < 168 && x >= 50 && x < 150) {
            // Soft at its ends, as a painted shadow is.
            const v = 255 - 9 * Math.min(x - 49, 150 - x, 6);
            return [v, v, v];
        }
        if (x >= 180 && x < 184 && y >= 20 && y < 24) return TEAL;
        return WHITE;
    });

    it('makes the ground transparent and keeps the pet', () => {
        const out = cutOutPet(pet);
        expect(alphaAt(out, 2, 2)).toBe(0);
        expect(alphaAt(out, 100, 80)).toBe(255);
    });

    it('cuts away ground the flood cannot reach, the shadow under the feet, and stray specks', () => {
        const out = cutOutPet(pet);
        expect(alphaAt(out, 100, 135)).toBe(0);
        expect(alphaAt(out, 100, 164)).toBe(0);
        expect(alphaAt(out, 181, 21)).toBe(0);
    });

    it('softens the edge', () => {
        const edge = alphaAt(cutOutPet(pet), 40, 100);
        expect(edge).toBeGreaterThan(0);
        expect(edge).toBeLessThan(255);
    });

    it('gives the same bytes for the same picture', () => {
        expect(cutOutPet(pet).equals(cutOutPet(pet))).toBe(true);
    });

    it('cuts a JPEG out too, since some models answer with one', () => {
        const raw = PNG.sync.read(pet);
        const asJpeg = Buffer.from(jpeg.encode({ data: raw.data, width: raw.width, height: raw.height }, 92).data);
        const out = cutOutPet(asJpeg);
        expect(out.subarray(1, 4).toString()).toBe('PNG');
        expect(alphaAt(out, 2, 2)).toBe(0);
        expect(alphaAt(out, 100, 80)).toBe(255);
    });

    it('refuses a picture with no flat light ground, or nothing on it, or bytes that are no picture', () => {
        expect(() => cutOutPet(picture(64, () => [20, 20, 40]))).toThrow(CutoutError);
        expect(() => cutOutPet(picture(64, () => WHITE))).toThrow(CutoutError);
        expect(() => cutOutPet(Buffer.from('png-bytes'))).toThrow(CutoutError);
    });
});
