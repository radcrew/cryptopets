import { describe, expect, it } from 'vitest';
import { PET_ANIMALS, type PetVisualTraits } from '@shared/core';

import { POSES, poseSheetFor } from '@components/game/pose-sheets';

const traitsOf = (body: number, animal: number) => ({ body, animal }) as PetVisualTraits;

describe('poseSheetFor', () => {
    // The registry names its animals by the numbers a pet's traits carry rather than reading the
    // shared table of names; this holds the two together.
    it('finds a sheet exactly for the animal each one is named after', () => {
        const found: string[] = [];
        PET_ANIMALS.forEach((animals, body) =>
            animals.forEach((name, animal) => {
                const sheet = poseSheetFor(traitsOf(body, animal));
                if (sheet) {
                    expect(sheet.species).toBe(name.toLowerCase());
                    found.push(sheet.species);
                }
            }),
        );
        expect(found.sort()).toEqual(['crab', 'fox', 'owl']);
    });

    it('gives every sheet all its poses, and leaves pets without traits to their paintings', () => {
        for (const species of [traitsOf(2, 0), traitsOf(5, 0), traitsOf(1, 4)]) {
            const sheet = poseSheetFor(species)!.sheet;
            for (const pose of POSES) expect(sheet.poses[pose]).toBeTruthy();
            expect(sheet.cry.eyes).toHaveLength(2);
        }
        expect(poseSheetFor(undefined)).toBeNull();
        expect(poseSheetFor(traitsOf(0, 0))).toBeNull();
    });
});
