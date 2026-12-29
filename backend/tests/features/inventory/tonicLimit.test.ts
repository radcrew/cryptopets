import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@config/env', () => ({ env: { inventory: {} } }));
vi.mock('@config/prisma', () => ({
    prisma: { petItemUseDaily: { createMany: vi.fn(), updateMany: vi.fn() } },
}));

import { getShopTonicDailyLimit, resetShopTonicLimit, TONIC_LIMIT_CACHE_MS } from '@features/inventory/tonicLimit';
import { reserveShopTonic, utcDay } from '@features/inventory/tonicUses';
import { prisma } from '@config/prisma';

afterEach(() => {
    resetShopTonicLimit();
    vi.restoreAllMocks();
});

describe('getShopTonicDailyLimit', () => {
    it('is null when no GameConfig address is configured', async () => {
        expect(await getShopTonicDailyLimit()).toBeNull();
    });

    it('caches a read limit, then reads it again once the cache is stale', async () => {
        const read = vi.fn(async () => 3);
        resetShopTonicLimit(read);

        expect(await getShopTonicDailyLimit(1_000)).toBe(3);
        expect(await getShopTonicDailyLimit(1_000 + TONIC_LIMIT_CACHE_MS - 1)).toBe(3);
        expect(read).toHaveBeenCalledTimes(1);
        expect(await getShopTonicDailyLimit(1_000 + TONIC_LIMIT_CACHE_MS)).toBe(3);
        expect(read).toHaveBeenCalledTimes(2);
    });

    it('is null when the chain read fails, rather than a guess', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        resetShopTonicLimit(async () => {
            throw new Error('rpc down');
        });
        expect(await getShopTonicDailyLimit()).toBeNull();
    });
});

describe('utcDay', () => {
    it('is UTC midnight of the day, whatever the local time zone', () => {
        expect(utcDay(Date.UTC(2026, 11, 25, 23, 59, 59)).toISOString()).toBe('2026-12-25T00:00:00.000Z');
        expect(utcDay(Date.UTC(2026, 11, 26, 0, 0, 0)).toISOString()).toBe('2026-12-26T00:00:00.000Z');
    });
});

describe('reserveShopTonic', () => {
    const key = { chainId: 'eip155:84532', deploymentId: 'v3', petId: '7', day: utcDay(0) };

    it('refuses outright when the limit is zero, without touching the table', async () => {
        expect(await reserveShopTonic(key, 0)).toBe(false);
        expect(prisma.petItemUseDaily.updateMany).not.toHaveBeenCalled();
    });

    it('makes sure the row exists, then increments only under the limit', async () => {
        vi.mocked(prisma.petItemUseDaily.createMany).mockResolvedValue({ count: 0 } as never);
        vi.mocked(prisma.petItemUseDaily.updateMany).mockResolvedValue({ count: 1 } as never);

        expect(await reserveShopTonic(key, 3)).toBe(true);
        expect(prisma.petItemUseDaily.createMany).toHaveBeenCalledWith({
            data: [{ ...key, shopTonics: 0 }],
            skipDuplicates: true,
        });
        expect(prisma.petItemUseDaily.updateMany).toHaveBeenCalledWith({
            where: { ...key, shopTonics: { lt: 3 } },
            data: { shopTonics: { increment: 1 } },
        });
    });
});
