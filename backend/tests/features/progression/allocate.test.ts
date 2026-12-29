import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@repositories/battleProgress.overlay', () => ({
    servedChainIdForFamily: vi.fn(() => 'eip155:84532'),
}));

vi.mock('@features/battle/ledger', () => ({
    servedDeploymentId: vi.fn(() => 'base-sepolia-v3'),
}));

vi.mock('@config/prisma', () => ({
    prisma: {
        petRoster: { findUnique: vi.fn() },
        petBattleProgress: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    },
}));

vi.mock('@features/progression/metadataRefresh', () => ({
    refreshIfTierRose: vi.fn(),
}));

import { allocateGenePoints } from '@features/progression/allocate';
import { refreshIfTierRose } from '@features/progression/metadataRefresh';
import { prisma } from '@config/prisma';
import { setCreditedChain } from '@features/training-credit/coverage';

const OWNER = '0xaaa0000000000000000000000000000000000001';
const ZERO = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };
/** Every gene 10, so no stat is near 99. */
const DNA = Array.from({ length: 12 }, (_, i) => 10n * 100n ** BigInt(i)).reduce((a, b) => a + b, 0n).toString();

const progressRow = (overrides: Record<string, unknown> = {}) => ({
    level: 5,
    bond: 0,
    bondOwner: null,
    trainedHp: 0,
    trainedAtk: 0,
    trainedDef: 0,
    trainedInt: 0,
    trainedMdef: 0,
    trainedSpd: 0,
    ...overrides,
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.petRoster.findUnique).mockResolvedValue({
        owner: OWNER, level: 5, winCount: 0, lossCount: 0, dna: DNA,
    } as never);
    vi.mocked(prisma.petBattleProgress.findUnique).mockResolvedValue(progressRow() as never);
    vi.mocked(prisma.petBattleProgress.updateMany).mockResolvedValue({ count: 1 } as never);
});

describe('allocateGenePoints', () => {
    it('asks marketplaces to refresh when the spend raises the tier', async () => {
        // Six stat genes (pairs 1-5 and 8) totalling 297, one below Uncommon's cut of 298.
        const pairs = [0, 50, 50, 50, 50, 50, 0, 0, 47, 0, 0, 0];
        const dna = pairs.reduce((total, pair, i) => total + BigInt(pair) * 100n ** BigInt(i), 0n).toString();
        vi.mocked(prisma.petRoster.findUnique).mockResolvedValue({ owner: OWNER, level: 5, winCount: 0, lossCount: 0, dna } as never);

        const result = await allocateGenePoints('evm', OWNER, '7', { ...ZERO, spd: 1 });

        expect(result).toMatchObject({ tier: 2 });
        expect(refreshIfTierRose).toHaveBeenCalledWith('7', 1, 2);
    });

    it('passes the unchanged tier on a spend that does not cross a cut', async () => {
        await allocateGenePoints('evm', OWNER, '7', { ...ZERO, atk: 5 });
        expect(refreshIfTierRose).toHaveBeenCalledWith('7', 1, 1);
    });

    it('spends points with a compare-and-swap on what it read', async () => {
        const result = await allocateGenePoints('evm', OWNER, '7', { ...ZERO, atk: 5 });

        expect(result).toMatchObject({ trained: { ...ZERO, atk: 5 }, unspentGenePoints: 7 });
        expect(prisma.petBattleProgress.updateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ petId: '7', trainedAtk: 0, trainedSpd: 0 }),
            data: expect.objectContaining({ trainedAtk: 5 }),
        });
    });

    it('seeds a progress row from the roster when the pet has none', async () => {
        vi.mocked(prisma.petBattleProgress.findUnique).mockResolvedValueOnce(null as never);
        vi.mocked(prisma.petBattleProgress.create).mockResolvedValue(progressRow() as never);

        await allocateGenePoints('evm', OWNER, '7', { ...ZERO, hp: 3 });

        expect(prisma.petBattleProgress.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ petId: '7', level: 5, xp: 0, deploymentId: 'base-sepolia-v3' }),
        });
    });

    // As a first battle seeds it (training-credit/coverage.ts), so whichever comes first agrees.
    it("seeds from the chain's level and XP, with their mark, while the training credit runs", async () => {
        setCreditedChain('eip155:84532');
        try {
            vi.mocked(prisma.petRoster.findUnique).mockResolvedValue({ owner: OWNER, level: 5, xp: 120, winCount: 0, lossCount: 0, dna: DNA } as never);
            vi.mocked(prisma.petBattleProgress.findUnique).mockResolvedValueOnce(null as never);
            vi.mocked(prisma.petBattleProgress.create).mockResolvedValue(progressRow() as never);

            await allocateGenePoints('evm', OWNER, '7', { ...ZERO, hp: 3 });

            expect(prisma.petBattleProgress.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ level: 5, xp: 120, seedChainLevel: 5, seedChainXp: 120 }),
            });
        } finally {
            setCreditedChain(null);
        }
    });

    it('retries when another spend changed the row first, then gives up', async () => {
        vi.mocked(prisma.petBattleProgress.updateMany).mockResolvedValue({ count: 0 } as never);

        expect(await allocateGenePoints('evm', OWNER, '7', { ...ZERO, hp: 3 })).toBe('try-again');
        expect(prisma.petBattleProgress.updateMany).toHaveBeenCalledTimes(3);
    });

    it('refuses a spend past the earned points without writing', async () => {
        // Level 5 earns 12 points.
        expect(await allocateGenePoints('evm', OWNER, '7', { ...ZERO, hp: 13 })).toBe('not-enough-points');
        expect(prisma.petBattleProgress.updateMany).not.toHaveBeenCalled();
    });

    it('refuses someone else\'s pet, an unknown pet and a Solana pet', async () => {
        expect(await allocateGenePoints('evm', '0xbbb0000000000000000000000000000000000002', '7', { ...ZERO, hp: 1 })).toBe(
            'not-pet-owner',
        );
        vi.mocked(prisma.petRoster.findUnique).mockResolvedValueOnce(null as never);
        expect(await allocateGenePoints('evm', OWNER, '8', { ...ZERO, hp: 1 })).toBe('unknown-pet');
        expect(await allocateGenePoints('solana', OWNER, '7', { ...ZERO, hp: 1 })).toBe('unsupported-chain');
    });
});
