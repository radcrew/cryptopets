import { applyXp, chainFamily, type ChainId } from '@cryptopets/protocol';

import type { PetTrainingCredit } from '@generated/prisma/client';

import { prisma } from '@config/prisma';

import { reachedBy } from './coverage';

/**
 * Crediting on-chain training to the backend battle level.
 *
 * `GameLogic.train` takes a flat fee, raises the pet's on-chain XP and emits `Trained`, and
 * its doc comment says the backend adds that XP to the battle level, because the contract
 * cannot see the level the backend keeps. This module is that addition, in two halves:
 * `ingestTrainedLogs` copies each event into `pet_training_credit` exactly once, and
 * `applyPendingCredits` decides what each one does to the pet.
 *
 * The two are split so that a pet in a battle only delays its own credit. Ingest never
 * waits on anything, so the cursor keeps moving, and the applier simply comes back to a
 * credit whose pet was busy.
 */

/** One decoded `Trained` log. */
export interface TrainedLog {
    txHash: string;
    logIndex: number;
    blockNumber: bigint;
    petId: bigint;
    xpGained: number;
    /** The pet's chain level and XP after the training. */
    newLevel: number;
    newXp: number;
}

/** What the ingest half needs from the chain, injectable so it is testable without one. */
export interface TrainedLogSource {
    latestBlock(): Promise<bigint>;
    trainedLogs(fromBlock: bigint, toBlock: bigint): Promise<TrainedLog[]>;
}

export interface CreditScope {
    /** CAIP-2 id of the battle chain, e.g. eip155:84532, as `pet_battle_progress` keys it. */
    chainId: string;
    deploymentId: string;
}

/** eth_getLogs range cap, matching the settle keeper: Base Sepolia's public endpoint rejects
 *  a range over 200 blocks, and a query spans this many blocks plus one. */
export const MAX_LOG_RANGE_BLOCKS = 199n;

/** Blocks left unread behind the head, so a short reorg is over before a log is copied. */
export const CONFIRMATION_BLOCKS = 3n;

/** Ranges read per pass at most, so a reader far behind catches up over several passes. */
const MAX_RANGES_PER_PASS = 25;

/**
 * Copies `Trained` logs into credits from the saved cursor up to a few blocks behind the
 * head. Each range's credits and the cursor move commit together, so a crash between
 * ranges resumes at the first range not written, and the primary key on the log's position
 * makes a re-read of an already written range insert nothing. Returns credits inserted.
 */
