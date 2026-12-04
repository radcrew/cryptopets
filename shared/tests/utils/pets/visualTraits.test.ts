import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PET_ANIMALS, petVisualTraits, type PetVisualTraits } from '../../../src/utils/pets/visualTraits';

// The vectors were generated from the image service's own derivation, the one every painting was
// drawn from; this port must give every case the same traits.
const vectors = JSON.parse(
    readFileSync(join(__dirname, '../../../../contracts/test-vectors/pet-visual-traits.json'), 'utf8'),
) as { cases: { dna: string; rarity: number; speciesId: number | null; traits: PetVisualTraits }[] };

describe('petVisualTraits', () => {
    it("matches the image service's traits for every vector", () => {
        expect(vectors.cases.length).toBeGreaterThan(100);
        for (const { dna, rarity, speciesId, traits } of vectors.cases) {
            const input = { dna: BigInt(dna), rarity, ...(speciesId === null ? {} : { speciesId }) };
            expect(petVisualTraits(input), `dna=${dna} rarity=${rarity} speciesId=${speciesId}`).toEqual(traits);
        }
    });

    it("picks one of its archetype's three animals from the DNA, whatever gives the body", () => {
        const dna = 34_00_00_00_00_00_00n; // DNA pair 6 is 34: 34 / 8 = 4, and 4 % 3 = 1
        expect(petVisualTraits({ dna, rarity: 1, speciesId: 6 })).toMatchObject({ body: 6, animal: 1 });
        expect(PET_ANIMALS[6][1]).toBe('Rooster');
        expect(petVisualTraits({ dna, rarity: 1 })).toMatchObject({ body: 2, animal: 1 });
        expect(PET_ANIMALS[2][1]).toBe('Horse');
    });

    it('takes the body from the species when there is one, and from the DNA when there is not', () => {
        const dna = 3_000_000_000_000n; // DNA pair 6 is 03
        expect(petVisualTraits({ dna, rarity: 1, speciesId: 13 }).body).toBe(5);
        expect(petVisualTraits({ dna, rarity: 1 }).body).toBe(3);
    });
});
