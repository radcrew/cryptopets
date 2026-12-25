import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { composeNftPicture, EmptyPoseError, opaqueBox, type ComposeSpec } from './compose.js';

/** A pose like a pose sheet's: a pet-shaped blob on a transparent ground. */
const pose = (): Promise<Buffer> =>
    sharp(Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">'
        + '<ellipse cx="128" cy="150" rx="70" ry="50" fill="#d9772b"/><circle cx="90" cy="90" r="34" fill="#d9772b"/></svg>',
    )).png().toBuffer();

const SPEC: ComposeSpec = { species: 'fox', pose: 'happy', element: 0, tier: 3, spark: 50, sparkleSeed: 0, bornFable: false };

describe('composeNftPicture', () => {
    it('makes a 1024-pixel PNG from the real backgrounds and frames', async () => {
        const png = await composeNftPicture(SPEC, { pose: await pose() });
        const meta = await sharp(png).metadata();
        expect(meta).toMatchObject({ format: 'png', width: 1024, height: 1024 });
    }, 30_000);

    it('gives another tier, and a born Fable, another picture', async () => {
        const art = await pose();
        const rare = await composeNftPicture(SPEC, { pose: art });
        const fable = await composeNftPicture({ ...SPEC, tier: 7, sparkleSeed: 42 }, { pose: art });
        const born = await composeNftPicture({ ...SPEC, tier: 7, sparkleSeed: 42, bornFable: true }, { pose: art });
        expect(rare.equals(fable)).toBe(false);
        expect(fable.equals(born)).toBe(false);
    }, 30_000);

    it('reads the element background and the tier frame it is asked for', async () => {
        const asked: string[] = [];
        const real = await import('node:fs/promises');
        const { NFT_ASSETS_DIR } = await import('./compose.js');
        await composeNftPicture({ ...SPEC, element: 5, tier: 6 }, {
            pose: await pose(),
            asset: async (file) => {
                asked.push(file);
                return real.readFile(`${NFT_ASSETS_DIR}/${file}`);
            },
        });
        expect(asked.sort()).toEqual(['bg-cosmic.webp', 'frame-legendary.webp']);
    }, 30_000);

    it('refuses a pose with nothing in it', async () => {
        const empty = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
        await expect(composeNftPicture(SPEC, { pose: empty })).rejects.toBeInstanceOf(EmptyPoseError);
    });

    it('refuses a tier past Fable', async () => {
        await expect(composeNftPicture({ ...SPEC, tier: 8 }, { pose: await pose() })).rejects.toThrow(/tier 8/);
    });
});

describe('opaqueBox', () => {
    it('boxes everything at least half opaque, grown by the pad and kept inside', () => {
        const rgba = new Uint8Array(4 * 4 * 4);
        rgba[(1 * 4 + 2) * 4 + 3] = 255;
        rgba[(2 * 4 + 1) * 4 + 3] = 128;
        rgba[(3 * 4 + 3) * 4 + 3] = 127;
        expect(opaqueBox(rgba, 4, 4)).toEqual([1, 1, 2, 2]);
        expect(opaqueBox(rgba, 4, 4, 5)).toEqual([0, 0, 4, 4]);
        expect(opaqueBox(new Uint8Array(16), 2, 2)).toBeNull();
    });
});