export async function ingestTrainedLogs(
    source: TrainedLogSource,
    scope: CreditScope,
    cursorName: string,
    startBlock: bigint,
): Promise<number> {
    const cursor = await prisma.chainEventCursor.findUnique({ where: { name: cursorName } });
    let fromBlock = cursor ? cursor.block + 1n : startBlock;
    const head = (await source.latestBlock()) - CONFIRMATION_BLOCKS;

    let inserted = 0;
    for (let range = 0; range < MAX_RANGES_PER_PASS && fromBlock <= head; range++) {
        const toBlock = head - fromBlock > MAX_LOG_RANGE_BLOCKS ? fromBlock + MAX_LOG_RANGE_BLOCKS : head;
        const logs = await source.trainedLogs(fromBlock, toBlock);
        const [written] = await prisma.$transaction([
            prisma.petTrainingCredit.createMany({
                data: logs.map((log) => ({
                    chainId: scope.chainId,
                    deploymentId: scope.deploymentId,
                    txHash: log.txHash.toLowerCase(),
                    logIndex: log.logIndex,
                    petId: log.petId.toString(),
                    xpGained: log.xpGained,
                    newLevel: log.newLevel,
                    newXp: log.newXp,
                })),
                skipDuplicates: true,
            }),
            prisma.chainEventCursor.upsert({
                where: { name: cursorName },
                create: { name: cursorName, block: toBlock },
                update: { block: toBlock },
            }),
        ]);
        inserted += written.count;
        fromBlock = toBlock + 1n;
    }
    return inserted;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** What one credit does, given its pet's progress row (see applyPendingCredits). */
async function decide(
    tx: Tx,
    credit: { chainId: string; petId: string; newLevel: number | null; newXp: number | null },
    row: { seedChainLevel: number | null; seedChainXp: number | null } | null,
): Promise<'applied' | 'chain' | 'pending'> {
    if (credit.newLevel === null || credit.newXp === null) {
        return row ? 'applied' : 'chain';
    }
    const training = { level: credit.newLevel, xp: credit.newXp };
    if (row) {
        if (row.seedChainLevel === null || row.seedChainXp === null) {
            return 'applied';
        }
        return reachedBy({ level: row.seedChainLevel, xp: row.seedChainXp }, training) ? 'chain' : 'applied';
    }
    const roster = await tx.petRoster.findUnique({
        where: { chain_petId: { chain: chainFamily(credit.chainId as ChainId), petId: credit.petId } },
        select: { level: true, xp: true },
    });
    return roster && reachedBy(roster, training) ? 'chain' : 'pending';
}

/** Counts from one applier pass. */
export interface ApplyTally {
    applied: number;
    chain: number;
    pending: number;
}

/** Thrown inside a transaction to roll it back when the progress row moved under it. */
class ProgressMoved extends Error {}

/** Credits looked at per pass at most. */
/** Credits read at a time; a pass reads page after page until it has seen every undecided one. */
const CREDITS_PER_PAGE = 100;

/**
 * Decides every undecided credit it can, by where the training left the pet on chain
 * (coverage.ts says why this is the only road training takes to the battle level):
 *
 * - The pet has a progress row seeded past the training: nothing is added (outcome 'chain').
 *   The row started from the chain's level and XP after it.
 * - The pet has a row seeded before the training: its XP goes onto the row with `applyXp`, the
 *   same curve a battle and an XP tonic use (outcome 'applied').
 * - The pet has no row, and the roster already shows the training: nothing is added (outcome
 *   'chain'). The pet's first battle, item or gene spend seeds its row from the roster.
 * - The pet has no row, and the roster does not show the training yet: left for a later pass,
 *   once the indexer has caught up, so a row seeded in the meantime cannot miss it.
 * - The pet is in a battle: left for a later pass. The battle writes the pet's level and
 *   XP when it signs, from what was frozen at acceptance, so XP added now would be lost.
 *
 * A row or a credit from before the marks were recorded has none, and takes the credit as
 * before: a row adds it, no row leaves it to the chain.
 *
 * One honest gap remains. A battle accepted between this pass's lock check and its commit
 * freezes the XP from before the credit, so the battle's own write replaces it. It needs a
 * training and a battle within seconds of each other; the item tonics have it too.
 *
 * A pass reads every undecided credit, a page at a time, each page starting after the last
 * credit of the one before. A credit left pending stays undecided and keeps its place at the
 * front, so reading only the oldest page would let a hundred credits whose pets the indexer
 * never records stall every training after them. Paging by key rather than by Prisma's
 * cursor, whose `skip: 1` would drop a live credit once the cursor's own had been decided.
 *
 * Each credit is claimed with a conditional update inside its own transaction, so two
 * processes sharing a database never apply one twice, and the progress write is a
 * compare-and-swap on level and XP, so it never overwrites a write it did not see.
 */
export async function applyPendingCredits(scope: CreditScope, now: () => Date = () => new Date()): Promise<ApplyTally> {
    const tally: ApplyTally = { applied: 0, chain: 0, pending: 0 };
    let after: { createdAt: Date; txHash: string; logIndex: number } | null = null;
    for (;;) {
        const credits: PetTrainingCredit[] = await prisma.petTrainingCredit.findMany({
            where: {
                chainId: scope.chainId,
                deploymentId: scope.deploymentId,
                appliedAt: null,
                ...(after && {
                    OR: [
                        { createdAt: { gt: after.createdAt } },
                        { createdAt: after.createdAt, txHash: { gt: after.txHash } },
                        { createdAt: after.createdAt, txHash: after.txHash, logIndex: { gt: after.logIndex } },
                    ],
                }),
            },
            orderBy: [{ createdAt: 'asc' }, { txHash: 'asc' }, { logIndex: 'asc' }],
            take: CREDITS_PER_PAGE,
        });
        await decideCredits(credits, tally, now);
        if (credits.length < CREDITS_PER_PAGE) {
            return tally;
        }
        const last = credits[credits.length - 1]!;
        after = { createdAt: last.createdAt, txHash: last.txHash, logIndex: last.logIndex };
    }
}

/** Decides each credit of one page, counting the outcomes into `tally`. */
async function decideCredits(
    credits: readonly PetTrainingCredit[],
    tally: ApplyTally,
    now: () => Date,
): Promise<void> {
    for (const credit of credits) {
        const creditKey = {
            chainId: credit.chainId,
            deploymentId: credit.deploymentId,
            txHash: credit.txHash,
            logIndex: credit.logIndex,
        };
        const progressKey = { chainId: credit.chainId, deploymentId: credit.deploymentId, petId: credit.petId };

        try {
            const outcome = await prisma.$transaction(async (tx) => {
                const lock = await tx.petBattleLock.findUnique({
                    where: { chainId_petId: { chainId: credit.chainId, petId: credit.petId } },
                    select: { battleId: true },
                });
                if (lock) {
                    return 'pending' as const;
                }

                const row = await tx.petBattleProgress.findUnique({
                    where: { chainId_deploymentId_petId: progressKey },
                    select: { level: true, xp: true, seedChainLevel: true, seedChainXp: true },
                });
                const decided = await decide(tx, credit, row);
                if (decided === 'pending') {
                    return 'pending' as const;
                }

                const { count } = await tx.petTrainingCredit.updateMany({
                    where: { ...creditKey, appliedAt: null },
                    data: { appliedAt: now(), outcome: decided },
                });
                if (count === 0) {
                    // Another process decided it first.
                    return null;
                }

                if (decided === 'applied' && row) {
                    const next = applyXp({ level: row.level, xp: row.xp }, credit.xpGained);
                    const moved = await tx.petBattleProgress.updateMany({
                        where: { ...progressKey, level: row.level, xp: row.xp },
                        data: { level: next.level, xp: next.xp },
                    });
                    if (moved.count === 0) {
                        throw new ProgressMoved();
                    }
                }
                return decided;
            });
            if (outcome) {
                tally[outcome] += 1;
            }
        } catch (error) {
            if (error instanceof ProgressMoved) {
                // Rolled back, claim included: the next pass reads the row afresh.
                tally.pending += 1;
                continue;
            }
            throw error;
        }
    }
}
