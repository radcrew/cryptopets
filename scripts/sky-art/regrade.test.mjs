// node --test scripts/sky-art/regrade.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { regrade } from './regrade.mjs';

const SIZE = 96;

/** A small scene: a sky that pales toward its bottom, a textured warm island, and any extra
 *  discs painted over it. `drift` changes the colours the way a chain of edits did: a bluer,
 *  banded sky and a more saturated island. */
const scene = ({ drift = false, discs = [] } = {}) => {
    const rgb = new Uint8Array(SIZE * SIZE * 3);
    for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++) {
            const t = y / SIZE;
            let c = [120 + 80 * t, 170 + 50 * t, 230 + 10 * t];
            const island = x >= 20 && x < 76 && y >= 56 && y < 86;
            if (island) {
                const grain = (x + y) % 4 < 2 ? 12 : -12;
                c = [180 + grain, 140 + grain, 60 + grain];
            }
            if (drift && island) c = [c[0] + 15, c[1], c[2] - 20];
            if (drift && !island) c = [c[0] - 30 - (x < 16 ? 25 : 0), c[1] - 10, c[2] + 10];
            for (const { cx, cy, r, colour } of discs) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) c = colour;
            rgb.set(c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), (y * SIZE + x) * 3);
        }
    return rgb;
};

const at = (rgb, x, y) => Array.from(rgb.subarray((y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3));
const meanError = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
const run = (painting, reference, boxes = {}) =>
    regrade(Buffer.from(painting), Buffer.from(reference), { width: SIZE, height: SIZE, r: 6, ...boxes });

test('takes the reference colours back from a drifted painting', () => {
    const reference = scene();
    const painting = scene({ drift: true });
    const result = run(painting, reference);
    const before = meanError(painting, reference), after = meanError(result, reference);
    assert.ok(before > 15, `the drift is real (${before.toFixed(1)})`);
    assert.ok(after < 3, `the result matches the reference (${after.toFixed(1)} levels off)`);
});

test('keeps what only the painting shows, in the corrected colours around it', () => {
    const crystal = { cx: 40, cy: 20, r: 4, colour: [235, 245, 255] };
    const reference = scene();
    const painting = scene({ drift: true, discs: [crystal] });
    const result = run(painting, reference, { own: [[32, 12, 17, 17]] });
    const centre = at(result, 40, 20), sky = at(result, 40, 34);
    assert.ok(centre[0] - sky[0] > 40, `the crystal still stands out (${centre} on ${sky})`);
    assert.ok(meanError(at(result, 52, 20), at(reference, 52, 20)) < 4, 'the sky beside it is corrected');
});

test('paints out what only the reference shows', () => {
    const airship = { cx: 70, cy: 25, r: 5, colour: [90, 90, 100] };
    const reference = scene({ discs: [airship] });
    const painting = scene({ drift: true });
    const result = run(painting, reference, { other: [[62, 17, 17, 17]] });
    const clear = scene();
    assert.ok(meanError(at(result, 70, 25), at(clear, 70, 25)) < 6, `open sky where it was (${at(result, 70, 25)})`);
});
