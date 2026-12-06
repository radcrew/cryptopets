import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { CUTOUT_TUNING, cutOutPet, CutoutError, decodePicture, measureFacing, PictureDecodeError } from './cutout.js';

type Colour = [number, number, number];

/** A picture `size` square, painted by `at`, as PNG bytes. */
const picture = (size: number, at: (x: number, y: number) => Colour): Buffer => {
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

const asJpeg = (png: Buffer): Buffer => {
    const raw = PNG.sync.read(png);
    return Buffer.from(jpeg.encode({ data: raw.data, width: raw.width, height: raw.height }, 92).data);
};

const WHITE: Colour = [255, 255, 255];
const TEAL: Colour = [30, 140, 150];
const ORANGE: Colour = [255, 140, 0];
const INK: Colour = [30, 30, 40];

const pixel = (png: Buffer, x: number, y: number) => {
    const image = PNG.sync.read(png);
    const i = (y * image.width + x) * 4;
    return { r: image.data[i]!, g: image.data[i + 1]!, b: image.data[i + 2]!, a: image.data[i + 3]! };
};
const alphaAt = (png: Buffer, x: number, y: number) => pixel(png, x, y).a;
const keptShare = (png: Buffer) => {
    const image = PNG.sync.read(png);
    let kept = 0;
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i]! > 0) kept++;
    return kept / (image.width * image.height);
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
        const { png } = cutOutPet(pet);
        expect(alphaAt(png, 2, 2)).toBe(0);
        expect(alphaAt(png, 100, 80)).toBe(255);
    });

    it('cuts away ground the flood cannot reach, the shadow under the feet, and stray specks', () => {
        const { png } = cutOutPet(pet);
        expect(alphaAt(png, 100, 135)).toBe(0);
        expect(alphaAt(png, 100, 164)).toBe(0);
        expect(alphaAt(png, 181, 21)).toBe(0);
    });

    // The ground behind a belly darkens towards the floor, so a true gap is rarely one flat colour.
    it('still cuts away a gap between the legs that shades towards the floor', () => {
        const shaded = picture(200, (x, y) => {
            if (x >= 90 && x < 110 && y >= 120 && y < 150) {
                const v = 255 - Math.round((y - 120) / 2);
                return [v, v, v];
            }
            if (x >= 40 && x < 160 && y >= 40 && y < 160) return TEAL;
            return WHITE;
        });
        expect(alphaAt(cutOutPet(shaded).png, 100, 140)).toBe(0);
    });

    it('softens the edge', () => {
        const edge = alphaAt(cutOutPet(pet).png, 40, 100);
        expect(edge).toBeGreaterThan(0);
        expect(edge).toBeLessThan(255);
    });

    it('gives the same bytes for the same picture', () => {
        expect(cutOutPet(pet).png.equals(cutOutPet(pet).png)).toBe(true);
    });

    it('cuts a JPEG out too, since some models answer with one', () => {
        const { png } = cutOutPet(asJpeg(pet));
        expect(png.subarray(1, 4).toString()).toBe('PNG');
        expect(alphaAt(png, 2, 2)).toBe(0);
        expect(alphaAt(png, 100, 80)).toBe(255);
    });

    it('refuses a picture with no flat light ground, or nothing on it', () => {
        expect(() => cutOutPet(picture(64, () => [20, 20, 40]))).toThrow(CutoutError);
        expect(() => cutOutPet(picture(64, () => WHITE))).toThrow(CutoutError);
    });

    // A white pet is white ground's colour inside its outline. The old rule took any enclosed
    // patch of that colour for ground and left only the outline.
    it('keeps a white pet drawn inside a dark outline', () => {
        const white = picture(200, (x, y) => {
            const inside = x >= 50 && x < 150 && y >= 50 && y < 150;
            const rim = inside && (x < 53 || x >= 147 || y < 53 || y >= 147);
            if (rim || (x >= 120 && x < 126 && y >= 70 && y < 76)) return INK;
            return WHITE;
        });
        const { png } = cutOutPet(white);
        expect(alphaAt(png, 100, 100)).toBe(255);
        expect(alphaAt(png, 70, 130)).toBe(255);
        expect(alphaAt(png, 20, 20)).toBe(0);
    });

    it('keeps a pale belly, which is shaded and too large to be a gap', () => {
        const belly = picture(200, (x, y) => {
            const inBelly = ((x - 100) / 32) ** 2 + ((y - 120) / 22) ** 2 <= 1;
            if (inBelly) {
                // Rounded by shading, as a painted belly is.
                const v = 255 - Math.round(18 * ((x - 100) / 32) ** 2 + 10 * ((y - 120) / 22) ** 2);
                return [v, v, v];
            }
            if (x >= 40 && x < 160 && y >= 40 && y < 160) return TEAL;
            return WHITE;
        });
        const { png } = cutOutPet(belly);
        expect(alphaAt(png, 100, 120)).toBe(255);
        expect(alphaAt(png, 120, 125)).toBe(255);
        expect(pixel(png, 100, 120).r).toBeGreaterThan(240);
    });

    // A grey pet whose edge fades into the ground with no outline: the old shadow rule walked
    // through any pale colourless area and ate it whole.
    it('does not let the shadow rule walk into a grey pet', () => {
        const grey = picture(200, (x, y) => {
            const out = Math.max(40 - x, x - 159, 40 - y, y - 159, 0);
            if (out > 9) return WHITE;
            const v = 175 + Math.round((80 * out) / 10);
            return [v, v, v];
        });
        const { png } = cutOutPet(grey);
        expect(alphaAt(png, 100, 80)).toBe(255);
        expect(alphaAt(png, 100, 120)).toBe(255);
        expect(keptShare(png)).toBeGreaterThan(0.3);
    });

    // The border's mean is dragged by a pet that runs off the picture; its median is not.
    it('cuts out a pet that runs off the edge of the picture', () => {
        const cropped = picture(200, (x, y) => {
            if (y >= 150) return TEAL;
            if (x >= 60 && x < 140 && y >= 40) return TEAL;
            return WHITE;
        });
        const { png } = cutOutPet(cropped);
        expect(alphaAt(png, 100, 20)).toBe(0);
        expect(alphaAt(png, 20, 100)).toBe(0);
        expect(alphaAt(png, 100, 199)).toBe(255);
        expect(alphaAt(png, 0, 180)).toBe(255);
        expect(alphaAt(png, 100, 100)).toBe(255);
    });

    // The prompt asks for flames and wisps; painted apart from the body, they are still the pet.
    it('keeps a detached flame beside the pet and drops a piece far from it', () => {
        const flame = picture(200, (x, y) => {
            if (x >= 50 && x < 150 && y >= 60 && y < 160) return TEAL;
            if (x >= 155 && x < 175 && y >= 40 && y < 60) return ORANGE;
            if (x >= 5 && x < 25 && y >= 5 && y < 25) return ORANGE;
            return WHITE;
        });
        const result = cutOutPet(flame);
        expect(alphaAt(result.png, 165, 50)).toBe(255);
        expect(alphaAt(result.png, 15, 15)).toBe(0);
        // Read from the body alone, the facing is not leant right by the flame above it.
        expect(result.mirrored).toBe(false);
    });

    // An edge pixel is part ground. Kept as painted, it is a pale rim round the pet on a dark scene.
    it('takes the ground back out of the edge pixels', () => {
        const PET: Colour = [40, 40, 120];
        const MIX: Colour = [148, 148, 188];
        const blended = picture(200, (x, y) => {
            const inside = x >= 50 && x < 150 && y >= 50 && y < 150;
            const ring = x >= 49 && x < 151 && y >= 49 && y < 151;
            if (inside) return PET;
            if (ring) return MIX;
            return WHITE;
        });
        const edge = pixel(cutOutPet(blended).png, 49, 100);
        expect(edge.a).toBeGreaterThan(0);
        expect(edge.a).toBeLessThan(255);
        expect(Math.abs(edge.r - PET[0]) + Math.abs(edge.g - PET[1]) + Math.abs(edge.b - PET[2])).toBeLessThan(20);
    });

    describe('facing', () => {
        /** A four-legged pet: body, legs, a thin tail, and its head out in front, facing left. */
        const facingLeft = (x: number, y: number): Colour => {
            if (x >= 30 && x < 75 && y >= 50 && y < 95) return TEAL;
            if (x >= 60 && x < 150 && y >= 90 && y < 130) return TEAL;
            if (y >= 130 && y < 170 && [65, 85, 120, 140].some((leg) => x >= leg && x < leg + 8)) return TEAL;
            if (x >= 150 && x < 175 && y >= 95 && y < 100) return TEAL;
            return WHITE;
        };

        it('leaves a pet that faces left as it is', () => {
            const result = cutOutPet(picture(200, facingLeft));
            expect(result).toMatchObject({ facing: 'left', mirrored: false });
            expect(alphaAt(result.png, 40, 60)).toBe(255);
        });

        it('mirrors a pet that faces right, so every picture faces left', () => {
            const result = cutOutPet(picture(200, (x, y) => facingLeft(199 - x, y)));
            expect(result).toMatchObject({ facing: 'right', mirrored: true });
            // The head, painted on the right, is now on the left.
            expect(alphaAt(result.png, 40, 60)).toBe(255);
            expect(alphaAt(result.png, 159, 60)).toBe(0);
            const image = PNG.sync.read(result.png);
            const alpha = new Uint8Array(image.width * image.height);
            for (let i = 0; i < alpha.length; i++) alpha[i] = image.data[i * 4 + 3]!;
            expect(measureFacing(alpha, image.width, image.height).facing).toBe('left');
        });

        it('leaves a pet facing the viewer as it is', () => {
            expect(cutOutPet(pet)).toMatchObject({ facing: 'unsure', mirrored: false });
        });
    });
});

