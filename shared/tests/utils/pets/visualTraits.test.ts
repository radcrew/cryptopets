import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PET_ANIMALS, PET_FEATURES, PET_PERSONAS, petVisualTraits, type PetVisualTraits } from '../../../src/utils/pets/visualTraits';

// The vectors were generated from the image service's own derivation, the one every painting was
// drawn from; this port must give every case the same traits.
const vectors = JSON.parse(
    readFileSync(join(__dirname, '../../../../contracts/test-vectors/pet-visual-traits.json'), 'utf8'),
) as { animals: string[][]; personas: string[]; features: string[]; cases: { dna: string; rarity: number; speciesId: number | null; traits: PetVisualTraits }[] };

describe('petVisualTraits', () => {
    it("matches the image service's traits for every vector", () => {
        expect(vectors.cases.length).toBeGreaterThan(100);
        for (const { dna, rarity, speciesId, traits } of vectors.cases) {
            const input = { dna: BigInt(dna), rarity, ...(speciesId === null ? {} : { speciesId }) };
            expect(petVisualTraits(input), `dna=${dna} rarity=${rarity} speciesId=${speciesId}`).toEqual(traits);
        }
    });

    it("picks one of its archetype's fifteen animals from the DNA, whatever gives the body", () => {
        const dna = 34_00_00_88_13_00_00n; // pairs 6, 3, 2 are 34, 88, 13: (238 + 264 + 13) % 15 = 5
        expect(petVisualTraits({ dna, rarity: 1, speciesId: 6 })).toMatchObject({ body: 6, animal: 5 });
        expect(PET_ANIMALS[6][5]).toBe('Hummingbird');
        expect(petVisualTraits({ dna, rarity: 1 })).toMatchObject({ body: 2, animal: 5 });
        expect(PET_ANIMALS[2][5]).toBe('Squirrel');
    });

    it("names the same 120 animals the image service does", () => {
        expect(PET_ANIMALS).toEqual(vectors.animals);
        expect(new Set(PET_ANIMALS.flat()).size).toBe(120);
    });

    it('names the same personas and signature features the image service does', () => {
        expect(PET_PERSONAS).toEqual(vectors.personas);
        expect(PET_FEATURES).toEqual(vectors.features);
        expect(new Set(PET_FEATURES).size).toBe(16);
    });

    it('gives every pet a persona and a feature, from DNA alone, whatever its species', () => {
        const dna = 7_934_056_188_134_207n;
        const traits = petVisualTraits({ dna, rarity: 3 });
        expect(traits.persona).toBeGreaterThanOrEqual(0);
        expect(traits.persona).toBeLessThan(PET_PERSONAS.length);
        expect(traits.feature).toBeLessThan(PET_FEATURES.length);
        expect(petVisualTraits({ dna, rarity: 3, speciesId: 2 })).toMatchObject({ persona: traits.persona, feature: traits.feature });
    });

    it('takes the body from the species when there is one, and from the DNA when there is not', () => {
        const dna = 3_000_000_000_000n; // DNA pair 6 is 03
        expect(petVisualTraits({ dna, rarity: 1, speciesId: 13 }).body).toBe(5);
        expect(petVisualTraits({ dna, rarity: 1 }).body).toBe(3);
    });
});
