import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The transaction client is the same mock as the top-level one, so a callback passed to
 * `$transaction` runs against the stubs below and an array form resolves its promises.
 */
const db = vi.hoisted(() => {
    const mock = {
        chainEventCursor: { findUnique: vi.fn(), upsert: vi.fn() },
        petTrainingCredit: { createMany: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
        petBattleLock: { findUnique: vi.fn() },
        petBattleProgress: { findUnique: vi.fn(), updateMany: vi.fn() },
        petRoster: { findUnique: vi.fn() },
        $transaction: vi.fn(),
    };
    mock.$transaction.mockImplementation(async (arg: unknown) =>
        typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(mock) : Promise.all(arg as Promise<unknown>[]),
    );
    return mock;
});
vi.mock('@config/prisma', () => ({ prisma: db }));

import { applyPendingCredits, ingestTrainedLogs, type TrainedLogSource } from '@features/training-credit/credit';

const SCOPE = { chainId: 'eip155:84532', deploymentId: 'base-sepolia-v3' };
/** A credit read before trainings' resulting level and XP were recorded. */
const CREDIT = {
    ...SCOPE,
    txHash: '0xabc',
    logIndex: 2,
    petId: '7',
    xpGained: 50,
    newLevel: null as number | null,
    newXp: null as number | null,
    outcome: null,
    appliedAt: null,
    createdAt: new Date(0),
};
const NOW = new Date('2026-12-25T00:00:00Z');

beforeEach(() => {
    vi.clearAllMocks();
    db.petTrainingCredit.findMany.mockResolvedValue([CREDIT]);
    db.petTrainingCredit.updateMany.mockResolvedValue({ count: 1 });
    db.petBattleLock.findUnique.mockResolvedValue(null);
    db.petBattleProgress.updateMany.mockResolvedValue({ count: 1 });
});

describe('applyPendingCredits', () => {
    it('adds the XP to a pet that has a progress row, on the battle curve', async () => {
        // Level 4 crosses at 400 XP, so 350 plus 50 levels the pet up.
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 4, xp: 350 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 1, chain: 0, pending: 0 });
        expect(db.petTrainingCredit.updateMany).toHaveBeenCalledWith({
            where: { ...SCOPE, txHash: '0xabc', logIndex: 2, appliedAt: null },
            data: { appliedAt: NOW, outcome: 'applied' },
        });
        expect(db.petBattleProgress.updateMany).toHaveBeenCalledWith({
            where: { ...SCOPE, petId: '7', level: 4, xp: 350 },
            data: { level: 5, xp: 0 },
        });
    });

    // The on-chain level already includes the training, and a first battle seeds from it.
    it('adds nothing for a pet with no progress row, recording that the chain carries it (a credit with no marks)', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue(null);

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 1, pending: 0 });
        expect(db.petTrainingCredit.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: { appliedAt: NOW, outcome: 'chain' } }),
        );
        expect(db.petBattleProgress.updateMany).not.toHaveBeenCalled();
    });

    it('leaves a credit pending while its pet is in a battle', async () => {
        db.petBattleLock.findUnique.mockResolvedValue({ battleId: 'btl_1' });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 0, pending: 1 });
        expect(db.petTrainingCredit.updateMany).not.toHaveBeenCalled();
        expect(db.petBattleProgress.updateMany).not.toHaveBeenCalled();
    });

    it('counts nothing when another process decided the credit first', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 4, xp: 0 });
        db.petTrainingCredit.updateMany.mockResolvedValue({ count: 0 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 0, pending: 0 });
        expect(db.petBattleProgress.updateMany).not.toHaveBeenCalled();
    });

    // Pending credits stay undecided and first in line; a pass that read only the oldest page
    // would never reach a training behind a hundred of them.
    it('reads past a full page of pending credits to the ones behind it', async () => {
        const stuck = Array.from({ length: 100 }, (_, i) => ({ ...CREDIT, txHash: `0x${i.toString(16).padStart(3, '0')}`, petId: 'locked' }));
        const behind = { ...CREDIT, txHash: '0xfff', petId: '7', createdAt: new Date(1) };
        db.petTrainingCredit.findMany.mockResolvedValueOnce(stuck).mockResolvedValueOnce([behind]);
        db.petBattleLock.findUnique.mockImplementation(async ({ where }: { where: { chainId_petId: { petId: string } } }) =>
            where.chainId_petId.petId === 'locked' ? { battleId: 'btl_1' } : null,
        );
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 4, xp: 0 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 1, chain: 0, pending: 100 });
        // The second page starts after the last credit of the first.
        expect(db.petTrainingCredit.findMany).toHaveBeenCalledTimes(2);
        const second = db.petTrainingCredit.findMany.mock.calls[1]![0] as { where: { OR: unknown[] } };
        expect(second.where.OR).toEqual([
            { createdAt: { gt: CREDIT.createdAt } },
            { createdAt: CREDIT.createdAt, txHash: { gt: '0x063' } },
            { createdAt: CREDIT.createdAt, txHash: '0x063', logIndex: { gt: 2 } },
        ]);
    });

    it('rolls back and retries later when the progress row moved under it', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 4, xp: 0 });
        db.petBattleProgress.updateMany.mockResolvedValue({ count: 0 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 0, pending: 1 });
    });
});

/**
 * A training is counted once. A row seeded from the chain after the training already holds it,
 * and the credit adding its XP as well gave the pet a level the chain never reached; a row
 * seeded before it needs the XP. The marks are where the training left the pet on chain, and
 * where the chain stood when the row was seeded.
 */
