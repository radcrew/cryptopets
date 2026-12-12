/**
 * Small real pictures for tests, so a test that stands in for the model hands the pipeline the
 * kind of bytes the model returns. A fake that returned `Buffer.from('image-1')` used to be
 * stored as a pet's art, which is how bytes that are no picture at all came to be stored for a
 * year (pipeline.ts). Test-only: tsconfig.json keeps this folder out of the build.
 */

import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

export type Rgb = readonly [number, number, number];

const WHITE: Rgb = [255, 255, 255];

/** A square picture painted pixel by pixel. */
export const paint = (
    size: number,
    at: (x: number, y: number) => Rgb,
    format: 'png' | 'jpeg' = 'png',
): Buffer => {
    const data = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const [r, g, b] = at(x, y);
            const i = (y * size + x) * 4;
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = 255;
        }
    }
    if (format === 'jpeg') return Buffer.from(jpeg.encode({ data, width: size, height: size }, 95).data);
    const png = new PNG({ width: size, height: size });
    png.data = data;
    return PNG.sync.write(png);
};

/**
 * A pet the cut-out can read: a coloured, shaded body on the flat white ground the prompt asks
 * for. `shade` varies the colour, so a fake generator can return a different painting each call
 * the way diffusion does.
 */
export const paintedPet = (shade = 0, format: 'png' | 'jpeg' = 'png', size = 64): Buffer => {
    const body: Rgb = [30 + (shade * 37) % 120, 120 + (shade * 23) % 80, 150];
    const lo = Math.round(size * 0.25);
    const hi = Math.round(size * 0.75);
    return paint(size, (x, y) => {
        if (x < lo || x >= hi || y < lo || y >= hi) return WHITE;
        // A little shading, as a painted body has and the flat ground does not.
        const t = (x - lo + y - lo) % 6;
        return [body[0] + t, body[1] + t, body[2] - t];
    }, format);
};

/** A picture with nothing on it: the cut-out finds no pet and cannot cut one out. */
export const blankPainting = (format: 'png' | 'jpeg' = 'jpeg', size = 32): Buffer =>
    paint(size, () => WHITE, format);

/** Decodes a PNG's alpha at one pixel. */
export const alphaAt = (png: Buffer, x: number, y: number): number => {
    const image = PNG.sync.read(png);
    return image.data[(y * image.width + x) * 4 + 3]!;
};
