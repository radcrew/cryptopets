// A Spine rig for a species, built in code from its pose sheet (docs/plan-pet-rigs.md): its idle
// picture laid over a mesh, weighted to a bone at each pair of hips, with a walk that swings them.
// Plain data in Spine's JSON layout, with nothing of the Spine runtime here, so it can be checked
// without one; `rigs.ts` hands it to the runtime, in development only.
import type { PoseSheet } from '@components/game/pose-sheets';

/** Cells across and down the mesh laid over a picture. */
const GRID = 24;
/** How far, in degrees, each pair of legs swings either way from the hip in the rig's walk. */
const SWING = 22;
const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};
const round = (n: number) => Math.round(n * 100) / 100;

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

/**
 * A species' rig, as Spine's JSON reads it, or null for one with no legs to swing. Its units are
 * the picture's pixels, y up, from the frame's foot under the animal's middle (`portrait.x`), so
 * turning it round about its origin keeps it where it stood. The mesh's points below the hip line
 * follow the bone of the pair of legs above them, blending into the body over a short band at the
 * hip, between the two pairs and either side of them, so the picture bends there rather than tears.
 */
export const rigOf = (sheet: PoseSheet) => {
    if (!sheet.legs) return null;
    const F = sheet.frame;
    const { hip, split, from, to } = sheet.legs;
    const X = (u: number) => (u - sheet.portrait.x) * F;
    const Y = (v: number) => (1 - v) * F;
    const bones = [
        { name: 'root', at: [0, 0] },
        { name: 'front', at: [X((from + split) / 2), Y(hip)] },
        { name: 'back', at: [X((split + to) / 2), Y(hip)] },
    ] as const;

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
        const down = smooth(hip - 0.03, hip + 0.06, v);
        const span = smooth(from - 0.06, from + 0.01, u) * (1 - smooth(to - 0.01, to + 0.06, u));
        const toBack = smooth(split - 0.04, split + 0.04, u);
        const weights = [1 - down * span, down * span * (1 - toBack), down * span * toBack];
        const used = weights.map((w, b) => [b, w] as const).filter(([, w]) => w > 1e-4);
        const total = used.reduce((sum, [, w]) => sum + w, 0);
        vertices.push(used.length);
        for (const [b, w] of used) {
            vertices.push(b, round(X(u) - bones[b].at[0]), round(Y(v) - bones[b].at[1]), +(w / total).toFixed(4));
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
        animations: { walk: { bones: { front: { rotate: swing(SWING) }, back: { rotate: swing(-SWING) } } } },
    };
};

/** The rig's one atlas page: the species' idle picture, whole. */
export const atlasOf = (sheet: PoseSheet) =>
    ['idle.webp', `size:${sheet.frame},${sheet.frame}`, 'filter:Linear,Linear', 'pma:false', 'idle', `bounds:0,0,${sheet.frame},${sheet.frame}`, ''].join('\n');
