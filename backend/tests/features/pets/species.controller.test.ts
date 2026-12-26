import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const roster = vi.hoisted(() => ({ getSpeciesByIds: vi.fn() }));
vi.mock('@repositories/roster.repository', () => ({ getSpeciesByIds: roster.getSpeciesByIds }));

import { getSpecies } from '@features/pets/species.controller';

const makeRes = () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    return res as unknown as Response & typeof res;
};
const ask = (chain: string, ids?: string) => ({ params: { chain }, query: ids === undefined ? {} : { ids } }) as unknown as Request;

beforeEach(() => {
    vi.clearAllMocks();
});

/**
 * The Ledger draws each pet's face from its species, and is read without signing in: through
 * `/graphql`, which takes only signed-in requests, every stone showed the pet's NFT picture.
 */
describe('GET /api/pets/:chain/species', () => {
    it('answers the species of the pets asked for, with no session, each id once', async () => {
        roster.getSpeciesByIds.mockResolvedValue(new Map([['1', 83], ['42', 0]]));
        const res = makeRes();
        await getSpecies(ask('evm', '42,1,9,1'), res);
        expect(roster.getSpeciesByIds).toHaveBeenCalledWith('evm', ['42', '1', '9']);
        // The first species is 0, and is sent as one; a pet the roster lacks is left out.
        expect(res.json).toHaveBeenCalledWith({ species: { '1': 83, '42': 0 } });
    });

    it('refuses an unknown chain, no ids, too many, or an id that is not a pet id', async () => {
        for (const request of [
            ask('bitcoin', '1'),
            ask('evm'),
            ask('evm', ''),
            ask('evm', Array.from({ length: 51 }, (_, n) => String(n)).join(',')),
            ask('evm', '1,2 OR 1=1'),
        ]) {
            const res = makeRes();
            await getSpecies(request, res);
            expect(res.status).toHaveBeenCalledWith(400);
        }
        expect(roster.getSpeciesByIds).not.toHaveBeenCalled();
    });
});
