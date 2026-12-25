import {
    addGenes,
    birthGenes,
    DEFAULT_TIER_CUTS,
    emptyGenes,
    GENE_MAX,
    genePointsEarned,
    geneTotal,
    STAT_GENES,
    tierFor,
    TIER_COUNT,
    type GeneSet,
} from '@cryptopets/protocol';

/**
 * A 3.0 pet's growth (Attributes 2.0): its birth genes, the gene points it has trained into
 * them, its Bond and its current tier.
 *
 * Pure, so the gene board and the pet sheet read one rule. The backend's `battleProgress`
 * read carries the trained points, unspent points, Bond and tier for a pet with a progress
 * row; a pet without one has trained nothing and spent nothing, so it has every point its
 * levels earned, no Bond, and the tier its birth genes give.
 */

/** The six stat genes and their limits, for screens that list them without the protocol package. */
export { emptyGenes, GENE_MAX, STAT_GENES, type GeneSet, type StatGene } from '@cryptopets/protocol';

/** The highest Bond, and the stat bonus it gives there, in tenths of a percent. */
export const BOND_MAX = 1000;
export const BOND_MAX_PERMILLE = 50;

/** What the backend's progress read returns for one pet's growth; null fields mean unknown. */
export interface GrowthRow {
    trainedGenes: GeneSet | null;
    unspentGenePoints: number | null;
    bond: number | null;
    tier: number | null;
}

export interface PetGrowth {
    /** Genes from the DNA, stat by stat. */
    birth: GeneSet;
    /** Points spent on each stat. */
    trained: GeneSet;
    /** Birth plus trained. */
    genes: GeneSet;
    total: number;
    /** Points earned by level and not spent. */
    unspent: number;
    /** Bond with the current owner, 0 to 1000. */
    bond: number;
    /** Bond's stat bonus, in percent with one decimal (up to 5). */
    bondPercent: number;
    /** Current tier, 1 (Common) to 7 (Fable). */
    tier: number;
    /** The tier the pet was born with. */
    birthTier: number;
    /** The gene total the next tier starts at, or null at Fable. */
    nextCut: number | null;
}

/** The stat bonus Bond gives, in percent with one decimal: 0.1 for every 20 Bond. */
export function bondBonusPercent(bond: number): number {
    return Math.floor((Math.min(Math.max(bond, 0), BOND_MAX) * BOND_MAX_PERMILLE) / BOND_MAX) / 10;
}

/** The gene total the tier after `tier` starts at, or null when there is none. */
export function nextTierCut(tier: number, cuts: readonly number[] = DEFAULT_TIER_CUTS): number | null {
    return tier >= TIER_COUNT ? null : (cuts[tier - 1] ?? null);
}

/** One pet's growth, from its DNA and level and the backend's row for it, if it has one. */
export function petGrowth(pet: { dna: bigint; level: number; rarity: number }, row?: GrowthRow | null): PetGrowth {
    const birth = birthGenes(pet.dna);
    const birthTier = tierFor(geneTotal(birth));
    const known = row?.trainedGenes != null;
    const trained = known ? { ...row!.trainedGenes! } : emptyGenes();
    const genes = addGenes(birth, trained);
    const total = geneTotal(genes);
    const tier = known && row!.tier != null ? row!.tier : tierFor(total);
    const bond = known ? (row!.bond ?? 0) : 0;
    const unspent = known && row!.unspentGenePoints != null ? row!.unspentGenePoints : genePointsEarned(pet.level);
    return {
        birth,
        trained,
        genes,
        total,
        unspent,
        bond,
        bondPercent: bondBonusPercent(bond),
        tier,
        // The chain records the birth tier at mint; the DNA's own reading is the fallback.
        birthTier: pet.rarity >= 1 && pet.rarity <= TIER_COUNT ? pet.rarity : birthTier,
        nextCut: nextTierCut(tier),
    };
}

export interface SpendPlan {
    /** Points the staged spend uses. */
    spent: number;
    /** Points left after it. */
    remaining: number;
    genes: GeneSet;
    total: number;
    tier: number;
    /** Why the staged spend cannot be sent, or null when it can. */
    problem: string | null;
}

/**
 * What spending `staged` would do, checked by the backend's own rules: no more than the
 * points the pet has, no gene above 99, at least one point. The backend checks again; this
 * only keeps the confirm key honest.
 */
export function planGeneSpend(growth: PetGrowth, staged: GeneSet): SpendPlan {
    const spent = geneTotal(staged);
    const genes = addGenes(growth.genes, staged);
    const total = geneTotal(genes);
    let problem: string | null = null;
    if (STAT_GENES.some((stat) => staged[stat] < 0 || !Number.isInteger(staged[stat]))) problem = 'Points must be whole and not negative.';
    else if (spent === 0) problem = 'Choose at least one point to spend.';
    else if (spent > growth.unspent) problem = `Only ${growth.unspent} point${growth.unspent === 1 ? '' : 's'} to spend.`;
    else if (STAT_GENES.some((stat) => genes[stat] > GENE_MAX)) problem = `A stat cannot go above ${GENE_MAX}.`;
    return { spent, remaining: growth.unspent - spent, genes, total, tier: tierFor(total), problem };
}

/** How many more points one stat can take: what is left to spend, and room under 99. */
export function roomFor(growth: PetGrowth, staged: GeneSet, stat: keyof GeneSet): number {
    const left = growth.unspent - geneTotal(staged);
    return Math.max(0, Math.min(left, GENE_MAX - growth.genes[stat] - staged[stat]));
}
