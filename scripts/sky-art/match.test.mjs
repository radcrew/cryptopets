// node --test scripts/sky-art/match.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchTint } from './match.mjs';

/** An RGBA picture: `count` pixels of each colour given, and one transparent pixel. */
const picture = (...colours) => {
    const px = colours.flatMap(([rgb, count]) => Array.from({ length: count }, () => [...rgb, 255]));
    return new Uint8Array([...px.flat(), 9, 9, 9, 0]);
};
const meanOf = (rgba) => {
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        n++;
        for (let c = 0; c < 3; c++) sum[c] += rgba[i + c];
    }
    return sum.map((s) => s / n);
};
const lightness = (rgba, i) => 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];

test("moves a tan coat onto the reference's grey, keeping its light and shade", () => {
    const grey = picture([[150, 150, 155], 50], [[90, 90, 95], 50]);
    const tan = picture([[185, 150, 110], 50], [[110, 85, 55], 50]);
    const before = [lightness(tan, 0), lightness(tan, 50 * 4)];
    const moved = matchTint(tan, grey);
    assert.ok(moved > 10, `the tint moved ${moved}`);
    // Its colour now sits on the reference's: no channel more than a few levels from it.
    const [r, g, b] = meanOf(tan);
    const [R, G, B] = meanOf(grey);
    for (const [mine, theirs] of [[r, R], [g, G], [b, B]]) assert.ok(Math.abs(mine - theirs) < 6, `${mine} against ${theirs}`);
    // Light stays light and shade stays shade, about as bright as before.
    assert.ok(Math.abs(lightness(tan, 0) - before[0]) < 8);
    assert.ok(Math.abs(lightness(tan, 50 * 4) - before[1]) < 8);
    assert.ok(lightness(tan, 0) > lightness(tan, 50 * 4));
});

test('leaves a pose already in its tint, and every keyed-out pixel, as they are', () => {
    const coat = picture([[150, 120, 90], 40], [[80, 60, 40], 40]);
    const same = Uint8Array.from(coat);
    assert.ok(matchTint(same, coat) < 0.5);
    for (let i = 0; i < coat.length; i++) assert.ok(Math.abs(same[i] - coat[i]) <= 1, `byte ${i}`);
    assert.deepEqual([...same.slice(-4)], [9, 9, 9, 0]);
});
