import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { petVisualTraits, type PetVisualTraits } from '../../../src/utils/pets/visualTraits';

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

    it('takes the body from the species when there is one, and from the DNA when there is not', () => {
        const dna = 3_000_000_000_000n; // DNA pair 6 is 03
        expect(petVisualTraits({ dna, rarity: 1, speciesId: 13 }).body).toBe(5);
        expect(petVisualTraits({ dna, rarity: 1 }).body).toBe(3);
    });
});
