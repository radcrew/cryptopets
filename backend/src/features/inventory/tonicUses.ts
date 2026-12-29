import { prisma } from '@config/prisma';

/**
 * The per-pet, per-UTC-day count of shop tonics (`pet_item_use_daily`).
 *
 * A use is reserved before the burn and given back only when the burn definitely failed.
 * Reserving after the burn would let two concurrent requests both burn and then both find
 * the counter one short of the limit; reserving first makes the counter the gate, and the
 * conditional increment is what holds under that race: Postgres re-checks the WHERE on the
 * row it locks, so only one of two requests for the last use of the day updates a row.
 */

export interface TonicDay {
    chainId: string;
    deploymentId: string;
    petId: string;
    /** UTC midnight of the day the use counts against. */
    day: Date;
}

/** UTC midnight of the day `nowMs` falls in. The limit resets at 00:00 UTC for everyone. */
export function utcDay(nowMs: number): Date {
    const date = new Date(nowMs);
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** Takes one of today's uses if any are left. True when one was taken. */
export async function reserveShopTonic(key: TonicDay, limit: number): Promise<boolean> {
    if (limit <= 0) {
        return false;
    }
    // Makes sure the row exists first, so the increment below always has a row to test.
    // `skipDuplicates` turns the loser of a concurrent first use into a no-op rather than
    // a unique-constraint error.
    await prisma.petItemUseDaily.createMany({ data: [{ ...key, shopTonics: 0 }], skipDuplicates: true });
    const { count } = await prisma.petItemUseDaily.updateMany({
        where: { ...key, shopTonics: { lt: limit } },
        data: { shopTonics: { increment: 1 } },
    });
    return count === 1;
}

/** Gives back a use reserved for a burn that definitely did not happen. */
export async function releaseShopTonic(key: TonicDay): Promise<void> {
    await prisma.petItemUseDaily.updateMany({
        where: { ...key, shopTonics: { gt: 0 } },
        data: { shopTonics: { decrement: 1 } },
    });
}
