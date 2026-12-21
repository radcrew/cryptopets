// node --test scripts/sky-art/key.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keyScreen, opaqueBox, SCREENS } from './key.mjs';

const MAGENTA = [228, 22, 226];
const BLUE = [18, 80, 250];

/** A picture of `size` square on a screen that darkens slightly toward its bottom, with shapes
 *  painted over it: each shape gives its coverage of a pixel (0 to 1) and its colour there. */
const picture = (size, screen, shapes) => {
    const rgb = new Uint8Array(size * size * 3);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const shade = 1 - (0.12 * y) / size;
            let c = screen.map((v) => v * shade);
            for (const shape of shapes) {
                const { cover, colour } = shape(x + 0.5, y + 0.5);
                if (cover > 0) c = c.map((v, i) => cover * colour[i] + (1 - cover) * v);
            }
            rgb.set(c.map(Math.round), (y * size + x) * 3);
        }
    }
    return rgb;
};

/** A disc, anti-aliased over one pixel. */
const disc = (cx, cy, r, colour) => (x, y) => ({ cover: Math.min(1, Math.max(0, r - Math.hypot(x - cx, y - cy) + 0.5)), colour });

const alphaAt = (rgba, size, x, y) => rgba[(y * size + x) * 4 + 3];
const colourAt = (rgba, size, x, y) => [...rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 3)];

test('a bare screen keys to nothing', () => {
    const { rgba, pieces } = keyScreen(picture(40, MAGENTA, []), 40, 40, { screen: 'magenta' });
    assert.equal(pieces, 0);
    assert.ok(rgba.every((v, i) => i % 4 !== 3 || v === 0));
});

test('a subject keys solid inside, clear outside, with a soft edge free of the screen colour', () => {
    const size = 64;
    const red = [200, 50, 40];
    const { rgba } = keyScreen(picture(size, MAGENTA, [disc(32, 32, 18, red)]), size, size, { screen: 'magenta' });
    assert.equal(alphaAt(rgba, size, 32, 32), 255);
    assert.deepEqual(colourAt(rgba, size, 32, 32), red);
    assert.equal(alphaAt(rgba, size, 2, 2), 0);
    assert.equal(alphaAt(rgba, size, 60, 60), 0);
    let soft = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const a = alphaAt(rgba, size, x, y);
            if (a === 0 || a === 255) continue;
            soft++;
            assert.ok(SCREENS.magenta(...colourAt(rgba, size, x, y)) <= 13, `edge pixel ${x},${y} keeps the screen's colour`);
        }
    }
    assert.ok(soft > 20, 'the edge is soft');
});

test('a highlight inside the subject stays solid, while a hole the screen shows through opens', () => {
    const size = 80;
    const orange = [240, 120, 30];
    // A bluish highlight on an orange body, and a ring with the screen inside it.
    const body = disc(28, 40, 20, orange);
    const highlight = disc(24, 36, 4, [150, 170, 235]);
    const ring = (x, y) => {
        const d = Math.hypot(x - 62, y - 40);
        return { cover: d > 8 && d < 14 ? 1 : 0, colour: orange };
    };
    const { rgba } = keyScreen(picture(size, BLUE, [body, highlight, ring]), size, size, { screen: 'blue', keep: 0.1 });
    assert.equal(alphaAt(rgba, size, 24, 36), 255);
    assert.equal(alphaAt(rgba, size, 62, 40), 0);
    assert.equal(alphaAt(rgba, size, 62, 29), 255);
});

test('the rim of a gap enclosed by the subject stays soft and takes none of the screen colour', () => {
    const size = 72;
    // A handle: a thick ring whose inner edge is anti-aliased against the screen inside it.
    const handle = (x, y) => {
        const d = Math.hypot(x - 36, y - 36);
        const cover = Math.min(1, Math.max(0, d - 12 + 0.5)) * Math.min(1, Math.max(0, 24 - d + 0.5));
        return { cover, colour: [120, 70, 35] };
    };
    const { rgba } = keyScreen(picture(size, BLUE, [handle]), size, size, { screen: 'blue' });
    assert.equal(alphaAt(rgba, size, 36, 36), 0);
    let soft = 0;
    for (let y = 20; y < 52; y++) {
        for (let x = 20; x < 52; x++) {
            const d = Math.hypot(x + 0.5 - 36, y + 0.5 - 36);
            if (d < 11 || d > 13) continue;
            const a = alphaAt(rgba, size, x, y);
            if (a > 0 && a < 255) soft++;
            if (a > 0) assert.ok(SCREENS.blue(...colourAt(rgba, size, x, y)) <= 13, `rim pixel ${x},${y} keeps the screen's colour`);
        }
    }
    assert.ok(soft > 10, 'the inner rim is soft');
});

test("a solid edge tinged by the screen's glow is cleaned back to the subject's colour", () => {
    const size = 64;
    // A white cloud whose outermost band the model tinted pink from the magenta round it.
    const cloud = (x, y) => {
        const d = Math.hypot(x - 32, y - 32);
        return { cover: Math.min(1, Math.max(0, 20 - d + 0.5)), colour: d > 17 ? [255, 205, 250] : [250, 250, 250] };
    };
    const { rgba } = keyScreen(picture(size, MAGENTA, [cloud]), size, size, { screen: 'magenta' });
    assert.deepEqual(colourAt(rgba, size, 32, 32), [250, 250, 250]);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            if (alphaAt(rgba, size, x, y) === 0) continue;
            assert.ok(SCREENS.magenta(...colourAt(rgba, size, x, y)) <= 13, `pixel ${x},${y} is still pink`);
        }
    }
});

test('only the subject is kept: a speck far from it goes unless asked for', () => {
    const size = 64;
    const shapes = [disc(24, 32, 14, [60, 160, 70]), disc(58, 6, 2.5, [60, 160, 70])];
    const dropped = keyScreen(picture(size, MAGENTA, shapes), size, size, { screen: 'magenta' });
    assert.equal(dropped.pieces, 2);
    assert.equal(dropped.kept, 1);
    assert.equal(alphaAt(dropped.rgba, size, 58, 6), 0);
    const kept = keyScreen(picture(size, MAGENTA, shapes), size, size, { screen: 'magenta', keep: 0 });
    assert.equal(kept.kept, 2);
    assert.equal(alphaAt(kept.rgba, size, 58, 6), 255);
});

test('a picture whose border is not the screen is refused', () => {
    assert.throws(() => keyScreen(picture(20, [200, 200, 200], []), 20, 20, { screen: 'blue' }), /not a blue screen/);
});

test('opaqueBox bounds the subject, padded and kept inside the picture', () => {
    const size = 64;
    const { rgba } = keyScreen(picture(size, MAGENTA, [disc(20, 30, 10, [90, 90, 90])]), size, size, { screen: 'magenta' });
    const [left, top, width, height] = opaqueBox(rgba, size, size, 4);
    assert.ok(left >= 5 && left <= 7 && top >= 15 && top <= 17, `box starts at ${left},${top}`);
    assert.ok(width >= 27 && width <= 31 && height >= 27 && height <= 31, `box is ${width} by ${height}`);
    assert.equal(opaqueBox(new Uint8ClampedArray(16), 2, 2), null);
});
