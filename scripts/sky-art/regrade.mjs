// Gives a painting the colours of an earlier painting of the same scene, keeping its own detail
// (docs/plan-sky-islands.md, Making the art). Each edit of an edit drifts the colours a little,
// and a chain of them can end in a banded, hazy, over-saturated sky (the phone's home painting
// did); the first step of the chain still has the right colours. Every part of the scene that
// both show is relit to match that first step, and only the parts that changed keep their own.
//
// It is a guided filter with the painting as its guide: in each small window the painting's
// colour is mapped linearly onto the reference's, the mapping is smoothed, and the painting is
// put through it, so the colours follow the reference while every edge stays the painting's.
// Two kinds of box mark where the two show different things, and are left out of the fit:
//   other  the two differ here (an airship since painted out, stones since painted in): ground
//          is mapped as the ground around it is, and sky is drawn afresh as the smoothest
//          surface meeting the corrected sky around the box, with the painting's fine detail
//          over it;
//   own    something bright in open sky that only the painting shows (a crystal since painted
//          in): mapped as the sky around it is, it would fade into that sky, so it keeps its own
//          contrast and moves by the colour shift around it.
// A box takes its mapping from the same kind of surroundings, sky (bright, and smooth or blue:
// sky, haze, water) or ground (islands, stone, wood), so sky inside a box beside an island is
// not mapped as the island is.
import sharp from 'sharp';

const RING = 8; // pixels of known sky around a box that its surface is drawn to meet
const CELL = 8; // the grid the boxes are filled on
const REACH = 24; // cells searched around a box cell
const SPREAD = 12; // cells: how fast a source's weight falls off with distance
const FEATHER = 16; // pixels outside an "own" box over which it blends into its surroundings
const DETAIL = 4; // half-width of the blur that splits fine detail from broad light

/**
 * The smoothest surface over the sky pixels of one box, meeting `field` on the sky just around
 * it; ground pixels wall it in, giving nothing and taking nothing. Solved by relaxation, first
 * on a grid four times coarser and then at full size. Returns [pixel index, value] pairs.
 */
const membrane = (field, skyPx, w, h, [bx, by, bw, bh]) => {
    const x0 = Math.max(0, bx - RING), y0 = Math.max(0, by - RING);
    const x1 = Math.min(w, bx + bw + RING), y1 = Math.min(h, by + bh + RING);
    const W = x1 - x0, H = y1 - y0;
    // 0 known (sky around the box), 1 unknown (sky in the box), 2 wall (ground).
    const state = new Uint8Array(W * H), val = new Float64Array(W * H);
    let known = 0, count = 0;
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const gx = x0 + x, gy = y0 + y, i = gy * w + gx, j = y * W + x;
            const inside = gx >= bx && gx < bx + bw && gy >= by && gy < by + bh;
            state[j] = !skyPx[i] ? 2 : inside ? 1 : 0;
            if (state[j] === 0) { val[j] = field[i]; known += field[i]; count++; }
        }
    // Only sky that opens onto the sky around the box is redrawn: a bright patch walled in by
    // ground (a sunlit stone, a sandy plate) is part of that ground, and stays as it is.
    const reached = new Uint8Array(W * H), queue = [];
    for (let j = 0; j < W * H; j++) if (state[j] === 0) { reached[j] = 1; queue.push(j); }
    while (queue.length) {
        const j = queue.pop(), x = j % W;
        for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W])
            if (k >= 0 && k < W * H && !reached[k] && state[k] === 1) { reached[k] = 1; queue.push(k); }
    }
    for (let j = 0; j < W * H; j++) if (state[j] === 1 && !reached[j]) state[j] = 2;
    const relax = (v, st, cw, ch, rounds) => {
        for (let k = 0; k < rounds; k++)
            for (let y = 0; y < ch; y++)
                for (let x = 0; x < cw; x++) {
                    const j = y * cw + x;
                    if (st[j] !== 1) continue;
                    let s = 0, m = 0;
                    if (x > 0 && st[j - 1] !== 2) { s += v[j - 1]; m++; }
                    if (x < cw - 1 && st[j + 1] !== 2) { s += v[j + 1]; m++; }
                    if (y > 0 && st[j - cw] !== 2) { s += v[j - cw]; m++; }
                    if (y < ch - 1 && st[j + cw] !== 2) { s += v[j + cw]; m++; }
                    if (m) v[j] += 1.9 * (s / m - v[j]);
                }
    };
    // Coarse: each cell takes the state most of its pixels have, a known cell their mean.
    const F = 4, cw = Math.ceil(W / F), ch = Math.ceil(H / F);
    const cState = new Uint8Array(cw * ch), cVal = new Float64Array(cw * ch).fill(count ? known / count : 0);
    for (let cy = 0; cy < ch; cy++)
        for (let cx = 0; cx < cw; cx++) {
            const tally = [0, 0, 0];
            let sum = 0;
            for (let y = cy * F; y < Math.min(H, cy * F + F); y++)
                for (let x = cx * F; x < Math.min(W, cx * F + F); x++) {
                    tally[state[y * W + x]]++;
                    if (state[y * W + x] === 0) sum += val[y * W + x];
                }
            const c = cy * cw + cx;
            cState[c] = tally[1] >= tally[0] && tally[1] >= tally[2] ? 1 : tally[0] >= tally[2] ? 0 : 2;
            if (cState[c] === 0) cVal[c] = sum / tally[0];
        }
    relax(cVal, cState, cw, ch, 4 * Math.max(cw, ch));
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) if (state[y * W + x] === 1) val[y * W + x] = cVal[Math.floor(y / F) * cw + Math.floor(x / F)];
    relax(val, state, W, H, 120);
    const surface = [];
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) if (state[y * W + x] === 1) surface.push([(y0 + y) * w + x0 + x, val[y * W + x]]);
    return surface;
};

