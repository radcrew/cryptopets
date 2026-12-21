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
        expect(petKindName({ dna })).toBe(`${PET_ELEMENT_NAMES[Number(dna % 6n)]} ${PET_ANIMALS[body][animal]}`);
    });

    it('takes the body from the species id where a pet has one', () => {
        const dna = 7934056188134207n;
        const { animal } = petVisualTraits({ dna, rarity: 1 });
        expect(petKindName({ dna, speciesId: 0 })).toBe(`${PET_ELEMENT_NAMES[Number(dna % 6n)]} ${PET_ANIMALS[0][animal]}`);
    });
});
