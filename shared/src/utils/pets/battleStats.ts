import {
    DEFAULT_ATTRIBUTES_CONFIG,
    emptyGenes,
    extract,
    resolveAttributes,
    type Attrs,
    type GeneSet,
} from '@cryptopets/protocol';
import type { PetChain } from '../../types/pet';

/**
 * A pet's battle stats as a fight starts from them, before gear and skill: what every stat
 * display shows.
 *
 * Two rules, by chain. A 3.0 EVM pet fights under ruleset layout 4 (Attributes 2.0): stats
 * from its birth genes plus trained points, its current tier and its Bond, with Potential
 * scaling the level part, and SPD as a sixth stat. A Solana pet keeps the older rule, the
 * DNA and the chain's rarity through `extract`, and has no SPD. Using `extract` for an EVM
 * pet read its 24-digit DNA under the 16-digit layout and showed numbers no fight uses.
 */

export interface StatPet {
    chain?: PetChain | null;
    dna: bigint | string;
    rarity: number;
    level: number;
    /** Trained points, when known; a pet with none reads as having trained nothing. */
    trained?: GeneSet | null;
    /** Bond with the current owner, when known. */
    bond?: number | null;
}

export interface BattleStats extends Attrs {
    /** SPD, which sets the turn order under layout 4; null for a Solana pet. */
    spd: bigint | null;
    /** The tier the stats were computed at. */
    tier: number;
}

/** True for a pet whose fights run under the Attributes 2.0 rules. */
export const usesAttributes = (pet: Pick<StatPet, 'chain'>): boolean => pet.chain === 'evm';

export function battleStats(pet: StatPet): BattleStats {
    const dna = typeof pet.dna === 'bigint' ? pet.dna : BigInt(pet.dna);
    if (usesAttributes(pet)) {
        const resolved = resolveAttributes(
            { dna, level: pet.level, trained: pet.trained ?? emptyGenes(), bond: pet.bond ?? 0 },
            DEFAULT_ATTRIBUTES_CONFIG,
        );
        return { ...resolved.attrs, spd: resolved.spd, tier: resolved.tier };
    }
    return { ...extract(dna, pet.rarity, pet.level), spd: null, tier: pet.rarity };
}
