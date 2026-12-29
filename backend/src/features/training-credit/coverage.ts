/**
 * Which trainings the training credit carries, and what every other writer of a progress row
 * must do so that nothing carries one twice.
 *
 * On-chain training reaches the battle level by exactly one road. While the credit runs for a
 * chain, it is the credit: a new progress row starts from the chain's level and XP and records
 * them (`progressSeed`), every training past that mark is credited onto the row, and nothing
 * else raises the row to the chain's level. Before this, a first battle raised a row to a
 * level the training had reached on chain while the credit added the same training's XP, and a
 * row seeded after a training landed was credited with it again.
 *
 * Kept apart from index.ts, which reads the battle ledger, so the ledger can read this without
 * an import cycle.
 */

let creditedChainId: string | null = null;

/** Set by index.ts once crediting starts for a chain, and cleared when it stops. */
export function setCreditedChain(chainId: string | null): void {
    creditedChainId = chainId;
}

/** Whether the credit carries this chain's trainings (a CAIP-2 id, as progress rows key it). */
export function trainingCredited(chainId: string): boolean {
    return creditedChainId !== null && creditedChainId === chainId;
}

/** A pet's place on its chain's XP curve: its level, then its XP toward the next. */
export interface ChainMark {
    level: number;
    xp: number;
}

/**
 * Where a new progress row starts. Always the chain's level. While the credit runs for its
 * chain, also the chain's XP, so a training that added XP without a level is not lost, and the
 * mark it was seeded at, below which every training is already in the row.
 */
export function progressSeed(
    chainId: string,
    chain: ChainMark,
): { level: number; xp: number; seedChainLevel: number | null; seedChainXp: number | null } {
    if (!trainingCredited(chainId)) {
        return { level: chain.level, xp: 0, seedChainLevel: null, seedChainXp: null };
    }
    return { level: chain.level, xp: chain.xp, seedChainLevel: chain.level, seedChainXp: chain.xp };
}

/**
 * Whether a training that left the pet at `training` is already in state read at `mark`.
 * Training is the only thing that moves a 3.0 pet's chain level and XP, and it only adds, so a
 * pet passes each mark once and in order.
 */
export function reachedBy(mark: ChainMark, training: ChainMark): boolean {
    return training.level < mark.level || (training.level === mark.level && training.xp <= mark.xp);
}
