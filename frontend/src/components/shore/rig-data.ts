// A Spine rig for a species, built in code from its pose sheet (docs/plan-pet-rigs.md): its idle
// picture laid over a mesh, weighted to a bone in each leg, with a walk that swings them.
// Plain data in Spine's JSON layout, with nothing of the Spine runtime here, so it can be checked
// without one; `rigs.ts` hands it to the runtime, in development only.
//
// The legs are found in the picture itself (`findLegs`), not split by a line. The pose sheets draw
// their animals in a three-quarter view, so the four legs interleave across the picture (near
// front, far front, near back, far back), and a line between the front pair and the back pair
// always crossed one of them: the two halves of that leg followed opposite swings, and it came
// apart. Each leg now follows its own bone whole.
import type { PoseSheet } from '@components/game/pose-sheets';

/** Cells across and down the mesh laid over a picture: fine enough that two legs standing close
 *  together rarely share a cell, which would stretch the pixels between them. */
const GRID = 48;
/** How far, in degrees, each pair of legs swings either way from the hip in the rig's walk. */
const SWING = 22;
/** Alpha at or above which a pixel is the animal: low enough that a crane's thin legs stay whole. */
const SOLID = 60;
/** A run of the animal wider than this share of the frame, below the hip, is body, not a leg: as
 *  wide as a duck's webbed foot or a raptor's claws, narrower than a belly. */
const WIDEST_LEG = 0.22;
/** A leg shorter than this share of the frame is a scrap of fur, not a leg; an otter's stubs are
 *  a little taller. */
const SHORTEST_LEG = 0.02;
/** Parts meeting within this share of the frame above where they stand are toes joining into a
 *  foot, and go on as one; legs meeting higher than that have reached the body. */
const FOOT = 0.05;
/** A leg stands on the ground: its foot no further than this share of the frame above the
 *  footline (a far leg stands a little higher in a three-quarter view). A tail's tip or the
 *  bottom of a belly hangs higher. */
const GROUND = 0.12;
const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};
const round = (n: number) => Math.round(n * 100) / 100;

/** One leg found in a picture, as fractions of the frame. */
export interface Leg {
    /** Which way it swings: with the front pair or the back one. */
    pair: 'front' | 'back';
    /** Where its foot stands. */
    foot: readonly [number, number];
    /** Where it meets the body, the point it swings about. */
    top: readonly [number, number];
}

/** A species' legs, found by `findLegs`: each leg, and which one every pixel of the picture's
 *  `size` by `size` copy belongs to (-1 for none). */
export interface LegMap {
    size: number;
    labels: Int16Array;
    legs: Leg[];
}

/**
 * Finds the legs in a species' idle picture, from its alpha at `size` by `size`. Each leg is
 * followed up from where it stands, row by row, until it joins the body: where it widens into the
 * belly, or reaches the hip line, or meets another leg. Parts that meet just above where they
 * stand are one from there on: a bird's toes join into its foot, two paws touching swing as one.
 * The legs are then split into the front
 * pair and the back pair at the widest gap between their feet, so the pairs come from where the
 * feet stand rather than from a line drawn across the picture. Null for a species with no legs to
 * swing, or a picture in which none can be told apart.
 */
