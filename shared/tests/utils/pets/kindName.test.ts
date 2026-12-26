import { describe, expect, it } from 'vitest';

import { getPetElement } from '../../../src/utils/ethereum/petCard';
import { PET_ELEMENT_NAMES, petKindName } from '../../../src/utils/pets/kindName';
import { PET_ANIMALS, petVisualTraits } from '../../../src/utils/pets/visualTraits';

describe('petKindName', () => {
    it('names the element in the order getPetElement picks it', () => {
        PET_ELEMENT_NAMES.forEach((name, i) => expect(getPetElement(BigInt(i))).toBe(name.toLowerCase()));
    });

    it('names the animal its picture shows', () => {
        const dna = 7934056188134207n;
        const { body, animal } = petVisualTraits({ dna, rarity: 1 });
        expect(petKindName({ dna })).toBe(`${PET_ELEMENT_NAMES[Number((dna % 100n) % 6n)]} ${PET_ANIMALS[body][animal]}`);
    });

    it('reads the element from DNA pair 0, as combat and the art do', () => {
        // 700 % 6 is 4 (Shadow), but pair 0 is 00, which is Fire.
        expect(petKindName({ dna: 700n }).startsWith('Fire')).toBe(true);
    });

    it('takes the body from the species id where a pet has one', () => {
        const dna = 7934056188134207n;
        const { animal } = petVisualTraits({ dna, rarity: 1 });
        expect(petKindName({ dna, speciesId: 0 })).toBe(`${PET_ELEMENT_NAMES[Number((dna % 100n) % 6n)]} ${PET_ANIMALS[0][animal]}`);
    });

    it("names a 3.0 EVM pet's animal from its species id", () => {
        // Species 13 is body 5, animal 1; DNA pair 0 is 7, so Water.
        expect(petKindName({ dna: 398173550000187130456207n, speciesId: 13, chain: 'evm' })).toBe('Water Eagle');
    });

    // Its DNA alone would name a different animal, so only the element is said until the species
    // id is to hand (a battle snapshot's pet, a lookup still loading).
    it('names only the element of a 3.0 EVM pet whose species id is not known', () => {
        expect(petKindName({ dna: 398173550000187130456207n, chain: 'evm' })).toBe('Water');
        expect(petKindName({ dna: 398173550000187130456207n, speciesId: 200, chain: 'evm' })).toBe('Water');
    });
});
