// Keys a picture off a flat colour screen into a transparent one (docs/plan-sky-islands.md,
// Making the art). The image model cannot paint transparency, so a picture that needs a
// transparent ground is painted on a screen colour that appears nowhere in it, and this takes the
// screen away. Pure work on pixel arrays, so it is tested without image files.
//
// 1. The screen is fitted as a smooth surface (a quadratic per channel) over the pixels that are
//    plainly screen, so its gentle falloff is known everywhere, under the subject's edges too.
// 2. Each pixel's key is how strongly it shows the screen's colour over the others (for blue,
//    b - max(r, g)). The subject's own colours never show it, so they key as solid, and fur or
//    leaves blended with the screen key as partly see-through, in proportion.
// 3. The screen floods in from every pixel that is plainly screen (the picture's edge, and a gap
//    enclosed by a handle or a tower's chains) through anything not solid. What it cannot reach
//    is solid, so a shiny patch inside a pet never becomes a hole, while the soft rim of an
//    enclosed gap stays soft.
// 4. Only the subject is kept: the largest solid piece, any piece of at least `keep` times its
//    size, and the faint pixels close to them.
// 5. Edge pixels are unmixed: the screen's share is taken back out of their colour. Then any of
//    the screen's colour left in them, or in the solid pixels just inside the edge that the
//    screen's glow tinted, is taken out too, so no fringe remains.

/** How strongly a colour shows each screen's colour over the others. */
export const SCREENS = {
    blue: (r, g, b) => b - Math.max(r, g),
    magenta: (r, g, b) => Math.min(r, b) - g,
    green: (r, g, b) => g - Math.max(r, b),
};

/** Takes what is left of the screen's colour out of an edge colour, in place: whatever the
 *  screen's channels show over the rest, beyond SPILL, comes off them. Magenta's two channels
 *  lose it together, so a pink-tinged white goes back to white rather than to a paler pink. */
const DESPILL = {
    blue: (c) => {
        c[2] = Math.min(c[2], Math.max(c[0], c[1]) + SPILL);
    },
    magenta: (c) => {
        const excess = Math.min(c[0], c[2]) - c[1] - SPILL;
        if (excess > 0) {
            c[0] -= excess;
            c[2] -= excess;
        }
    },
    green: (c) => {
        c[1] = Math.min(c[1], Math.max(c[0], c[2]) + SPILL);
    },
};

/** A border must show the screen at least this strongly, or there is no screen to key. */
const MIN_SCREEN = 40;
/** Keys below this are solid subject. */
const LO = 18;
/** How much of the screen's own key counts as fully clear, to allow for noise in the screen. */
const CLEAR = 0.92;
/** Of the screen's colour, how much an edge pixel may keep after unmixing. */
const SPILL = 12;
/** A pixel at least this opaque stops the screen's flood. */
const WALL = 0.97;
/** A pixel at most this opaque is plainly screen, and the flood starts from it. */
const HOLE = 0.15;
/** Solid pixels within this many pixels of the edge are cleaned of the screen's glow too. */
const RIM = 2;
/** Faint pixels within this many pixels of a kept piece are kept. */
const NEAR = 6;

/** The quadratic terms of a point, in the picture's own 0 to 1 coordinates. */
const terms = (u, v) => [1, u, v, u * u, u * v, v * v];

