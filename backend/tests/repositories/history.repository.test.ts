import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@config/prisma', () => ({
    prisma: { battleHistory: { upsert: vi.fn(), findMany: vi.fn() }, battleLedger: { findMany: vi.fn() } },
}));

import { getHeadToHead, getRecentForm, recordBattleFromReceipt } from '../../../src/repositories/history.repository';
import { prisma } from '@config/prisma';
import { servedDeploymentId } from '../../../src/features/battle/ledger/domain';

// The served deployment's ledger knows these battles; anything else is another deployment's.
const SERVED = ['btl_new_1', 'btl_new_2'];

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.battleLedger.findMany).mockResolvedValue(SERVED.map((battleId) => ({ battleId })) as never);
});

describe('recordBattleFromReceipt', () => {
    const receipt = {
        chain: 'evm' as const,
        battleId: 'b1',
        attacker: 'p1',
        defender: 'p2',
        attackerWon: true,
        foughtAt: 1000,
        seed: '0xseed',
        rounds: 5,
        winnerHpRemaining: 12,
        attackerXp: 20,
        defenderXp: 4,
    };

    function fakeTx() {
        return { battleHistory: { upsert: vi.fn().mockResolvedValue({}) } };
    }

    it('upserts keyed by chain+battleId, so an outbox replay cannot double-count', async () => {
        const tx = fakeTx();
        await recordBattleFromReceipt(tx as never, receipt);
        expect(tx.battleHistory.upsert).toHaveBeenCalledWith(
            expect.objectContaining({ where: { chain_battleId: { chain: 'evm', battleId: 'b1' } } }),
        );
    });

    it('resolves winner and loser to absolute pet ids', async () => {
        // Head-to-head tallies have to survive the same two pets meeting with the roles
        // swapped, so the row stores ids rather than "attacker won".
        const tx = fakeTx();
        await recordBattleFromReceipt(tx as never, receipt);
        const { create } = tx.battleHistory.upsert.mock.calls[0]![0];
        expect(create.winnerPetId).toBe('p1');
        expect(create.loserPetId).toBe('p2');
        expect(create.xpWin).toBe(20);
        expect(create.xpLoss).toBe(4);
    });

    it('flips winner, loser and the xp split when the defender won', async () => {
        const tx = fakeTx();
        await recordBattleFromReceipt(tx as never, { ...receipt, attackerWon: false });
        const { create } = tx.battleHistory.upsert.mock.calls[0]![0];
        expect(create.winnerPetId).toBe('p2');
        expect(create.loserPetId).toBe('p1');
        expect(create.xpWin).toBe(4);
        expect(create.xpLoss).toBe(20);
    });

    it('stores foughtAt as unix seconds', async () => {
        const tx = fakeTx();
        await recordBattleFromReceipt(tx as never, receipt);
        const { create } = tx.battleHistory.upsert.mock.calls[0]![0];
        expect(create.foughtAt).toBe(1000n);
    });

    it('writes on the caller transaction, never the global client', async () => {
        // The row has to commit with the receipt that produced it.
        const tx = fakeTx();
        await recordBattleFromReceipt(tx as never, receipt);
        expect(prisma.battleHistory.upsert).not.toHaveBeenCalled();
    });
});

describe('getHeadToHead', () => {
    it('tallies wins correctly', async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([
            { winnerPetId: 'p1' },
            { winnerPetId: 'p2' },
            { winnerPetId: 'p1' },
        ] as never);
        const result = await getHeadToHead('evm', 'p1', 'p2');
        expect(result.total).toBe(3);
        expect(result.winsByPet['p1']).toBe(2);
        expect(result.winsByPet['p2']).toBe(1);
    });

    it('returns zeros when no history exists', async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([]);
        const result = await getHeadToHead('evm', 'p1', 'p2');
        expect(result.total).toBe(0);
        expect(result.winsByPet['p1']).toBe(0);
    });

    it('excludes the given battleId', async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([]);
        await getHeadToHead('evm', 'p1', 'p2', 'exclude-me');
        expect(prisma.battleHistory.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ battleId: { in: SERVED, not: 'exclude-me' } }),
            }),
        );
    });
});

describe('getRecentForm', () => {
    it('counts wins and losses correctly', async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([
            { winnerPetId: 'p1' },
            { winnerPetId: 'p2' },
            { winnerPetId: 'p1' },
        ] as never);
        const result = await getRecentForm('evm', 'p1');
        expect(result.total).toBe(3);
        expect(result.wins).toBe(2);
        expect(result.losses).toBe(1);
    });

    it('returns zeros when no history exists', async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([]);
        const result = await getRecentForm('evm', 'p1');
        expect(result).toEqual({ total: 0, wins: 0, losses: 0 });
    });
});

/**
 * Two deployments on one chain number their pets independently: the 3.0 contracts started again
 * from 1, so the old pet 1 and the new pet 1 share an id. battle_history has no deployment column,
 * so rivalry context is restricted to the battles the served deployment's ledger records.
 */
describe('battles from another deployment', () => {
    it('are not counted in a head-to-head between pets that reuse the same ids', async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([]);
        await getHeadToHead('evm', '1', '2');

        expect(prisma.battleLedger.findMany).toHaveBeenCalledWith({
            where: {
                deploymentId: servedDeploymentId(),
                chainId: { startsWith: 'eip155:' },
                OR: [{ attackerPetId: { in: ['1', '2'] } }, { defenderPetId: { in: ['1', '2'] } }],
            },
            select: { battleId: true },
        });
        // Only the served deployment's battle ids reach the history query, so an old pet 1's
        // battle (btl_old_1, unknown to this deployment's ledger) can never be counted.
        const where = vi.mocked(prisma.battleHistory.findMany).mock.calls[0]![0]!.where as { battleId: { in: string[] } };
        expect(where.battleId.in).toEqual(SERVED);
        expect(where.battleId.in).not.toContain('btl_old_1');
    });

    it("are not part of a pet's recent form", async () => {
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([]);
        await getRecentForm('solana', '1');

        expect(vi.mocked(prisma.battleLedger.findMany).mock.calls[0]![0]).toMatchObject({
            where: { deploymentId: servedDeploymentId(), chainId: { startsWith: 'solana:' } },
        });
        const where = vi.mocked(prisma.battleHistory.findMany).mock.calls[0]![0]!.where as { battleId: { in: string[] } };
        expect(where.battleId.in).toEqual(SERVED);
    });

    it('leave a new pet with no record when its deployment has none', async () => {
        vi.mocked(prisma.battleLedger.findMany).mockResolvedValue([]);
        vi.mocked(prisma.battleHistory.findMany).mockResolvedValue([]);
        expect(await getRecentForm('evm', '1')).toEqual({ total: 0, wins: 0, losses: 0 });
        const where = vi.mocked(prisma.battleHistory.findMany).mock.calls[0]![0]!.where as { battleId: { in: string[] } };
        expect(where.battleId.in).toEqual([]);
    });
});
