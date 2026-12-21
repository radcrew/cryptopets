import { describe, expect, it } from 'vitest';
import { AtlasAttachmentLoader, MeshAttachment, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { PET_ANIMALS, type PetVisualTraits } from '@shared/core';

import { poseSheetFor, type PoseSheet } from '@components/game/pose-sheets';
import { atlasOf, rigOf } from '@components/shore/rig-data';

/** Every species with a pose sheet. */
const sheets: { species: string; sheet: PoseSheet }[] = PET_ANIMALS.flatMap((animals, body) =>
    animals.flatMap((_, animal) => poseSheetFor({ body, animal } as PetVisualTraits) ?? []),
);

describe('the islands rigs (development only)', () => {
    it('builds a rig Spine itself reads, for every species with legs', () => {
        expect(sheets.length).toBeGreaterThan(0);
        for (const { species, sheet } of sheets) {
            const rig = rigOf(sheet);
            if (!sheet.legs) {
                expect(rig, species).toBeNull();
                continue;
            }
            const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasOf(sheet)))).readSkeletonData(rig);
            expect(data.bones.map((bone) => bone.name), species).toEqual(['root', 'front', 'back']);
            expect(data.findAnimation('walk')?.duration, species).toBe(1);
            const mesh = data.defaultSkin?.getAttachment(0, 'picture');
            expect(mesh, species).toBeInstanceOf(MeshAttachment);
        }
    });

    // The picture bends only round the legs: every point weighs to its bones in full, and the
    // points well above the hip line follow the body alone.
    it('weighs every point of the mesh in full, and only the legs to the leg bones', () => {
        for (const { species, sheet } of sheets) {
            const rig = rigOf(sheet);
            if (!rig || !sheet.legs) continue;
            const { uvs, vertices } = rig.skins[0].attachments.picture.picture;
            let at = 0;
            for (let n = 0; n < uvs.length / 2; n++) {
                const count = vertices[at++];
                let total = 0;
                const bones: number[] = [];
                for (let b = 0; b < count; b++, at += 4) {
                    bones.push(vertices[at]);
                    total += vertices[at + 3];
                }
                expect(total, `${species} point ${n}`).toBeCloseTo(1, 2);
                if (uvs[n * 2 + 1] < sheet.legs.hip - 0.04) expect(bones, `${species} point ${n}`).toEqual([0]);
            }
        }
    });
});