export function findLegs(alpha: ArrayLike<number>, size: number, sheet: PoseSheet): LegMap | null {
    if (!sheet.legs) return null;
    const { hip, from, to } = sheet.legs;
    const left = Math.max(0, Math.floor((from - 0.04) * size));
    const right = Math.min(size - 1, Math.ceil((to + 0.04) * size));
    const top = Math.floor(hip * size);
    const widest = WIDEST_LEG * size;

    const labels = new Int16Array(size * size).fill(-1);
    /** Per part found: its foot, its highest row so far, whether it has joined the body, and the
     *  part it has merged into (itself while it has not). */
    const found: { foot: [number, number]; top: [number, number]; joined: boolean; into: number }[] = [];
    const root = (l: number): number => {
        while (found[l]!.into !== l) l = found[l]!.into;
        return l;
    };
    // A label per run in the row below: a part's index, -1 for nothing, -2 for body.
    let below: { a: number; b: number; label: number }[] = [];

    for (let y = size - 1; y >= top; y--) {
        const runs: { a: number; b: number; label: number }[] = [];
        let start = -1;
        for (let x = left; x <= right + 1; x++) {
            const solid = x <= right && alpha[y * size + x]! >= SOLID;
            if (solid && start < 0) start = x;
            if (!solid && start >= 0) {
                runs.push({ a: start, b: x - 1, label: -1 });
                start = -1;
            }
        }
        for (const run of runs) {
            const under = below.filter((r) => r.b >= run.a && r.a <= run.b);
            const legs = [...new Set(under.filter((r) => r.label >= 0).map((r) => root(r.label)))].filter((l) => !found[l]!.joined);
            const toes = legs.every((l) => found[l]!.foot[1] - y <= FOOT * size);
            const body = under.some((r) => r.label === -2) || run.b - run.a + 1 > widest || (legs.length > 1 && !toes);
            if (body) {
                // It joins the body here: every leg that ran into it ends.
                for (const l of legs) found[l]!.joined = true;
                run.label = -2;
            } else if (legs.length > 0) {
                // One leg, or toes meeting into a foot: the first carries on, standing on the lowest.
                const [first, ...rest] = legs as [number, ...number[]];
                for (const l of rest) {
                    found[l]!.into = first;
                    if (found[l]!.foot[1] > found[first]!.foot[1]) found[first]!.foot = found[l]!.foot;
                }
                run.label = first;
                found[first]!.top = [(run.a + run.b) / 2, y];
            } else if (under.length === 0 && found.length < 32_000) {
                // Nothing under it: the foot of a leg, a far leg standing higher in the picture.
                run.label = found.length;
                found.push({ foot: [(run.a + run.b) / 2, y], top: [(run.a + run.b) / 2, y], joined: false, into: found.length });
            } else {
                run.label = -2;
            }
            if (run.label >= 0) labels.fill(run.label, y * size + run.a, y * size + run.b + 1);
        }
        below = runs;
    }

    // Scraps, and anything not standing on the ground, are not legs: their pixels go back to the body.
    const kept = found
        .map((leg, i) => ({ ...leg, i }))
        .filter((leg) => leg.into === leg.i)
        .filter((leg) => leg.foot[1] - leg.top[1] >= SHORTEST_LEG * size && leg.foot[1] >= (sheet.foot - GROUND) * size);
    if (kept.length === 0) return null;
    const renumber = new Map(kept.map((leg, n) => [leg.i, n]));
    for (let p = 0; p < labels.length; p++) {
        if (labels[p]! >= 0) labels[p] = renumber.get(root(labels[p]!)) ?? -1;
    }

    // The front pair and the back pair: the animals face left, so the front legs stand on the left.
    // An even number of legs splits in half, as four do; an odd number (a leg hidden behind
    // another, or two legs touching) at the widest gap between the feet.
    const byFoot = [...kept].sort((p, q) => p.foot[0] - q.foot[0]);
    let cut = byFoot.length / 2;
    if (byFoot.length % 2 === 1) {
        let gap = -1;
        for (let n = 1; n < byFoot.length; n++) {
            const between = byFoot[n]!.foot[0] - byFoot[n - 1]!.foot[0];
            if (between > gap) {
                gap = between;
                cut = n;
            }
        }
    }
    const front = new Set(byFoot.slice(0, cut).map((leg) => leg.i));
    // A leg in each pair, or no walk at all: one leg swinging while its partner stands still reads
    // as a limp, and the pet glides on its picture instead.
    if (front.size === 0 || front.size === kept.length) return null;
    return {
        size,
        labels,
        legs: kept.map((leg) => ({
            pair: front.has(leg.i) ? 'front' : 'back',
            foot: [leg.foot[0] / size, leg.foot[1] / size],
            top: [leg.top[0] / size, leg.top[1] / size],
        })),
    };
}

/** A rotation key easing in and out on its way to the next. */
const key = (time: number, value: number, next?: { time: number; value: number }) => ({
    time,
    value,
    ...(next ? { curve: [time + (next.time - time) * 0.4, value, next.time - (next.time - time) * 0.4, next.value] } : {}),
});
const swing = (first: number) => [
    key(0, first, { time: 0.5, value: -first }),
    key(0.5, -first, { time: 1, value: first }),
    key(1, first),
];

/** The leg a point of the picture lies on, or the nearest one within a mesh cell of it, so the
 *  mesh's points just off a leg's edge follow it and do not stretch its outline; -1 for none. */
