import type { PetChain } from '../../types/pet';

/**
 * A served pet's species id (another trainer's pet, read from the backend's roster), read the way
 * its own chain's mapper reads it, so the pet shows the skill and the animal its owner sees.
 *
 * On EVM every value is a species, 0 included (`mapEvmPet`). On Solana a 0 means none was set
 * (`mapSolanaPet`), and the roster stores 0 there by default, so it is left out and the pet's
 * animal comes from its DNA.
 */
export const servedSpeciesId = (chain: PetChain, speciesId: number): number | undefined =>
    chain === 'evm' ? speciesId : speciesId || undefined;
