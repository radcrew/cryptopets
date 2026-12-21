import { PET_ANIMALS, petVisualTraits } from './visualTraits';

/** The six elements a pet's DNA picks from (`getPetElement`, `dna % 6`), capitalised, in DNA order. */
export const PET_ELEMENT_NAMES = ['Fire', 'Water', 'Electric', 'Nature', 'Shadow', 'Cosmic'] as const;

/**
 * What a pet is, as its picture shows it: its element and its animal, "Nature Ox". Replaces the
 * old six classes ("Nature Beast", "Water Dragon"), which named one animal per element and so
 * called a moose a dragon once pets became 120 animals.
 */
export const petKindName = (pet: { dna: bigint; rarity?: number; speciesId?: number }): string => {
    const element = PET_ELEMENT_NAMES[Number(BigInt(pet.dna) % 6n)];
    try {
        const { body, animal } = petVisualTraits({ dna: BigInt(pet.dna), rarity: pet.rarity ?? 1, speciesId: pet.speciesId });
        return `${element} ${PET_ANIMALS[body][animal]}`;
    } catch {
        return element;
    }
};