const legNear = (map: LegMap, u: number, v: number): number => {
    const { size, labels } = map;
    const cx = Math.min(size - 1, Math.round(u * size));
    const cy = Math.min(size - 1, Math.round(v * size));
    const reach = Math.ceil(size / GRID);
    let best = -1;
    let bestD = Infinity;
    for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
            const x = cx + dx;
            const y = cy + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const label = labels[y * size + x]!;
            const d = dx * dx + dy * dy;
            if (label >= 0 && d < bestD) {
                best = label;
                bestD = d;
            }
        }
    }
    return best;
};

/**
 * A species' rig, as Spine's JSON reads it, or null for one with no legs found to swing. Its units
 * are the picture's pixels, y up, from the frame's foot under the animal's middle (`portrait.x`), so
 * turning it round about its origin keeps it where it stood. Every point of the mesh on a leg
 * follows that leg's bone, fading into the body over the leg's top quarter so the picture bends
 * where the leg meets it rather than tearing; every other point follows the body.
 */
export const rigOf = (sheet: PoseSheet, map: LegMap | null) => {
    if (!sheet.legs || !map || map.legs.length === 0) return null;
    const F = sheet.frame;
    const X = (u: number) => (u - sheet.portrait.x) * F;
    const Y = (v: number) => (1 - v) * F;
    const legBones = map.legs.map((leg, n) => ({ name: `leg${n}`, at: [X(leg.top[0]), Y(leg.top[1])] as const }));
    const bones = [{ name: 'root', at: [0, 0] as const }, ...legBones];

    // The grid's points, its edge first (Spine reads the first `hull` points as the outline).
    const points: [number, number][] = [];
    for (let i = 0; i < GRID; i++) points.push([i, 0]);
    for (let j = 0; j < GRID; j++) points.push([GRID, j]);
    for (let i = GRID; i > 0; i--) points.push([i, GRID]);
    for (let j = GRID; j > 0; j--) points.push([0, j]);
    for (let j = 1; j < GRID; j++) for (let i = 1; i < GRID; i++) points.push([i, j]);
    const index = new Map(points.map(([i, j], n) => [`${i},${j}`, n]));
    const at = (i: number, j: number) => index.get(`${i},${j}`)!;

    const uvs: number[] = [];
    const vertices: number[] = [];
    for (const [i, j] of points) {
        const u = i / GRID;
        const v = j / GRID;
        uvs.push(+u.toFixed(5), +v.toFixed(5));
        const leg = v < sheet.legs.hip - 0.03 ? -1 : legNear(map, u, v);
        const reach = leg >= 0 ? map.legs[leg]! : null;
        // Down the leg from where it meets the body, over its top quarter.
        const t = reach ? smooth(reach.top[1], reach.top[1] + 0.25 * (reach.foot[1] - reach.top[1]), v) : 0;
        const weights: [number, number][] = t < 1e-4 ? [[0, 1]] : t > 1 - 1e-4 ? [[leg + 1, 1]] : [[0, 1 - t], [leg + 1, t]];
        vertices.push(weights.length);
        for (const [b, w] of weights) {
            vertices.push(b, round(X(u) - bones[b]!.at[0]), round(Y(v) - bones[b]!.at[1]), +w.toFixed(4));
        }
    }
    const triangles: number[] = [];
    for (let j = 0; j < GRID; j++) {
        for (let i = 0; i < GRID; i++) triangles.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
    }

    return {
        skeleton: { spine: '4.3.13', width: F, height: F },
        bones: bones.map(({ name, at: [x, y] }) => (name === 'root' ? { name } : { name, parent: 'root', x: round(x), y: round(y) })),
        slots: [{ name: 'picture', bone: 'root', attachment: 'picture' }],
        skins: [
            {
                name: 'default',
                attachments: { picture: { picture: { type: 'mesh', path: 'idle', uvs, triangles, vertices, hull: GRID * 4, width: F, height: F } } },
            },
        ],
        // One stride a second: each pair swings forward and back, the back pair half a stride behind.
        animations: {
            walk: {
                bones: Object.fromEntries(map.legs.map((leg, n) => [`leg${n}`, { rotate: swing(leg.pair === 'front' ? SWING : -SWING) }])),
            },
        },
    };
};

/** The rig's one atlas page: the species' idle picture, whole. */
export const atlasOf = (sheet: PoseSheet) =>
    ['idle.webp', `size:${sheet.frame},${sheet.frame}`, 'filter:Linear,Linear', 'pma:false', 'idle', `bounds:0,0,${sheet.frame},${sheet.frame}`, ''].join('\n');
