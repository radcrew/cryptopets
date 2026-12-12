/**
 * Holds `derivePetVisualTraits` to `contracts/test-vectors/pet-visual-traits.json`, which other
 * ports of it are held to as well (`shared/src/utils/pets/visualTraits.ts`, which the game uses
 * to build a pet's rig from the same traits its painting was drawn from). The file was generated
 * from this function, so a failure here means this derivation changed, and every pet's art with
 * it: fix the change, never the file.
 *
 * Skipped when the monorepo is absent, so the service still tests standalone.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { derivePetVisualTraits, type PetVisualTraits } from './traits.js';

const VECTORS = join('..', '..', 'contracts', 'test-vectors', 'pet-visual-traits.json');

interface TraitCase {
    dna: string;
    rarity: number;
    speciesId: number | null;
    traits: PetVisualTraits;
}

const describeIfPresent = existsSync(VECTORS) ? describe : describe.skip;

describeIfPresent('derivePetVisualTraits vs the shared trait vectors', () => {
    it('gives every case its recorded traits', () => {
        const { cases } = JSON.parse(readFileSync(VECTORS, 'utf8')) as { cases: TraitCase[] };
        expect(cases.length).toBeGreaterThan(100);
        for (const { dna, rarity, speciesId, traits } of cases) {
            const input = { dna: BigInt(dna), rarity, ...(speciesId === null ? {} : { speciesId }) };
            expect(derivePetVisualTraits(input), `dna=${dna} rarity=${rarity} speciesId=${speciesId}`).toEqual(traits);
        }
    });
});
