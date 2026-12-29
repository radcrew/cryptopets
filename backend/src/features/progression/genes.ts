import {
    addGenes,
    birthGenes,
    GENE_MAX,
    type GeneSet,
    genePointsEarned,
    geneTotal,
    normalizeAccount,
    STAT_GENES,
    tierFor,
} from '@cryptopets/protocol';

/**
 * The rules for a pet's trained genes and Bond, as pure functions over stored rows, so they
 * are testable without a database (rule 4 of the 3.0 design).
 *
 * The arithmetic itself (gene layout, points per level, tier cuts) lives in
 * `@cryptopets/protocol`, because the engines and the verifier will need the same numbers
 * once battles carry trained genes. What is here is how this server applies it to its own
 * columns.
 */

/** The trained-point columns of a `pet_battle_progress` row. */
export interface TrainedColumns {
    trainedHp: number;
    trainedAtk: number;
    trainedDef: number;
    trainedInt: number;
    trainedMdef: number;
    trainedSpd: number;
}

/** Reads a row's trained columns as a gene set. */
export function trainedOf(row: TrainedColumns): GeneSet {
    return {
        hp: row.trainedHp,
        atk: row.trainedAtk,
        def: row.trainedDef,
        int: row.trainedInt,
        mdef: row.trainedMdef,
        spd: row.trainedSpd,
    };
}

/** Writes a gene set back as trained columns. */
export function trainedColumns(genes: GeneSet): TrainedColumns {
    return {
        trainedHp: genes.hp,
        trainedAtk: genes.atk,
        trainedDef: genes.def,
        trainedInt: genes.int,
        trainedMdef: genes.mdef,
        trainedSpd: genes.spd,
    };
}

/**
 * Bond as the current owner sees it: what was earned, if this owner earned it, and zero
 * otherwise. A sale therefore resets Bond the moment the indexer records the new owner,
 * without anything having to remember to clear it.
 */
export function effectiveBond(bond: number, bondOwner: string | null, currentOwner: string): number {
    if (!bondOwner) {
        return 0;
    }
    return normalizeAccount(bondOwner) === normalizeAccount(currentOwner) ? bond : 0;
}

/** What a pet's growth looks like to a reader. */
export interface GrowthView {
    trained: GeneSet;
    unspentGenePoints: number;
    bond: number;
    /** 1 Common to 7 Fable, from birth genes plus trained points, against the default cuts. */
    tier: number;
}

/** Combines a progress row and the pet's chain state into what a reader sees. */
export function growthOf(
    progress: TrainedColumns & { level: number; bond: number; bondOwner: string | null },
    pet: { dna: string; owner: string; level: number },
): GrowthView {
    const trained = trainedOf(progress);
    // The greater level, the same reading the progress overlay and the snapshot builder
    // take: on-chain training raises the roster level, battles raise the row.
    const level = Math.max(progress.level, pet.level);
    return {
        trained,
        unspentGenePoints: Math.max(genePointsEarned(level) - geneTotal(trained), 0),
        bond: effectiveBond(progress.bond, progress.bondOwner, pet.owner),
        tier: tierFor(geneTotal(addGenes(birthGenes(BigInt(pet.dna)), trained))),
    };
}

/** Why an allocation cannot be made, before any write. */
export type AllocationRefusal = 'nothing-to-spend' | 'not-enough-points' | 'gene-over-max';

/**
 * The trained genes after spending `points`, or why not.
 *
 * Add-only: points are only ever added, so there is no respec to police. Free otherwise:
 * any split across the six stats, as long as the total spent never passes what the level
 * has earned and no stat passes 99 counting its birth gene.
 */
export function planAllocation(args: {
    level: number;
    birth: GeneSet;
    trained: GeneSet;
    points: GeneSet;
}): GeneSet | AllocationRefusal {
    const spend = geneTotal(args.points);
    if (spend <= 0 || STAT_GENES.some((stat) => !Number.isInteger(args.points[stat]) || args.points[stat] < 0)) {
        return 'nothing-to-spend';
    }
    if (geneTotal(args.trained) + spend > genePointsEarned(args.level)) {
        return 'not-enough-points';
    }
    const next = addGenes(args.trained, args.points);
    if (STAT_GENES.some((stat) => args.birth[stat] + next[stat] > GENE_MAX)) {
        return 'gene-over-max';
    }
    return next;
}
