import { digitPair } from '../combat/dna';

/**
 * Stat genes, trained points and tier (rule 4 of the 3.0 design).
 *
 * A pet is born with six stat genes in its DNA, each 0 to 99. Every level after the first
 * earns gene points its owner spends on any of those six stats, and the pet's current tier
 * comes from its birth genes plus what it has trained, against the same cut points the
 * contracts use for the birth tier. This module is the pure arithmetic for that, shared by
 * the backend that stores the points and, once battles carry them, the engines and the
 * verifier that replay them.
 *
 * The combat engine's `extract` still reads the older five-stat layout and is deliberately
 * not touched here: changing what a battle computes is a new ruleset version with its own
 * vectors, not a side effect of storing progression.
 */

/**
 * Where each stat gene sits in the 24-digit DNA, by pair index (LSB-first), matching
 * DnaLib.sol: HP, ATK, DEF, INT and MDEF in pairs 1 to 5, Speed in pair 8. Pairs 6 and 7
 * are looks, and 9 to 11 are range, potential and temperament, none of which count.
 */
export const STAT_GENE_PAIRS = {
    hp: 1,
    atk: 2,
    def: 3,
    int: 4,
    mdef: 5,
    spd: 8,
} as const;

export type StatGene = keyof typeof STAT_GENE_PAIRS;

/** The six stats in their canonical order. */
export const STAT_GENES: readonly StatGene[] = ['hp', 'atk', 'def', 'int', 'mdef', 'spd'];

/** One number per stat gene: birth genes, trained points, or their sum. */
export type GeneSet = Record<StatGene, number>;

/** The highest any one gene may reach, birth and training together. */
export const GENE_MAX = 99;

/** The highest possible gene total: six genes of 99 each. */
export const GENE_TOTAL_MAX = GENE_MAX * STAT_GENES.length;

/** Gene points a pet earns for each level after the first. */
export const GENE_POINTS_PER_LEVEL = 3;

/**
 * Where tiers 2 to 7 start, as gene totals: GameConfig's source defaults. `cuts[i]` is the
 * lowest total of tier i + 2, so a total under 298 is Common and one of 492 or more is Fable.
 * The owner can retune the cuts on chain; a caller that needs the live values reads
 * `GameConfig.tierCuts()` and passes them to `tierFor`.
 */
export const DEFAULT_TIER_CUTS: readonly number[] = [298, 347, 390, 430, 459, 492];

/** Tiers run from 1 (Common) to 7 (Fable). */
export const TIER_COUNT = 7;

/** A zero for every stat: the trained points of a pet that has spent none. */
export function emptyGenes(): GeneSet {
    return { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };
}

/** The six stat genes a pet was born with, read from its DNA. */
export function birthGenes(dna: bigint): GeneSet {
    const genes = emptyGenes();
    for (const stat of STAT_GENES) {
        genes[stat] = Number(digitPair(dna, STAT_GENE_PAIRS[stat]));
    }
    return genes;
}

/** Gene points earned by reaching `level`: none at level 1, three for each level after. */
export function genePointsEarned(level: number): number {
    return GENE_POINTS_PER_LEVEL * Math.max(Math.trunc(level) - 1, 0);
}

/** The sum of a gene set's six values. */
export function geneTotal(genes: GeneSet): number {
    return STAT_GENES.reduce((sum, stat) => sum + genes[stat], 0);
}

/** Birth genes plus trained points, stat by stat. */
export function addGenes(a: GeneSet, b: GeneSet): GeneSet {
    const sum = emptyGenes();
    for (const stat of STAT_GENES) {
        sum[stat] = a[stat] + b[stat];
    }
    return sum;
}

/**
 * The tier a gene total falls in, mirroring DnaLib.tierFor: Common (1) below `cuts[0]`,
 * otherwise one tier higher for every cut the total reaches. Cuts must be ascending, which
 * GameConfig enforces on chain and this function assumes.
 */
export function tierFor(total: number, cuts: readonly number[] = DEFAULT_TIER_CUTS): number {
    if (cuts.length !== TIER_COUNT - 1) {
        throw new Error(`tierFor: expected ${TIER_COUNT - 1} cuts, got ${cuts.length}`);
    }
    let tier = 1;
    for (const [i, cut] of cuts.entries()) {
        if (total < cut) break;
        tier = i + 2;
    }
    return tier;
}
