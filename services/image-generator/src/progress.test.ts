import { describe, expect, it, vi } from 'vitest';

import { BackendProgressReader, readProgress } from './progress.js';

const answer = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const ROW = {
    id: '7',
    level: 12,
    winCount: 5,
    lossCount: 2,
    tier: 3,
    bond: 40,
    trainedGenes: { hp: 3, atk: 9, def: 0, int: 6, mdef: 0, spd: 12 },
};

describe('BackendProgressReader', () => {
    // The public route, with no session: `/graphql` refused every read made without one.
    it("asks the backend's public progress route for one pet, with no session, and returns its progress", async () => {
        const fetchImpl = vi.fn(async () => answer({ progress: ROW }));
        const reader = new BackendProgressReader('http://localhost:3001/', fetchImpl as unknown as typeof fetch);
        const { id: _id, ...progress } = ROW;
        expect(await reader.read('evm', '7')).toEqual(progress);
        const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('http://localhost:3001/api/progression/evm/7');
        expect(new Headers(init.headers).has('authorization')).toBe(false);
    });

    it('answers null for a pet the backend holds nothing for', async () => {
        const reader = new BackendProgressReader('http://b', (async () => answer({ progress: null })) as unknown as typeof fetch);
        expect(await reader.read('evm', '7')).toBeNull();
    });

    it('keeps a null tier when the backend has no growth for the pet', async () => {
        const row = { ...ROW, tier: null, bond: null, trainedGenes: null };
        const reader = new BackendProgressReader('http://b', (async () => answer({ progress: row })) as unknown as typeof fetch);
        expect((await reader.read('evm', '7'))?.tier).toBeNull();
    });

    it('throws for a failing or refusing backend', async () => {
        const down = new BackendProgressReader('http://b', (async () => answer({}, 502)) as unknown as typeof fetch);
        await expect(down.read('evm', '7')).rejects.toThrow(/502/);
        const refused = new BackendProgressReader('http://b', (async () => answer({ error: 'No token provided' }, 401)) as unknown as typeof fetch);
        await expect(refused.read('evm', '7')).rejects.toThrow(/401/);
    });
});

describe('readProgress', () => {
    it('turns a failure into no progress, so the picture falls back to the birth tier', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const reader = { read: vi.fn(async () => { throw new Error('down'); }) };
        expect(await readProgress(reader, 'evm', '7')).toBeNull();
        expect(await readProgress(undefined, 'evm', '7')).toBeNull();
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });
});
