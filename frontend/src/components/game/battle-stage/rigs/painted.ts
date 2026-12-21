// Living paintings (docs/plan-pet-rigs.md): a `RigKit` that makes a pet's body out of its own
// painting, the picture its NFT shows. The painting's dark background is cut away in the browser,
// the pet is given a rim of its side's neon, and the cut-out is hung on a Phaser Rope, a strip
// that bends, so the pet sways and breathes while it waits, leans into a blow, rears to cast and
// recoils when struck. The stage still moves, squashes and flattens the whole pet around it.
// A pet whose painting the canvas may not read stays its token.
import type Phaser from 'phaser';

import { drained } from '../drain';
import type { PetRig, RigClip, RigKit, StagePet } from '../stage';

/** The painting is worked on at this size, in pixels. */
const WORK = 384;
/** How many segments the cut-out bends along, top to bottom. */
const SEGMENTS = 16;
/** Room left around the cut-out for its neon rim. A rig that hangs its own cut-outs on the
 *  living painting (`animate`) leaves the same room. */
export const PAD = 14;

/** Each side's neon: your side's cyan, the rival's magenta. */
const RIM = ['#7dd6ff', '#ff7bcb'] as const;

/** Where the pet is in a picture: its first and last columns and rows, in pixels. */
export type Bounds = { x0: number; y0: number; x1: number; y1: number };

/**
 * The pixel work of `cutOut`, on a square RGBA picture `size` pixels across: clears the
 * background's alpha in place, softens the pet's edge, and returns where the pet is, or null
 * when nothing sensible is left.
 */