describe('decodePicture', () => {
    const whole = picture(64, (x) => (x < 32 ? TEAL : WHITE));

    it('decodes a PNG and a JPEG to RGBA', () => {
        expect(decodePicture(whole)).toMatchObject({ width: 64, height: 64 });
        expect(decodePicture(whole).data).toHaveLength(64 * 64 * 4);
        expect(decodePicture(asJpeg(whole))).toMatchObject({ width: 64, height: 64 });
    });

    // An empty answer, an error page or a picture cut short is not a painting at all. Read as a
    // picture with no ground, it used to be stored for ever as the pet's art.
    it.each([
        ['empty bytes', Buffer.alloc(0)],
        ['an error page', Buffer.from('<!doctype html><html><body>Bad gateway</body></html>')],
        ['plain text', Buffer.from('png-bytes')],
        ['a PNG cut short', whole.subarray(0, whole.length >> 1)],
        ['a PNG without its end', whole.subarray(0, whole.length - 12)],
        ['a JPEG cut short', asJpeg(whole).subarray(0, asJpeg(whole).length >> 1)],
        ['a JPEG without its end marker', asJpeg(whole).subarray(0, asJpeg(whole).length - 2)],
    ])('refuses %s as undecodable, not as a picture without ground', (_label, bytes) => {
        expect(() => decodePicture(bytes)).toThrow(PictureDecodeError);
        expect(() => cutOutPet(bytes)).toThrow(PictureDecodeError);
        expect(() => cutOutPet(bytes)).not.toThrow(CutoutError);
    });
});

describe('CUTOUT_TUNING', () => {
    it('lists every number the cut-out and the facing measure use, and cannot be changed at run time', () => {
        expect(Object.isFrozen(CUTOUT_TUNING)).toBe(true);
        expect(CUTOUT_TUNING).toMatchObject({ shadowFar: expect.any(Number), patchLargest: expect.any(Number) });
        expect(CUTOUT_TUNING).toMatchObject({ facingMargin: expect.any(Number), facingBand: expect.any(Number) });
    });
});
