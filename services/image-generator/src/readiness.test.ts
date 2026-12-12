import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { UnknownPetError, type OnChainPet, type PetReader } from './chain.js';
import { createGenerationGate } from './generationGate.js';
import { checkReadiness } from './readiness.js';
import { MemoryImageStore, type ImageStore } from './store.js';
import { WorkersAiError } from './workersAi.js';

let logged: MockInstance<typeof console.error>;
beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    logged.mockRestore();
});

const PET: OnChainPet = {
    tokenId: '1',
    name: 'Sparky',
    dna: 79_34_05_61_88_13_42_07n,
    rarity: 3,
    speciesId: 6,
    level: 1,
    generation: 0,
    winCount: 0,
    lossCount: 0,
};

const okReader = (): PetReader => ({ read: vi.fn(async () => PET) });

const throwingReader = (error: Error): PetReader => ({
    read: vi.fn(async () => { throw error; }),
});

const brokenStore = (error: Error): ImageStore => ({
    get: vi.fn(async () => { throw error; }),
    put: vi.fn(async () => {}),
});

const statusOf = (report: Awaited<ReturnType<typeof checkReadiness>>, name: string) =>
    report.checks.find((c) => c.name === name);

describe('checkReadiness', () => {
    it('is ready when both the store and the chain answer', async () => {
        const report = await checkReadiness({ store: new MemoryImageStore(), reader: okReader() });

        expect(report.ready).toBe(true);
        expect(report.checks.map((c) => c.name)).toEqual(['store', 'chain:evm']);
        expect(report.checks.every((c) => c.ok)).toBe(true);
    });

    // The probe asks for a pet that may not exist; an answer of "no such pet"
    // still proves the RPC is reachable and the contract decodes.
    it('treats an unknown pet as a reachable chain', async () => {
        const report = await checkReadiness({
            store: new MemoryImageStore(),
            reader: throwingReader(new UnknownPetError('1')),
        });

        expect(report.ready).toBe(true);
        expect(statusOf(report, 'chain:evm')?.ok).toBe(true);
    });

    it('is not ready when the RPC is unreachable', async () => {
        const report = await checkReadiness({
            store: new MemoryImageStore(),
            reader: throwingReader(new Error('fetch failed: ECONNREFUSED')),
        });

        expect(report.ready).toBe(false);
        expect(statusOf(report, 'chain:evm')).toMatchObject({ ok: false, error: 'the chain RPC did not answer' });
        // The detail goes to the log, not the public report.
        expect(logged.mock.calls.flat().join(' ')).toContain('ECONNREFUSED');
        // The store was fine; a readiness report has to say which half broke.
        expect(statusOf(report, 'store')?.ok).toBe(true);
    });

    // viem's message names the whole RPC URL, which for a hosted provider holds its API key.
    it('never puts an upstream message in the public report', async () => {
        const report = await checkReadiness({
            store: brokenStore(new Error('AccessDenied for bucket secret-bucket')),
            reader: throwingReader(new Error('HTTP request failed. URL: https://rpc.example/v2/SECRET-KEY')),
        });

        const body = JSON.stringify(report);
        expect(body).not.toContain('SECRET-KEY');
        expect(body).not.toContain('secret-bucket');
    });

    // The failure this exists to catch: wrong R2 credentials boot fine and only
    // fail once a real image is requested.
    it('is not ready when the store rejects access', async () => {
        const report = await checkReadiness({
            store: brokenStore(new Error('AccessDenied')),
            reader: okReader(),
        });

        expect(report.ready).toBe(false);
        expect(statusOf(report, 'store')?.error).toBe('the store could not be read');
        expect(logged.mock.calls.flat().join(' ')).toContain('AccessDenied');
        expect(statusOf(report, 'chain:evm')?.ok).toBe(true);
    });

    // A retired model or a rejected token boots fine and fails on the first painting.
    it('is not ready once Workers AI has said the configuration is wrong', async () => {
        const gate = createGenerationGate();
        gate.record(new WorkersAiError('Workers AI returned 410 for the model', { kind: 'misconfigured', status: 410 }));

        const report = await checkReadiness({ store: new MemoryImageStore(), reader: okReader(), gate });

        expect(report.ready).toBe(false);
        expect(statusOf(report, 'generation')).toMatchObject({ ok: false, error: 'the configured model has been retired (410)' });
    });

    it('stays ready while the quota is spent, and says until when', async () => {
        const gate = createGenerationGate(() => Date.UTC(2026, 6, 29, 12));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));
        warn.mockRestore();

        const report = await checkReadiness({ store: new MemoryImageStore(), reader: okReader(), gate });

        expect(report.ready).toBe(true);
        expect(statusOf(report, 'generation')?.note).toContain('2026-07-30T00:00:00.000Z');
    });

    it('reports both failures rather than stopping at the first', async () => {
        const report = await checkReadiness({
            store: brokenStore(new Error('AccessDenied')),
            reader: throwingReader(new Error('ECONNREFUSED')),
        });

        expect(report.ready).toBe(false);
        expect(report.checks.every((c) => !c.ok)).toBe(true);
    });

    it('probes with a key nothing writes, so it cannot be satisfied by real data', async () => {
        const store = new MemoryImageStore();
        const spy = vi.spyOn(store, 'get');
        await checkReadiness({ store, reader: okReader() });

        expect(spy).toHaveBeenCalledWith('health/probe');
    });

    it('defaults to evm, which every deployment configures', async () => {
        const reader = okReader();
        const report = await checkReadiness({ store: new MemoryImageStore(), reader });

        expect(vi.mocked(reader.read)).toHaveBeenCalledWith('evm', '1');
        expect(report.checks.map((c) => c.name)).toEqual(['store', 'chain:evm']);
    });

    // Checking one chain while serving two lets a deployment whose second RPC is
    // unreachable pass readiness and then fail every request for that chain.
    it('probes every configured chain, not just the first', async () => {
        const reader = okReader();
        const report = await checkReadiness({
            store: new MemoryImageStore(),
            reader,
            probeChains: ['evm', 'solana'],
        });

        expect(report.checks.map((c) => c.name)).toEqual(['store', 'chain:evm', 'chain:solana']);
        expect(vi.mocked(reader.read)).toHaveBeenCalledTimes(2);
    });

    // A Solana id is a base58 pubkey; '1' is not one, so the reader would reject
    // it before the network and the probe would prove nothing.
    it('probes Solana with a real pubkey so the request reaches the cluster', async () => {
        const reader = okReader();
        await checkReadiness({ store: new MemoryImageStore(), reader, probeChains: ['solana'] });

        const [chain, tokenId] = vi.mocked(reader.read).mock.calls[0]!;
        expect(chain).toBe('solana');
        expect(tokenId).toBe('11111111111111111111111111111111');
        expect(tokenId).toHaveLength(32);
    });

    it('is not ready when one chain of two is down', async () => {
        const reader: PetReader = {
            read: vi.fn(async (chain: string) => {
                if (chain === 'solana') throw new Error('getProgramAccounts is disabled');
                return PET;
            }),
        };

        const report = await checkReadiness({
            store: new MemoryImageStore(),
            reader,
            probeChains: ['evm', 'solana'],
        });

        expect(report.ready).toBe(false);
        expect(report.checks.find((c) => c.name === 'chain:evm')?.ok).toBe(true);
        expect(report.checks.find((c) => c.name === 'chain:solana')?.ok).toBe(false);
    });

    it('times each dependency separately', async () => {
        const report = await checkReadiness({ store: new MemoryImageStore(), reader: okReader() });
        for (const check of report.checks) expect(check.ms).toBeGreaterThanOrEqual(0);
    });

    // Asserted by counting overlap rather than by elapsed time: a wall-clock
    // bound near the work's own duration is exactly the assertion that fails at
    // random once the machine is busy.
    it('runs the probes concurrently, not one after the other', async () => {
        let live = 0;
        let peak = 0;
        const overlapping = async <T>(value: T): Promise<T> => {
            live++;
            peak = Math.max(peak, live);
            await new Promise((r) => setTimeout(r, 10));
            live--;
            return value;
        };

        const store: ImageStore = { get: () => overlapping(null), put: async () => {} };
        const reader: PetReader = { read: () => overlapping(PET) };

        await checkReadiness({ store, reader, probeChains: ['evm', 'solana'] });

        // Store plus both chains, all in flight together. Sequential would peak at 1.
        expect(peak).toBe(3);
    });
});