/** Least squares of one channel over the sampled screen pixels, by Gauss-Jordan elimination. */
const fit = (samples, channel) => {
    const A = Array.from({ length: 6 }, () => new Float64Array(7));
    for (const s of samples) {
        const t = terms(s.u, s.v);
        for (let a = 0; a < 6; a++) {
            for (let b = 0; b < 6; b++) A[a][b] += t[a] * t[b];
            A[a][6] += t[a] * s.c[channel];
        }
    }
    for (let c = 0; c < 6; c++) {
        let p = c;
        for (let r = c + 1; r < 6; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
        [A[c], A[p]] = [A[p], A[c]];
        if (Math.abs(A[c][c]) < 1e-9) continue;
        for (let r = 0; r < 6; r++) {
            if (r === c) continue;
            const f = A[r][c] / A[c][c];
            for (let k = c; k < 7; k++) A[r][k] -= f * A[c][k];
        }
    }
    return A.map((row, i) => (Math.abs(row[i]) < 1e-9 ? 0 : row[6] / row[i]));
};

/**
 * Keys `rgb` (width * height * 3 bytes) off its `screen` into RGBA (width * height * 4 bytes).
 * Returns the picture, how many solid pieces were found and how many were kept. Throws when the
 * picture's border is not the screen, since then there is nothing to key.
 */
export function keyScreen(rgb, width, height, { screen = 'blue', keep = 0.2 } = {}) {
    const key = SCREENS[screen];
    if (!key) throw new Error(`unknown screen "${screen}"`);
    const n = width * height;
    const at = (p) => [rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]];

    // The screen's strength, read from the border.
    const border = [];
    for (let x = 0; x < width; x++) border.push(key(...at(x)), key(...at((height - 1) * width + x)));
    for (let y = 0; y < height; y++) border.push(key(...at(y * width)), key(...at(y * width + width - 1)));
    border.sort((a, b) => a - b);
    const strength = border[border.length >> 1];
    // A night painting tends to dim its screen a little; a border with no screen at all reads near 0.
    if (!(strength > MIN_SCREEN)) throw new Error(`the border is not a ${screen} screen (its key is ${strength})`);

    // 1. Fit the screen over the pixels plainly showing it.
    const samples = [];
    const stride = Math.max(1, Math.round(Math.sqrt(n / 40000)));
    for (let y = 0; y < height; y += stride) {
        for (let x = 0; x < width; x += stride) {
            const c = at(y * width + x);
            if (key(...c) > strength * 0.6) samples.push({ u: x / width, v: y / height, c });
        }
    }
    const coef = [0, 1, 2].map((ch) => fit(samples, ch));
    const bg = new Float32Array(n * 3);
    const alpha = new Float32Array(n);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const p = y * width + x;
            const t = terms(x / width, y / height);
            for (let ch = 0; ch < 3; ch++) bg[p * 3 + ch] = t.reduce((s, v, i) => s + v * coef[ch][i], 0);
            // 2. Alpha from the key, against the screen's own key at that point.
            const full = key(bg[p * 3], bg[p * 3 + 1], bg[p * 3 + 2]);
            const k = key(...at(p));
            alpha[p] = 1 - Math.min(1, Math.max(0, (k - LO) / Math.max(1, full * CLEAR - LO)));
        }
    }

    // 3. Flood the screen in from the edge, and from every pixel plainly screen, through anything
    // not solid.
    const reached = new Uint8Array(n);
    const stack = [];
    for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x);
    for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1);
    for (let p = 0; p < n; p++) if (alpha[p] < HOLE) stack.push(p);
    while (stack.length) {
        const p = stack.pop();
        if (reached[p] || alpha[p] > WALL) continue;
        reached[p] = 1;
        const x = p % width;
        if (x > 0) stack.push(p - 1);
        if (x < width - 1) stack.push(p + 1);
        if (p >= width) stack.push(p - width);
        if (p < n - width) stack.push(p + width);
    }
    for (let p = 0; p < n; p++) if (!reached[p] && alpha[p] >= HOLE) alpha[p] = 1;

    // 4. The solid pieces, and the ones to keep.
    const label = new Int32Array(n).fill(-1);
    const sizes = [];
    for (let s = 0; s < n; s++) {
        if (label[s] >= 0 || alpha[s] < 0.5) continue;
        const id = sizes.length;
        let count = 0;
        label[s] = id;
        stack.push(s);
        while (stack.length) {
            const p = stack.pop();
            count++;
            const x = p % width;
            const next = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p >= width ? p - width : -1, p < n - width ? p + width : -1];
            for (const q of next) {
                if (q >= 0 && label[q] < 0 && alpha[q] >= 0.5) {
                    label[q] = id;
                    stack.push(q);
                }
            }
        }
        sizes.push(count);
    }
    const biggest = sizes.length ? Math.max(...sizes) : 0;
    const kept = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (label[p] >= 0 && sizes[label[p]] >= biggest * keep) kept[p] = 1;
    // Near a kept piece: dilated by NEAR pixels, rows then columns.
    const rows = new Uint8Array(n);
    for (let y = 0; y < height; y++) {
        let last = -Infinity;
        for (let x = 0; x < width; x++) {
            if (kept[y * width + x]) last = x;
            if (x - last <= NEAR) rows[y * width + x] = 1;
        }
        last = Infinity;
        for (let x = width - 1; x >= 0; x--) {
            if (kept[y * width + x]) last = x;
            if (last - x <= NEAR) rows[y * width + x] = 1;
        }
    }
    const near = new Uint8Array(n);
    for (let x = 0; x < width; x++) {
        let last = -Infinity;
        for (let y = 0; y < height; y++) {
            if (rows[y * width + x]) last = y;
            if (y - last <= NEAR) near[y * width + x] = 1;
        }
        last = Infinity;
        for (let y = height - 1; y >= 0; y--) {
            if (rows[y * width + x]) last = y;
            if (last - y <= NEAR) near[y * width + x] = 1;
        }
    }

    // 5. Unmix the edge from the screen, clean the solid rim just inside it, and write the picture.
    const final = new Float32Array(n);
    for (let p = 0; p < n; p++) final[p] = near[p] && alpha[p] >= 0.04 ? alpha[p] : 0;
    const rim = (p) => {
        const x = p % width;
        const y = (p - x) / width;
        for (let dy = -RIM; dy <= RIM; dy++) {
            for (let dx = -RIM; dx <= RIM; dx++) {
                const xx = x + dx;
                const yy = y + dy;
                if (xx >= 0 && yy >= 0 && xx < width && yy < height && final[yy * width + xx] < 1) return true;
            }
        }
        return false;
    };
    const out = new Uint8ClampedArray(n * 4);
    const despill = DESPILL[screen];
    for (let p = 0; p < n; p++) {
        const a = final[p];
        const c = at(p);
        if (a > 0 && a < 1) {
            for (let ch = 0; ch < 3; ch++) c[ch] = (c[ch] - (1 - a) * bg[p * 3 + ch]) / a;
            despill(c);
        } else if (a === 1 && rim(p)) {
            despill(c);
        }
        out[p * 4] = c[0];
        out[p * 4 + 1] = c[1];
        out[p * 4 + 2] = c[2];
        out[p * 4 + 3] = Math.round(a * 255);
    }
    return { rgba: out, pieces: sizes.length, kept: sizes.filter((s) => s >= biggest * keep).length };
}

/** The box round everything at least half opaque, grown by `pad` and kept inside the picture,
 *  as [left, top, width, height]; null for a picture with nothing in it. */
export function opaqueBox(rgba, width, height, pad = 0) {
    let x0 = width;
    let y0 = height;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (rgba[(y * width + x) * 4 + 3] < 128) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
    }
    if (x1 < 0) return null;
    const left = Math.max(0, x0 - pad);
    const top = Math.max(0, y0 - pad);
    return [left, top, Math.min(width - 1, x1 + pad) - left + 1, Math.min(height - 1, y1 + pad) - top + 1];
}