export const cutPixels = (d: Uint8ClampedArray, size: number): Bounds | null => {
    const n = size * size;
    const lum = (i: number) => (d[i * 4]! * 3 + d[i * 4 + 1]! * 6 + d[i * 4 + 2]!) / 10;

    // The background's colour: the average of the picture's border.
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
    for (let k = 0; k < size; k++) {
        border(k);
        border(n - size + k);
        border(k * size);
        border(k * size + size - 1);
    }
    br /= count;
    bg /= count;
    bb /= count;
    const far = (i: number) => Math.abs(d[i * 4]! - br) + Math.abs(d[i * 4 + 1]! - bg) + Math.abs(d[i * 4 + 2]! - bb);
    const step = (a: number, b: number) =>
        Math.max(Math.abs(d[a * 4]! - d[b * 4]!), Math.abs(d[a * 4 + 1]! - d[b * 4 + 1]!), Math.abs(d[a * 4 + 2]! - d[b * 4 + 2]!));

    // Art version 2 arrives already cut out, on a transparent picture: its ground is whatever is
    // transparent, and nothing needs guessing. It is told by how much of the whole picture is
    // fully transparent rather than by its edges, which a pet standing on the bottom edge (or
    // filling the frame) would hide. The rest of this handles older, opaque pictures.
    let open = 0;
    for (let i = 0; i < n; i++) if (d[i * 4 + 3] === 0) open++;
    const clear = open > n * 0.05;
    const solid = (i: number) => d[i * 4 + 3]! >= 128;

    // A battle sprite stands on a flat, light ground, which is cut away by its colour alone; a
    // painting's dark vignette changes smoothly, so it is followed step by step instead.
    const flat = !clear && (br * 3 + bg * 6 + bb) / 10 > 170;

    const grey = (i: number) =>
        Math.max(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!) - Math.min(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!);

    // Flood the background in from the edges, following its gradient.
    const gone = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    const seed = (i: number) => {
        if (!gone[i] && (clear ? !solid(i) : flat ? far(i) < 70 : lum(i) < 90 && far(i) < 90)) {
            gone[i] = 1;
            queue[tail++] = i;
        }
    };
    for (let k = 0; k < size; k++) {
        seed(k);
        seed(n - size + k);
        seed(k * size);
        seed(k * size + size - 1);
    }
    const spread = (from: number, to: number) => {
        if (gone[to]) return;
        if (clear) {
            if (solid(to)) return;
        } else if (flat) {
            // The ground, or the pale grey shadow the model likes to lay under a sprite's feet.
            const shadow = lum(to) > 120 && grey(to) < 16 && step(from, to) <= 10;
            if (!shadow && (far(to) > 80 || step(from, to) > 14)) return;
        } else if (lum(to) > 80 || far(to) > 100 || step(from, to) > 7) return;
        gone[to] = 1;
        queue[tail++] = to;
    };
    while (head < tail) {
        const i = queue[head++]!;
        const x = i % size;
        if (x > 0) spread(i, i - 1);
        if (x < size - 1) spread(i, i + 1);
        if (i >= size) spread(i, i - size);
        if (i < n - size) spread(i, i + size);
    }

    // Fills one piece outward from `start` through every neighbour `open` lets in, leaving its
    // pixels in `queue[0..tail)`. The neighbours are visited one by one rather than gathered in a
    // list, so the hundreds of thousands of pixels allocate nothing.
    const fill = (start: number, open: (j: number) => boolean) => {
        head = 0;
        tail = 0;
        queue[tail++] = start;
        while (head < tail) {
            const i = queue[head++]!;
            const x = i % size;
            if (x > 0 && open(i - 1)) queue[tail++] = i - 1;
            if (x < size - 1 && open(i + 1)) queue[tail++] = i + 1;
            if (i >= size && open(i - size)) queue[tail++] = i - size;
            if (i < n - size && open(i + size)) queue[tail++] = i + size;
        }
    };

    // A flat ground also shows through gaps the flood cannot reach, between a sprite's legs or
    // under its tail: any patch of the ground's exact colour bigger than an eye's highlight goes.
    if (flat) {
        const seen = new Uint8Array(n);
        const ground = (j: number) => {
            if (gone[j] || seen[j] || far(j) > 30) return false;
            seen[j] = 1;
            return true;
        };
        for (let start = 0; start < n; start++) {
            if (!ground(start)) continue;
            fill(start, ground);
            if (tail >= 50) for (let k = 0; k < tail; k++) gone[queue[k]!] = 1;
        }
    }

    // Keep only the largest piece of what is left.
    const piece = new Int32Array(n);
    let best = 0;
    let bestSize = 0;
    let label = 0;
    const join = (j: number) => {
        if (gone[j] || piece[j]) return false;
        piece[j] = label;
        return true;
    };
    for (let start = 0; start < n; start++) {
        if (gone[start] || piece[start]) continue;
        label++;
        piece[start] = label;
        fill(start, join);
        if (tail > bestSize) {
            bestSize = tail;
            best = label;
        }
    }
    // A cut-out that is nearly nothing, or nearly everything, is a painting this cannot read.
    if (bestSize < n * 0.04 || bestSize > n * 0.85) return null;

    // Fur in shadow can be as dark as the background and get cut away with it, leaving a hole
    // in the pet. A gap with the pet close by on all four sides of it (within REACH pixels left,
    // right, above and below) is given back; wider gaps, such as the space between a pet and its
    // splash, stay cut.
    const REACH = 22;
    const near = new Uint8Array(n);
    const scan = (start: number, stride: number, bit: number) => {
        let since = REACH + 1;
        for (let k = 0, i = start; k < size; k++, i += stride) {
            since = piece[i] === best ? 0 : since + 1;
            if (since <= REACH) near[i]! |= bit;
        }
    };
    for (let k = 0; k < size; k++) {
        scan(k * size, 1, 1);
        scan(k * size + size - 1, -1, 2);
        scan(k, size, 4);
        scan(n - size + k, -size, 8);
    }
    // (A sprite's gaps are real gaps, so nothing is given back to it.)
    if (!flat && !clear) for (let i = 0; i < n; i++) if (near[i] === 15) piece[i] = best;

    // Soften the edge, and find the pet's bounds.
    const kept = (i: number) => (piece[i] === best ? 1 : 0);
    let x0 = size;
    let y0 = size;
    let x1 = 0;
    let y1 = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = y * size + x;
            let sum = 0;
            let cells = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
                    sum += kept(yy * size + xx);
                    cells++;
                }
            }
            const alpha = kept(i) ? sum / cells : 0;
            d[i * 4 + 3] = Math.round((clear ? d[i * 4 + 3]! : 255) * alpha * alpha);
            if (alpha > 0.5) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }
    }
    return { x0, y0, x1, y1 };
};

