/**
 * Pets made to order for an airdrop (scripts/airdrop.ts): DNA whose gene total earns the tier
 * asked for, and the list of one pet of every species.
 *
 * A pet's tier is worked out from its DNA (DnaLib.geneTotal and tierFor, against GameConfig's
 * cut points), and PetCore.createPet takes the tier as told. So an airdropped pet's DNA must earn
 * its tier, or it would show a tier its genes contradict, and every reader that works the tier
 * out from the DNA would disagree with the chain.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Tiers run from 1 (Common) to 7 (Fable), as DnaLib.TIER_COUNT. */
export const TIER_COUNT = 7;
/** Six stat genes of 99 each, as DnaLib.GENE_TOTAL_MAX. */
const GENE_TOTAL_MAX = 594;
/** The stat genes' digit pairs: HP, ATK, DEF, INT and MDEF, then Speed (DnaLib's layout). */
const STAT_PAIRS = [1, 2, 3, 4, 5, 8] as const;

export interface PlannedPet {
    name: string;
    speciesId: number;
    tier: number;
}

/** The tier a gene total falls in, as DnaLib.tierFor works it out. */
export function tierFor(total: number, cuts: readonly number[]): number {
    let tier = 1;
    for (let i = 0; i < 6; i++) {
        if (total < cuts[i]!) break;
        tier = i + 2;
    }
    return tier;
}

/** The sum of the six stat genes, as DnaLib.geneTotal works it out. */
export function geneTotal(dna: bigint): number {
    return STAT_PAIRS.reduce((sum, pair) => sum + Number((dna / 10n ** BigInt(pair * 2)) % 100n), 0);
}

/**
 * DNA whose gene total falls in `tier` under `cuts`: a total drawn from the tier's range, spread
 * over the six stat genes in uneven shares so the pets are not all alike, and every other pair
 * drawn at random. The element pair runs from 0 to 95, as a starter's does, so each of the six
 * elements is as likely as the rest.
 */
export function dnaForTier(tier: number, cuts: readonly number[], random: () => number = Math.random): bigint {
    if (!Number.isInteger(tier) || tier < 1 || tier > TIER_COUNT) throw new Error(`No tier ${tier}`);
    const low = tier === 1 ? 0 : cuts[tier - 2]!;
    const high = tier === TIER_COUNT ? GENE_TOTAL_MAX : cuts[tier - 1]! - 1;
    if (high < low) throw new Error(`Tier ${tier} has no gene totals under cuts ${cuts.join(', ')}`);
    const total = low + Math.floor(random() * (high - low + 1));

    // Point by point, each to a gene chosen by its weight, skipping a gene already at 99.
    const weights = STAT_PAIRS.map(() => 0.2 + random());
    const genes = STAT_PAIRS.map(() => 0);
    for (let left = total; left > 0; ) {
        const open = genes.map((gene, i) => (gene < 99 ? weights[i]! : 0));
        let pick = random() * open.reduce((a, b) => a + b, 0);
        const i = open.findIndex((weight) => (pick -= weight) < 0);
        genes[i === -1 ? open.findIndex((weight) => weight > 0) : i]! += 1;
        left -= 1;
    }

    const pairs = Array.from({ length: 12 }, () => Math.floor(random() * 100));
    pairs[0] = Math.floor(random() * 96);
    STAT_PAIRS.forEach((pair, i) => (pairs[pair] = genes[i]!));
    return pairs.reduce((dna, pair, i) => dna + BigInt(pair) * 10n ** BigInt(i * 2), 0n);
}

/** The animals by body type, as the clients and the image service name them. */
function animals(): string[][] {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../test-vectors/pet-visual-traits-v3.json');
    return (JSON.parse(readFileSync(file, 'utf8')) as { animals: string[][] }).animals;
}

/**
 * One pet of every species, named for its animal (a 3.0 species id is body `speciesId % 8`,
 * animal `speciesId >> 3`), its tier running 1 to 7 and round again, so every tier comes up
 * about as often as the rest.
 */
export function everySpecies(): PlannedPet[] {
    const table = animals();
    const count = table.length * table[0]!.length;
    return Array.from({ length: count }, (_, speciesId) => ({
        name: table[speciesId % table.length]![speciesId >> 3]!,
        speciesId,
        tier: (speciesId % TIER_COUNT) + 1,
    }));
}

/** A predefined list from a JSON file: `{ "pets": [{ "name", "speciesId", "tier" }] }`. */
export function readPetList(file: string): PlannedPet[] {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { pets?: PlannedPet[] };
    if (!Array.isArray(parsed.pets) || parsed.pets.length === 0) throw new Error(`${file} has no "pets" list`);
    for (const pet of parsed.pets) {
        if (typeof pet.name !== 'string' || !pet.name.trim() || pet.name.length > 32) throw new Error(`${file}: a pet needs a name of 1 to 32 characters`);
        if (!Number.isInteger(pet.speciesId) || pet.speciesId < 0 || pet.speciesId > 119) throw new Error(`${file}: ${pet.name}'s speciesId must be 0 to 119`);
        if (!Number.isInteger(pet.tier) || pet.tier < 1 || pet.tier > TIER_COUNT) throw new Error(`${file}: ${pet.name}'s tier must be 1 to ${TIER_COUNT}`);
    }
    return parsed.pets;
}
