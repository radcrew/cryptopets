import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ readProgress: vi.fn() }));
vi.mock('@features/progression/read', () => ({ readProgress: read.readProgress }));
vi.mock('@features/progression/allocate', () => ({ allocateGenePoints: vi.fn() }));

import { getProgress } from '@features/progression/progression.controller';

const makeRes = () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    return res as unknown as Response & typeof res;
};
const ask = (params: Record<string, string>) => ({ params }) as unknown as Request;

const ROW = {
    id: '7',
    level: 12,
    xp: 40,
    winCount: 3,
    lossCount: 1,
    readyAt: 0,
    trainedGenes: { hp: 9, atk: 6, def: 0, int: 0, mdef: 0, spd: 0 },
    unspentGenePoints: 18,
    bond: 4,
    tier: 3,
};

beforeEach(() => {
    vi.clearAllMocks();
});

/**
 * The image service composes a 3.0 pet's picture and metadata at its current tier, and asks for
 * it with no session: through `/graphql`, which takes only signed-in requests, every read was
 * refused and every picture kept its birth tier.
 */
describe('GET /api/progression/:chain/:petId', () => {
    it("answers one pet's progress with no session", async () => {
        read.readProgress.mockResolvedValue([ROW]);
        const res = makeRes();

        await getProgress(ask({ chain: 'evm', petId: '7' }), res);

        expect(read.readProgress).toHaveBeenCalledWith('evm', ['7']);
        expect(res.json).toHaveBeenCalledWith({ progress: ROW });
    });

    it('answers null for a pet with no progress yet, rather than an error', async () => {
        read.readProgress.mockResolvedValue([]);
        const res = makeRes();

        await getProgress(ask({ chain: 'solana', petId: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin' }), res);

        expect(res.status).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith({ progress: null });
    });

    it('refuses a chain it does not serve, or a pet id that is not one, without reading', async () => {
        for (const params of [{ chain: 'tron', petId: '7' }, { chain: 'evm', petId: '7; drop' }, { chain: 'evm', petId: 'x'.repeat(65) }]) {
            const res = makeRes();
            await getProgress(ask(params), res);
            expect(res.status).toHaveBeenCalledWith(400);
        }
        expect(read.readProgress).not.toHaveBeenCalled();
    });
});
