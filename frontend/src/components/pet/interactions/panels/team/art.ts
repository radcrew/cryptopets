import type { PetChain } from '@shared/core';
import type { ArtPet } from '@components/pet/pet-art';

export type { ArtPet };

/**
 * Art identity for a pet that is not in the player's own list: a rival's roster pet or a drawn
 * fighter, on the chain the caller knows it from. An EVM pet's art is addressed by its numeric id,
 * so the id and DNA the backend serves are enough for its painting. Its species id comes from
 * the roster (`usePetSpecies`), never from its skill: a 3.0 pet's animal is its species id, and
 * the skill alone names only its body. Without one the pet keeps its own painting (`PetArt`).
 */
export const teamPetArt = (chain: PetChain, petId: string, dna: string | bigint, name: string, speciesId?: number): ArtPet => ({
    id: petId,
    chain,
    dna: BigInt(dna),
    name,
    speciesId,
});