/** `src` summed over the (2r+1)-square around each pixel, clipped at the edges. */
const boxSum = (src, w, h, r) => {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
        let row = 0;
        for (let x = 0; x < w; x++) {
            row += src[y * w + x];
            I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
        }
    }
    const out = new Float64Array(w * h);
    for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
        for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
            out[y * w + x] = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        }
    }
    return out;
};

const maskOf = (boxes, w, h) => {
    const m = new Float64Array(w * h);
    for (const [bx, by, bw, bh] of boxes)
        for (let y = Math.max(0, by); y < Math.min(h, by + bh); y++)
            for (let x = Math.max(0, bx); x < Math.min(w, bx + bw); x++) m[y * w + x] = 1;
    return m;
};

/**
 * `painting` relit to `reference`'s colours, as raw RGB. Both are raw RGB buffers of one size.
 * `r` is the window's half-width in pixels and `eps` how firmly a flat window keeps its own
 * contrast rather than take the reference's.
 */
export const regrade = (painting, reference, { width: w, height: h, r = 20, eps = 0.001, other = [], own = [] }) => {
    const n = w * h;
    const sum = (src, rad = r) => boxSum(src, w, h, rad);
    const otherMask = maskOf(other, w, h), ownMask = maskOf(own, w, h);
    const fit = new Float64Array(n);
    for (let i = 0; i < n; i++) fit[i] = otherMask[i] || ownMask[i] ? 0 : 1;
    // How much each pixel is "own": all of it inside a box, fading to none over FEATHER pixels
    // outside it.
    const ownSoft = new Float64Array(n);
    for (const [bx, by, bw, bh] of own)
        for (let y = Math.max(0, by - FEATHER); y < Math.min(h, by + bh + FEATHER); y++)
            for (let x = Math.max(0, bx - FEATHER); x < Math.min(w, bx + bw + FEATHER); x++) {
                const dx = Math.max(bx - x, 0, x - (bx + bw - 1)), dy = Math.max(by - y, 0, y - (by + bh - 1));
                const i = y * w + x;
                ownSoft[i] = Math.max(ownSoft[i], 1 - Math.hypot(dx, dy) / FEATHER);
            }
    const area = sum(new Float64Array(n).fill(1));
    const detailArea = sum(new Float64Array(n).fill(1), DETAIL);
    const fitArea = sum(fit);
    const valid = fit.map((_, i) => (fitArea[i] > 0.25 * area[i] ? 1 : 0));

    // 1 for ground, 0 for sky: the two kinds a box takes its mapping from. Sky is bright, and
    // either smooth (haze, however warm) or blue; stone, grass and wood are textured.
    const lum = new Float64Array(n);
    for (let i = 0; i < n; i++) lum[i] = (painting[i * 3] + painting[i * 3 + 1] + painting[i * 3 + 2]) / 765;
    const near5 = boxSum(new Float64Array(n).fill(1), w, h, 2);
    const lumSum = boxSum(lum, w, h, 2), lumSq = boxSum(lum.map((v) => v * v), w, h, 2);
    const groundPx = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const mean = lumSum[i] / near5[i];
        const spread = Math.sqrt(Math.max(0, lumSq[i] / near5[i] - mean * mean));
        const blue = (painting[i * 3 + 2] - painting[i * 3]) / 255 > 0.02;
        groundPx[i] = lum[i] > 0.55 && (spread < 0.025 || blue) ? 0 : 1;
    }
    const skyPx = groundPx.map((v) => 1 - v);

    // The coarse grid: which cells were fitted, what kind each is, and for each cell to fill,
    // the fitted cells of its kind around it with their weights.
    const gw = Math.ceil(w / CELL), gh = Math.ceil(h / CELL), gn = gw * gh;
    const cellOf = new Int32Array(n);
    const gFit = new Float64Array(gn), gGround = new Float64Array(gn), gCount = new Float64Array(gn);
    const gHole = new Uint8Array(gn);
    for (let i = 0; i < n; i++) {
        const g = Math.floor(Math.floor(i / w) / CELL) * gw + Math.floor((i % w) / CELL);
        cellOf[i] = g;
        gCount[g]++;
        gFit[g] += valid[i];
        gGround[g] += groundPx[i];
        if (!valid[i]) gHole[g] = 1;
    }
    for (let g = 0; g < gn; g++) {
        gFit[g] = gFit[g] / gCount[g] > 0.5 ? 1 : 0;
        gGround[g] = gGround[g] / gCount[g] > 0.5 ? 1 : 0;
    }
    const near = (g) => {
        const gx = g % gw, gy = Math.floor(g / gw), list = [];
        for (let y = Math.max(0, gy - REACH); y < Math.min(gh, gy + REACH + 1); y++)
            for (let x = Math.max(0, gx - REACH); x < Math.min(gw, gx + REACH + 1); x++) {
                const k = y * gw + x;
                if (gFit[k]) list.push([k, Math.exp(-((x - gx) ** 2 + (y - gy) ** 2) / (2 * SPREAD * SPREAD))]);
            }
        return list;
    };
    const sources = new Map();
    for (let g = 0; g < gn; g++) if (gHole[g]) sources.set(g, near(g));

    /** A per-pixel field known on fitted pixels, filled in elsewhere from the fitted cells
     *  around of the same kind as the pixel's cell. */
    const kindOf = (i) => gGround[cellOf[i]];
    const fill = (values) => {
        const sums = [new Float64Array(gn), new Float64Array(gn)], counts = [new Float64Array(gn), new Float64Array(gn)];
        for (let i = 0; i < n; i++) {
            if (!valid[i]) continue;
            const k = kindOf(i), g = cellOf[i];
            sums[k][g] += values[i];
            counts[k][g]++;
        }
        const filled = [new Map(), new Map()];
        for (const [g, list] of sources)
            for (const k of [0, 1]) {
                let s = 0, wt = 0;
                for (const [c, ws] of list) if (counts[k][c]) { s += ws * (sums[k][c] / counts[k][c]); wt += ws; }
                // No source of this kind in reach: take any.
                if (!wt) for (const [c, ws] of list) if (counts[1 - k][c]) { s += ws * (sums[1 - k][c] / counts[1 - k][c]); wt += ws; }
                filled[k].set(g, wt ? s / wt : 0);
            }
        const out = Float64Array.from(values);
        for (let i = 0; i < n; i++) if (!valid[i]) out[i] = filled[kindOf(i)].get(cellOf[i]) ?? 0;
        return out;
    };

    const out = Buffer.alloc(n * 3);
    for (let c = 0; c < 3; c++) {
        const A = new Float64Array(n), B = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            A[i] = painting[i * 3 + c] / 255;
            B[i] = reference[i * 3 + c] / 255;
        }
        const weighted = (f) => sum(Float64Array.from(fit, (v, i) => v * f(i)));
        const sA = weighted((i) => A[i]), sB = weighted((i) => B[i]);
        const sAB = weighted((i) => A[i] * B[i]), sAA = weighted((i) => A[i] * A[i]);
        const ka = new Float64Array(n), kb = new Float64Array(n), kd = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            if (!valid[i]) continue;
            const mA = sA[i] / fitArea[i], mB = sB[i] / fitArea[i];
            const k = (sAB[i] / fitArea[i] - mA * mB) / (sAA[i] / fitArea[i] - mA * mA + eps);
            ka[i] = k;
            kb[i] = mB - k * mA;
            kd[i] = mB - mA;
        }
        const ma = sum(fill(ka)), mb = sum(fill(kb)), md = sum(fill(kd));
        const mapped = Float64Array.from(A, (v, i) => (ma[i] / area[i]) * v + mb[i] / area[i]);

        // Sky inside an "other" box: a borrowed mapping cannot know the painting's own broad light
        // there (a band, a haze), so the sky's broad light is drawn afresh as the smoothest
        // surface meeting the corrected sky around the box, and the painting's fine detail is laid
        // back over it. Ground in the box keeps its mapped colour and walls the surface in.
        const low = sum(mapped, DETAIL).map((v, i) => v / detailArea[i]);
        const result = Float64Array.from(mapped);
        for (const box of other) {
            const surface = membrane(low, skyPx, w, h, box);
            for (const [i, v] of surface) result[i] = v + mapped[i] - low[i];
        }

        for (let i = 0; i < n; i++) {
            const shifted = A[i] + md[i] / area[i];
            const q = result[i] * (1 - ownSoft[i]) + shifted * ownSoft[i];
            out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(q * 255)));
        }
    }
    return out;
};

/** `regrade` on two picture files, as a sharp image of the result. */
export const regradeFiles = async (paintingFile, referenceFile, options) => {
    const load = (file) => sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const [{ data: a, info }, { data: b, info: bi }] = await Promise.all([load(paintingFile), load(referenceFile)]);
    if (bi.width !== info.width || bi.height !== info.height)
        throw new Error(`regrade: ${referenceFile} is ${bi.width}x${bi.height}, not ${info.width}x${info.height}`);
    const raw = regrade(a, b, { ...options, width: info.width, height: info.height });
    return sharp(raw, { raw: { width: info.width, height: info.height, channels: 3 } });
};
