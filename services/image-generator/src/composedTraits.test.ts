/**
 * The 3.0 pets' composed traits: held to contracts/test-vectors/pet-visual-traits-v3.json, which
 * the game's own port (shared/src/utils/pets/visualTraits.ts) is held to as well, so a pet's
 * marketplace picture and its in-game pose sheet show the same animal in the same pose. The file
 * was generated from this derivation (scripts/gen-v3-trait-vectors.ts): fix a change, never the file.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { MONOREPO_POSE_SHEETS } from './poses.js';
import {
    ANIMAL_NAMES,
    birthGeneTotal,
    clampTier,
    deriveComposedTraits,
    PORTRAIT_POSES,
    speciesFolder,
    speciesSlot,
    tierFor,
    type ComposedTraits,
} from './traits.js';

const VECTORS = join('..', '..', 'contracts', 'test-vectors', 'pet-visual-traits-v3.json');
const describeIfPresent = existsSync(VECTORS) ? describe : describe.skip;

describeIfPresent('deriveComposedTraits vs the v3 trait vectors', () => {
    it('gives every case its recorded traits', () => {
        const { cases } = JSON.parse(readFileSync(VECTORS, 'utf8')) as {
            cases: { dna: string; rarity: number; speciesId: number; pattern: number; composed: ComposedTraits }[];
        };
        expect(cases.length).toBeGreaterThan(120);
        for (const { dna, speciesId, pattern, composed } of cases) {
            expect(deriveComposedTraits(BigInt(dna), speciesId), `dna=${dna} speciesId=${speciesId}`).toEqual(composed);
            expect(PORTRAIT_POSES[pattern]).toBe(composed.pose);
        }
    });
});

describe('speciesSlot', () => {
    it('reads the body from the low three bits and the animal from the rest', () => {
        expect(speciesSlot(0)).toEqual({ body: 0, animal: 0 });
        expect(speciesSlot(13)).toEqual({ body: 5, animal: 1 });
        expect(ANIMAL_NAMES[5][1]).toBe('Eagle');
        expect(speciesSlot(119)).toEqual({ body: 7, animal: 14 });
    });

    it('has no slot for an id past the 120 drawn species, or for no id at all', () => {
        expect(speciesSlot(120)).toBeNull();
        expect(speciesSlot(-1)).toBeNull();
        expect(speciesSlot(7.5)).toBeNull();
        expect(deriveComposedTraits(1n, 255)).toBeNull();
    });

    it('names a pose sheet folder that exists for every one of the 120 species', () => {
        if (!existsSync(MONOREPO_POSE_SHEETS)) return;
        for (let id = 0; id < 120; id++) {
            const folder = speciesFolder(speciesSlot(id)!);
            for (const pose of PORTRAIT_POSES) {
                expect(existsSync(join(MONOREPO_POSE_SHEETS, folder, `${pose}.webp`)), `${folder}/${pose}`).toBe(true);
            }
        }
    });
});

describe('tiers', () => {
    it('sums the six stat genes of 24-digit DNA, Speed (pair 8) included', () => {
        // Pairs 0 to 11: 7, 62, 45, 30, 71, 18, 0, 0, 55, 73, 81, 39 (the battle spec's worked example).
        expect(birthGeneTotal(398173550000187130456207n)).toBe(281);
    });

    it('raises the tier at every cut and not one point before', () => {
        expect(tierFor(297)).toBe(1);
        expect(tierFor(298)).toBe(2);
        expect(tierFor(491)).toBe(6);
        expect(tierFor(492)).toBe(7);
        expect(tierFor(594)).toBe(7);
    });

    it('clamps a stored tier to 1 to 7', () => {
        expect(clampTier(0)).toBe(1);
        expect(clampTier(7)).toBe(7);
        expect(clampTier(9)).toBe(7);
    });
});
