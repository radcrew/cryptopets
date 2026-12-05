/**
 * Cuts a pet out of the flat ground it is painted on, so its art is the pet alone on a
 * transparent picture: it can stand in a battle scene, sit on any card, and be rigged
 * (docs/plan-pet-rigs.md).
 *
 * The image model cannot paint transparency, so the prompt asks for a flat white ground with
 * nothing around the pet (prompt.ts), and this removes it: a flood from the picture's edges
 * through whatever is the ground's colour, or the pale grey shadow the model likes to lay under
 * the feet; then any patch of the ground's exact colour the flood could not reach, between the
 * legs or under a tail; then everything but the largest piece left, and a softened edge.
 *
 * Pure byte work on a decoded PNG, so the same painting always gives the same cut-out.
 */

import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

export class CutoutError extends Error {}

/** Patches of ground this small inside the pet are left: an eye's highlight, a tooth. */
const SMALLEST_GAP = 0.00034;

/** The picture as RGBA bytes. Image models answer in either format whatever the request says
 *  (Leonardo's Phoenix sends JPEG, SDXL sends PNG), so the bytes decide, not the name. */
const decode = (bytes: Buffer): { width: number; height: number; data: Uint8Array } => {
    try {
        if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
        return PNG.sync.read(bytes);
    } catch {
        throw new CutoutError('the picture is neither a PNG nor a JPEG');
    }
};

/**
 * Returns the picture, a PNG or a JPEG, as a PNG with its ground made transparent. Throws `CutoutError` when what is left is
 * nearly nothing or nearly everything, which means the picture has no flat ground to remove.
 */
export const cutOutPet = (png: Buffer): Buffer => {
    const { width: w, height: h, data: d } = decode(png);
    const n = w * h;
    const lum = (i: number) => (d[i * 4]! * 3 + d[i * 4 + 1]! * 6 + d[i * 4 + 2]!) / 10;
    const grey = (i: number) =>
        Math.max(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!) - Math.min(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!);

    // The ground's colour: the average of the picture's border.
    let br = 0;
    let bg = 0;
    let bb = 0;
    let count = 0;
    const border = (i: number) => {
        br += d[i * 4]!;
        bg += d[i * 4 + 1]!;
        bb += d[i * 4 + 2]!;
        count++;
    };
    for (let x = 0; x < w; x++) {
        border(x);
        border(n - w + x);
    }
    for (let y = 0; y < h; y++) {
        border(y * w);
        border(y * w + w - 1);
    }
    br /= count;
    bg /= count;
    bb /= count;
    if ((br * 3 + bg * 6 + bb) / 10 < 170) throw new CutoutError('the picture has no light, flat ground to cut away');
    const far = (i: number) => Math.abs(d[i * 4]! - br) + Math.abs(d[i * 4 + 1]! - bg) + Math.abs(d[i * 4 + 2]! - bb);
    const step = (a: number, b: number) =>
        Math.max(Math.abs(d[a * 4]! - d[b * 4]!), Math.abs(d[a * 4 + 1]! - d[b * 4 + 1]!), Math.abs(d[a * 4 + 2]! - d[b * 4 + 2]!));

    const gone = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    const seed = (i: number) => {
        if (!gone[i] && far(i) < 70) {
            gone[i] = 1;
            queue[tail++] = i;
        }
    };
    for (let x = 0; x < w; x++) {
        seed(x);
        seed(n - w + x);
    }
    for (let y = 0; y < h; y++) {
        seed(y * w);
        seed(y * w + w - 1);
    }
    const spread = (from: number, to: number) => {
        if (gone[to]) return;
        // The shadow laid under the feet: pale, and nearly colourless or lightly tinted by the pet.
        const shadow = lum(to) > 150 && grey(to) < 40 && step(from, to) <= 12;
        if (!shadow && (far(to) > 80 || step(from, to) > 14)) return;
        gone[to] = 1;
        queue[tail++] = to;
    };
    const neighbours = (i: number): number[] => {
        const x = i % w;
        return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1];
    };
    while (head < tail) {
        const i = queue[head++]!;
        for (const j of neighbours(i)) if (j >= 0) spread(i, j);
    }

    // Ground the flood could not reach. Between a pet's legs the ground is often shaded, so a
    // pale, colourless patch counts as ground too, but only a large one: an eye's white or a
    // tooth is pale and colourless as well.
    const pale = (i: number) => lum(i) > 165 && grey(i) < 26;
    const groundLike = (i: number) => far(i) <= 30 || pale(i);
    const seen = new Uint8Array(n);
    const smallest = Math.max(12, Math.round(n * SMALLEST_GAP));
    const smallestPale = Math.round(n * 0.0016);
    for (let start = 0; start < n; start++) {
        if (gone[start] || seen[start] || !groundLike(start)) continue;
        head = 0;
        tail = 0;
        queue[tail++] = start;
        seen[start] = 1;
        while (head < tail) {
            for (const j of neighbours(queue[head++]!)) {
                if (j < 0 || gone[j] || seen[j] || !groundLike(j)) continue;
                seen[j] = 1;
                queue[tail++] = j;
            }
        }
        // A patch of the ground's exact colour goes at any size above a speck; one that is only
        // pale has to be large.
        let exact = 0;
        for (let k = 0; k < tail; k++) if (far(queue[k]!) <= 30) exact++;
        if (exact >= smallest || tail >= smallestPale) for (let k = 0; k < tail; k++) gone[queue[k]!] = 1;
    }

    // Only the largest piece of what is left is the pet.
    const piece = new Int32Array(n);
    let best = 0;
    let bestSize = 0;
    let label = 0;
    for (let start = 0; start < n; start++) {
        if (gone[start] || piece[start]) continue;
        label++;
        head = 0;
        tail = 0;
        queue[tail++] = start;
        piece[start] = label;
        while (head < tail) {
            for (const j of neighbours(queue[head++]!)) {
                if (j < 0 || gone[j] || piece[j]) continue;
                piece[j] = label;
                queue[tail++] = j;
            }
        }
        if (tail > bestSize) {
            bestSize = tail;
            best = label;
        }
    }
    if (bestSize < n * 0.04 || bestSize > n * 0.85) {
        throw new CutoutError(`the cut-out kept ${Math.round((bestSize / n) * 100)}% of the picture`);
    }

    // A softened edge: each kept pixel's alpha is how much of its 3 by 3 neighbourhood is kept.
    const alpha = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (piece[i] !== best) continue;
            let sum = 0;
            let cells = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    sum += piece[yy * w + xx] === best ? 1 : 0;
                    cells++;
                }
            }
            const a = sum / cells;
            alpha[i] = Math.round(255 * a * a);
        }
    }
    for (let i = 0; i < n; i++) d[i * 4 + 3] = alpha[i]!;
    const out = new PNG({ width: w, height: h });
    out.data = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
    return PNG.sync.write(out, { colorType: 6 });
};
