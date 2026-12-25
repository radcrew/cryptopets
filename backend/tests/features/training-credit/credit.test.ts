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
const CREDIT = {
    ...SCOPE,
    txHash: '0xabc',
    logIndex: 2,
    petId: '7',
    xpGained: 50,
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
    it('adds nothing for a pet with no progress row, recording that the chain carries it', async () => {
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

    it('rolls back and retries later when the progress row moved under it', async () => {
        db.petBattleProgress.findUnique.mockResolvedValue({ level: 4, xp: 0 });
        db.petBattleProgress.updateMany.mockResolvedValue({ count: 0 });

        expect(await applyPendingCredits(SCOPE, () => NOW)).toEqual({ applied: 0, chain: 0, pending: 1 });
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
                data: [expect.objectContaining({ ...SCOPE, txHash: '0xt1050', petId: '7', xpGained: 50 })],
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