/**
 * Readies a pet's picture for the stage: the pet alone, cropped to its bounds, with a rim of
 * its side's neon. Art version 2 is served already cut out, on a transparent picture, and is
 * used as it is. Older pictures are cut out here: a flat light ground by its colour, and version
 * 1's "plain dark vignette background" as whatever dark, smoothly changing colour can be reached
 * from the picture's edges. Only the largest piece left is kept, which drops anything floating
 * apart from the pet. Returns null when nothing sensible is left.
 */
export const cutOut = (painting: CanvasImageSource, rim: string): HTMLCanvasElement | null => {
    const work = document.createElement('canvas');
    work.width = WORK;
    work.height = WORK;
    const g = work.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(painting, 0, 0, WORK, WORK);
    let pixels: ImageData;
    try {
        pixels = g.getImageData(0, 0, WORK, WORK);
    } catch {
        return null;
    }
    const bounds = cutPixels(pixels.data, WORK);
    if (!bounds) return null;
    const { x0, y0, x1, y1 } = bounds;
    g.putImageData(pixels, 0, 0);

    // The pet alone, with a rim of its side's neon behind it.
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const out = document.createElement('canvas');
    out.width = w + PAD * 2;
    out.height = h + PAD * 2;
    const o = out.getContext('2d');
    if (!o) return null;
    o.shadowColor = rim;
    o.shadowBlur = 9;
    o.drawImage(work, x0, y0, w, h, PAD, PAD, w, h);
    o.drawImage(work, x0, y0, w, h, PAD, PAD, w, h);
    o.shadowBlur = 0;
    o.drawImage(work, x0, y0, w, h, PAD, PAD, w, h);
    return out;
};

/** How tall a pet stands, and how wide it may spread, for each pixel of the token it stands in
 *  for: a little taller than the token, and never so wide that a long, low pet covers its
 *  neighbours' tiles or runs off the canvas. */
const FIT_TALL = 1.35;
const FIT_WIDE = 1.6;

/** The scale that fits a cut-out `width` by `height` pixels (its rim's padding included) in the
 *  box a token `size` pixels across stands in. */
export const fitScale = (width: number, height: number, size: number) =>
    Math.min((size * FIT_TALL) / Math.max(1, height - PAD * 2), (size * FIT_WIDE) / Math.max(1, width - PAD * 2));

/** Hangs a cut-out on a bending strip and gives it its moods: the living painting. The pose rig
 *  (`posed.ts`) hangs each of a species' poses on one. */