describe('applyPendingCredits with marks', () => {
    // The training took the pet to level 5 with 20 XP toward 6.
    const MARKED = { ...CREDIT, newLevel: 5, newXp: 20 };
    const outcome = () => (db.petTrainingCredit.updateMany.mock.calls[0]![0] as { data: { outcome: string } }).data.outcome;

    beforeEach(() => {
        db.petTrainingCredit.findMany.mockResolvedValue([MARKED]);
    });

    it('adds nothing to a row seeded from the chain after the training', async () => {
        for (const seed of [{ seedChainLevel: 5, seedChainXp: 20 }, { seedChainLevel: 5, seedChainXp: 80 }, { seedChainLevel: 6, seedChainXp: 0 }]) {
            vi.clearAllMocks();
            db.petTrainingCredit.updateMany.mockResolvedValue({ count: 1 });
            db.petBattleProgress.findUnique.mockResolvedValue({ level: 9, xp: 300, ...seed });

            expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 1, pending: 0 });
            expect(outcome()).toBe('chain');
            expect(db.petBattleProgress.updateMany).not.toHaveBeenCalled();
        }
    });

    it('adds the XP to a row seeded before the training', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 5, xp: 0, seedChainLevel: 4, seedChainXp: 390 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 1, chain: 0, pending: 0 });
        expect(db.petBattleProgress.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { level: 5, xp: 50 } }));
    });

    it('adds the XP to a row seeded before the marks were recorded, as before', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 5, xp: 0, seedChainLevel: null, seedChainXp: null });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 1, chain: 0, pending: 0 });
    });

    // A first battle, item or gene spend will seed the pet's row from the roster.
    it('adds nothing for a pet with no row whose roster already shows the training', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue(null);
        db.petRoster.findUnique.mockResolvedValue({ level: 5, xp: 20 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 1, pending: 0 });
        expect(db.petRoster.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { chain_petId: { chain: 'evm', petId: '7' } } }));
        expect(db.petBattleProgress.updateMany).not.toHaveBeenCalled();
    });

    // Decided 'chain' now, a row seeded from the roster before the indexer caught up would have
    // lost the training; waiting, the row's own mark decides it.
    it('waits, deciding nothing, while the roster does not show the training yet', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue(null);
        for (const roster of [{ level: 5, xp: 0 }, { level: 4, xp: 390 }, null]) {
            db.petRoster.findUnique.mockResolvedValueOnce(roster);
            expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 0, pending: 1 });
        }
        expect(db.petTrainingCredit.updateMany).not.toHaveBeenCalled();
    });
});

describe('ingestTrainedLogs', () => {
    function source(head: bigint, logs: Record<string, number> = {}): TrainedLogSource & { ranges: [bigint, bigint][] } {
        const ranges: [bigint, bigint][] = [];
        return {
            ranges,
            latestBlock: async () => head,
            trainedLogs: async (fromBlock, toBlock) => {
                ranges.push([fromBlock, toBlock]);
                return Object.entries(logs)
                    .filter(([block]) => BigInt(block) >= fromBlock && BigInt(block) <= toBlock)
                    .map(([block, xp], i) => ({
                        txHash: `0xT${block}`,
                        logIndex: i,
                        blockNumber: BigInt(block),
                        petId: 7n,
                        xpGained: xp,
                        newLevel: 3,
                        newXp: xp,
                    }));
            },
        };
    }

    beforeEach(() => {
        db.petTrainingCredit.createMany.mockImplementation(async ({ data }: { data: unknown[] }) => ({ count: data.length }));
        db.chainEventCursor.upsert.mockResolvedValue({});
    });

    it('resumes after the saved cursor, stays behind the head, and reads in 200-block ranges', async () => {
        db.chainEventCursor.findUnique.mockResolvedValue({ name: 'c', block: 1_000n });
        const chain = source(1_403n, { 1_050: 50, 1_300: 50 });

        expect(await ingestTrainedLogs(chain, SCOPE, 'c', 0n)).toBe(2);
        // The head is 1403, three confirmations back is 1400.
        expect(chain.ranges).toEqual([
            [1_001n, 1_200n],
            [1_201n, 1_400n],
        ]);
        expect(db.chainEventCursor.upsert).toHaveBeenLastCalledWith({
            where: { name: 'c' },
            create: { name: 'c', block: 1_400n },
            update: { block: 1_400n },
        });
        expect(db.petTrainingCredit.createMany).toHaveBeenCalledWith(
            expect.objectContaining({
                skipDuplicates: true,
                data: [expect.objectContaining({ ...SCOPE, txHash: '0xt1050', petId: '7', xpGained: 50, newLevel: 3, newXp: 50 })],
            }),
        );
    });

    it('starts at the start block when no cursor exists yet', async () => {
        db.chainEventCursor.findUnique.mockResolvedValue(null);
        const chain = source(510n);

        await ingestTrainedLogs(chain, SCOPE, 'c', 500n);
        expect(chain.ranges).toEqual([[500n, 507n]]);
    });

    it('reads nothing when the cursor has caught up', async () => {
        db.chainEventCursor.findUnique.mockResolvedValue({ name: 'c', block: 507n });
        const chain = source(510n);

        expect(await ingestTrainedLogs(chain, SCOPE, 'c', 0n)).toBe(0);
        expect(chain.ranges).toEqual([]);
    });
});
