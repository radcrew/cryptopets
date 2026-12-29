import { describe, expect, it } from 'vitest';
import { AtlasAttachmentLoader, MeshAttachment, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { PET_ANIMALS, type PetVisualTraits } from '@shared/core';

import { poseSheetFor, type PoseSheet } from '@components/game/pose-sheets';
import { atlasOf, findLegs, rigOf } from '@components/shore/rig-data';

/** Every species with a pose sheet. */
const sheets: { species: string; sheet: PoseSheet }[] = PET_ANIMALS.flatMap((animals, body) =>
    animals.flatMap((_, animal) => poseSheetFor({ body, animal } as PetVisualTraits) ?? []),
);

const SIZE = 200;
/** A picture's alpha, solid inside each box, given as fractions of the frame: [left, top, right, bottom]. */
const picture = (boxes: [number, number, number, number][]) => {
    const alpha = new Uint8Array(SIZE * SIZE);
    for (const [l, t, r, b] of boxes) {
        for (let y = Math.round(t * SIZE); y < Math.round(b * SIZE); y++) {
            for (let x = Math.round(l * SIZE); x < Math.round(r * SIZE); x++) alpha[y * SIZE + x] = 255;
        }
    }
    return alpha;
};
/** A sheet as the leg finder and the rig read it. */
const sheetWith = (over: Partial<PoseSheet> = {}): PoseSheet =>
    ({
        frame: 768,
        foot: 0.9,
        portrait: { x: 0.5, y: 0.5, zoom: 1 },
        legs: { hip: 0.6, from: 0.2, to: 0.8 },
        ...over,
    }) as PoseSheet;

/**
 * An animal as the pose sheets draw them, in a three-quarter view facing left: its body above the
 * hip, and four legs interleaved across the picture, the near ones standing lower than the far.
 */
const THREE_QUARTER = picture([
    [0.15, 0.3, 0.85, 0.62], // body, down past the hip line
    [0.22, 0.62, 0.28, 0.9], // near front
    [0.36, 0.62, 0.41, 0.84], // far front, standing higher
    [0.55, 0.62, 0.6, 0.84], // far back
    [0.7, 0.62, 0.76, 0.9], // near back
]);


describe('finding the legs (development only)', () => {
    // A straight line between the front pair and the back pair crossed one of these legs
    // whatever its place, and the two halves of that leg swung opposite ways.
    it('finds each leg of a three-quarter view, whole, and pairs them by where their feet stand', () => {
        const map = findLegs(THREE_QUARTER, SIZE, sheetWith())!;
        expect(map.legs).toHaveLength(4);
        const byFoot = [...map.legs].sort((p, q) => p.foot[0] - q.foot[0]);
        expect(byFoot.map((leg) => leg.pair)).toEqual(['front', 'front', 'back', 'back']);
        // Each leg is traced up to the body, and every pixel of it carries its own label.
        for (const leg of map.legs) expect(leg.top[1]).toBeCloseTo(0.62, 1);
        for (const [x] of [[0.25], [0.385], [0.575], [0.73]]) {
            const column = Array.from({ length: Math.round(0.2 * SIZE) }, (_, i) => map.labels[(Math.round(0.65 * SIZE) + i) * SIZE + Math.round(x * SIZE)]);
            const solid = column.filter((label) => label !== -1);
            expect(new Set(solid).size, `leg at ${x}`).toBe(1);
        }
    });

    it("joins a bird's toes into its foot, and leaves a tail's tip that hangs high to the body", () => {
        const map = findLegs(
            picture([
                [0.2, 0.3, 0.8, 0.62],
                // A foot on three toes, and another.
                [0.3, 0.62, 0.34, 0.85],
                [0.26, 0.85, 0.28, 0.9], [0.31, 0.85, 0.33, 0.9], [0.36, 0.85, 0.38, 0.9],
                [0.26, 0.84, 0.38, 0.86],
                [0.62, 0.62, 0.66, 0.9],
                // A tail hanging below the hip, far above the ground.
                [0.76, 0.62, 0.78, 0.7],
            ]),
            SIZE,
            sheetWith(),
        )!;
        expect(map.legs.map((leg) => leg.pair).sort()).toEqual(['back', 'front']);
    });

    // One leg swinging while its partner stands still reads as a limp.
    it('finds no walk for legs all in one pair', () => {
        expect(findLegs(picture([[0.2, 0.3, 0.8, 0.62], [0.3, 0.62, 0.34, 0.9]]), SIZE, sheetWith())).toBeNull();
        expect(findLegs(THREE_QUARTER, SIZE, sheetWith({ legs: null }))).toBeNull();
    });
});

describe('the islands rigs (development only)', () => {
    // On every species' own frame and portrait, with the legs of the three-quarter animal above.
    it('builds a rig Spine itself reads, for every species with legs, a bone to each leg', () => {
        expect(sheets.length).toBeGreaterThan(0);
        const map = findLegs(THREE_QUARTER, SIZE, sheetWith())!;
        for (const { species, sheet } of sheets) {
            if (!sheet.legs) {
                expect(rigOf(sheet, map), species).toBeNull();
                continue;
            }
            const rig = rigOf(sheet, map)!;
            const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasOf(sheet)))).readSkeletonData(rig);
            expect(data.bones.map((bone) => bone.name), species).toEqual(['root', ...map.legs.map((_, n) => `leg${n}`)]);
            expect(data.findAnimation('walk')?.duration, species).toBe(1);
            expect(data.defaultSkin?.getAttachment(0, 'picture'), species).toBeInstanceOf(MeshAttachment);
        }
    });

    // The picture bends only round the legs: every point weighs to its bones in full, the points
    // well above the hip line follow the body alone, and no leg is shared between two bones.
    it('weighs every point in full, the body to the body, and each leg to its own bone alone', () => {
        const sheet = sheetWith();
        const map = findLegs(THREE_QUARTER, SIZE, sheet)!;
        const rig = rigOf(sheet, map)!;
        const { uvs, vertices } = rig.skins[0]!.attachments.picture.picture;
        let at = 0;
        for (let n = 0; n < uvs.length / 2; n++) {
            const [u, v] = [uvs[n * 2]!, uvs[n * 2 + 1]!];
            const count = vertices[at++]!;
            let total = 0;
            const bones: number[] = [];
            for (let b = 0; b < count; b++, at += 4) {
                bones.push(vertices[at]!);
                total += vertices[at + 3]!;
            }
            expect(total, `point ${n}`).toBeCloseTo(1, 2);
            if (v < 0.57) expect(bones, `point ${n}`).toEqual([0]);
            expect(bones.filter((b) => b > 0).length, `point ${n}`).toBeLessThanOrEqual(1);
            // On a leg's lower part, it moves with that leg whole.
            const label = map.labels[Math.min(SIZE - 1, Math.round(v * SIZE)) * SIZE + Math.min(SIZE - 1, Math.round(u * SIZE))]!;
            if (label >= 0 && v > 0.75) expect(bones, `point ${n}`).toEqual([label + 1]);
        }
    });
});
