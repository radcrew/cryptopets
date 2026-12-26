import { hasKnownSpecies, PET_ANIMALS, petVisualTraits } from './visualTraits';
import { petElementIndex } from '../ethereum/petCard';

/** The six elements a pet's DNA picks from (`petElementIndex`: DNA pair 0 modulo 6), capitalised, in DNA order. */
export const PET_ELEMENT_NAMES = ['Fire', 'Water', 'Electric', 'Nature', 'Shadow', 'Cosmic'] as const;

/**
 * What a pet is, as its picture shows it: its element and its animal, "Nature Ox". Replaces the
 * old six classes ("Nature Beast", "Water Dragon"), which named one animal per element and so
 * called a moose a dragon once pets became 120 animals.
 */
export const petKindName = (pet: { dna: bigint; rarity?: number; speciesId?: number; chain?: 'evm' | 'solana' }): string => {
    const element = PET_ELEMENT_NAMES[petElementIndex(BigInt(pet.dna))];
    // A 3.0 EVM pet whose species id is not to hand: its element is known, its animal is not.
    if (!hasKnownSpecies(pet)) return element;
    try {
        const { body, animal } = petVisualTraits({ dna: BigInt(pet.dna), rarity: pet.rarity ?? 1, speciesId: pet.speciesId, chain: pet.chain });
        return `${element} ${PET_ANIMALS[body][animal]}`;
    } catch {
        return element;
    }
};