export const animate = (scene: Phaser.Scene, key: string, cut: HTMLCanvasElement): PetRig => {
    const h = cut.height;
    scene.textures.addCanvas(key, cut);
    // The same picture with its colour drained, which the pet wears once knocked out.
    const outKey = `${key}-out`;
    scene.textures.addCanvas(outKey, drained(cut));
    // Points down the strip's middle, top to bottom; moving one sideways bends the pet there.
    const points = Array.from({ length: SEGMENTS + 1 }, (_, i) => ({ x: 0, y: (i / SEGMENTS) * h }));
    const rope = scene.add.rope(0, 0, key, undefined, points, false);
    // The feet stand on the group's origin, a little above the cut-out's padded bottom edge.
    rope.setPosition(0, -h + PAD);
    const view = scene.add.container(0, 0, [rope]);

    let mood: RigClip = 'idle';
    let time = Math.random() * 10;
    // A lean, toward (positive) or away from the rival, eased toward its target like a spring.
    let lean = 0;
    let leanTo = 0;
    let stretch = 1;
    let stretchTo = 1;
    let shake = 0;
    let timer: Phaser.Time.TimerEvent | null = null;

    const update = (_now: number, delta: number) => {
        const dt = Math.min(delta, 50) / 1000;
        time += dt;
        lean += (leanTo - lean) * Math.min(1, dt * 14);
        stretch += (stretchTo - stretch) * Math.min(1, dt * 12);
        shake *= Math.max(0, 1 - dt * 9);
        const out = mood === 'ko';
        const sway = out ? 0 : mood === 'victory' ? 0.05 : 0.016;
        const speed = mood === 'victory' ? 7 : 1.7;
        for (let i = 0; i <= SEGMENTS; i++) {
            // The head moves most; the feet stay planted.
            const up = 1 - i / SEGMENTS;
            const bend = up * up;
            points[i]!.x =
                (Math.sin(time * speed + up * 1.6) * sway * bend + -lean * bend * 0.22) * h +
                Math.sin(time * 70 + i) * shake * up * 3;
        }
        rope.setDirty();
        const breath = out ? 1 : 1 + Math.sin(time * 2.1) * 0.012;
        rope.setScale(1 / stretch ** 0.5, stretch * breath);
        rope.setPosition(0, (-h + PAD) * stretch * breath);
    };
    scene.events.on('update', update);
    view.once('destroy', () => {
        scene.events.off('update', update);
        timer?.remove();
    });

    const back = (ms: number) => {
        timer?.remove();
        timer = scene.time.delayedCall(ms, () => {
            leanTo = 0;
            stretchTo = 1;
            if (mood !== 'ko' && mood !== 'victory') mood = 'idle';
        });
    };

    return {
        view,
        fit(size, team) {
            // Pets are painted facing left (art version 4), which suits the rival on the right; your
            // own pet, on the left, is mirrored to face it. A lean "toward the rival" is to the left
            // in the picture, and the mirror turns it round with the pet.
            const scale = fitScale(cut.width, h, size);
            view.setScale(team === 0 ? -scale : scale, scale);
        },
        play(clip) {
            if ((clip === 'ko') !== (mood === 'ko')) rope.setTexture(clip === 'ko' ? outKey : key);
            mood = clip;
            if (clip === 'attack') {
                // Back for the wind-up, then hard forward as the blow lands.
                leanTo = -0.35;
                timer?.remove();
                timer = scene.time.delayedCall(110, () => {
                    leanTo = 1;
                    stretchTo = 0.96;
                    back(300);
                });
            } else if (clip === 'cast') {
                leanTo = -0.25;
                stretchTo = 1.09;
                back(420);
            } else if (clip === 'hurt') {
                leanTo = -0.9;
                stretchTo = 0.94;
                shake = 1;
                back(260);
            } else {
                timer?.remove();
                leanTo = 0;
                stretchTo = 1;
            }
        },
        tint(colour) {
            rope.setColors(colour ?? 0xffffff);
        },
        soul() {
            // The picture in its own colours, its feet where the rope's are, at the rig's size and
            // facing the way it faces.
            return scene.add.image(0, 0, key).setOrigin(0.5, (h - PAD) / h).setScale(view.scaleX, view.scaleY);
        },
    };
};

/** Finished cut-outs (or null, for a painting that could not be cut out), by side and painting,
 *  oldest first. Cutting a pet out takes some 13 to 25 ms on the main thread, and a team battle
 *  starts a new stage with six pets on every replay; the canvas is only read from once it is
 *  made, so every stage can share it. */
const cuts = new Map<string, HTMLCanvasElement | null>();
const CUTS_KEPT = 24;

/** A pet's cut-out, made once per painting and side and kept for the next stage. */
export const cutOutFor = (pet: StagePet): HTMLCanvasElement | null => {
    if (!pet.painting) return null;
    const rim = RIM[pet.team];
    if (!pet.art) return cutOut(pet.painting, rim);
    const key = `${pet.team} ${pet.art}`;
    if (cuts.has(key)) {
        // Used again, so it is the last to go.
        const cut = cuts.get(key) ?? null;
        cuts.delete(key);
        cuts.set(key, cut);
        return cut;
    }
    const cut = cutOut(pet.painting, rim);
    cuts.set(key, cut);
    if (cuts.size > CUTS_KEPT) cuts.delete(cuts.keys().next().value!);
    return cut;
};

export function createPaintedRigKit(): RigKit {
    return {
        preload() {},
        make(scene, pet) {
            const cut = cutOutFor(pet);
            return cut ? animate(scene, `painted-${pet.key}`, cut) : null;
        },
    };
}
