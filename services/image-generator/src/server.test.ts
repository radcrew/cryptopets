import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OnChainPet, PetReader } from './chain.js';
import type { WorkersAiConfig } from './config.js';
import type { PipelineDeps } from './pipeline.js';
import type { RouteDeps } from './routes.js';
import { createRequestListener } from './server.js';
import { createRateLimiter } from './rateLimit.js';
import { MemoryImageStore } from './store.js';
import { paintedPet } from './testing/pictures.js';

const PET: OnChainPet = {
    tokenId: '7',
    name: 'Sparky',
    dna: 79_34_05_61_88_13_42_07n,
    rarity: 3,
    speciesId: 6,
    level: 4,
    generation: 1,
    winCount: 3,
    lossCount: 1,
};

const CONFIG: WorkersAiConfig = {
    accountId: 'acct',
    apiToken: 'token',
    model: '@cf/leonardo/phoenix-1.0',
    apiBase: 'https://api.cloudflare.com/client/v4/accounts',
    size: 1024,
    steps: 8,
    timeoutMs: 5_000,
    attempts: 1,
    maxConcurrent: 2,
};

const reader: PetReader = { read: async () => PET };

const deps: RouteDeps = {
    config: CONFIG,
    store: new MemoryImageStore(),
    generate: (async () => paintedPet(1)) as unknown as NonNullable<PipelineDeps['generate']>,
    reader,
    publicBaseUrl: 'https://art.example.com',
};

describe('createRequestListener', () => {
    let server: Server;
    let base: string;

    beforeAll(async () => {
        server = createServer(createRequestListener(deps));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('serves health over a real socket', async () => {
        const response = await fetch(`${base}/health`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ status: 'ok' });
    });

    it('serves image bytes with the right content type and length', async () => {
        const response = await fetch(`${base}/image/evm/7.png`);
        const bytes = Buffer.from(await response.arrayBuffer());

        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('image/png');
        expect(response.headers.get('content-length')).toBe(String(bytes.length));
        expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    });

    it('strips the query string before routing, so a cache-buster still resolves', async () => {
        const response = await fetch(`${base}/image/evm/7.png?v=2`);
        expect(response.status).toBe(200);
    });

    it('answers HEAD with headers and no body', async () => {
        const response = await fetch(`${base}/image/evm/7.png`, { method: 'HEAD' });

        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('image/png');
        expect((await response.arrayBuffer()).byteLength).toBe(0);
    });

    it('serves metadata as JSON', async () => {
        const response = await fetch(`${base}/metadata/evm/7`);
        expect(response.headers.get('content-type')).toContain('application/json');
        expect(await response.json()).toMatchObject({ name: 'Sparky' });
    });

    /** Sends a request line no fetch would send, and returns the raw reply. */
    const raw = (target: string): Promise<string> => new Promise((resolve, reject) => {
        const { port } = server.address() as AddressInfo;
        const socket = connect(port, '127.0.0.1', () => {
            socket.write(['GET ' + target + ' HTTP/1.1', 'Host: x', 'Connection: close', '', ''].join('\r\n'));
        });
        let reply = '';
        socket.on('data', (chunk) => { reply += chunk; });
        socket.on('end', () => resolve(reply));
        socket.on('error', reject);
        socket.setTimeout(2_000, () => { socket.destroy(); resolve(reply); });
    });

    // URL throws on this target, and it used to throw outside the try in an async listener:
    // an unhandled rejection, which ends a Node process.
    it('answers 400 to a malformed request target and keeps serving', async () => {
        const reply = await raw('//[');

        expect(reply.startsWith('HTTP/1.1 400')).toBe(true);
        // From the listener, not from the HTTP parser refusing the request line.
        expect(reply).toContain('Malformed request target');
        expect((await fetch(`${base}/health`)).status).toBe(200);
    });

    it('answers 400 when called directly with a target URL cannot parse', async () => {
        const listener = createRequestListener(deps);
        const written: { status?: number; body?: string } = {};
        const res = {
            writeHead: (status: number) => { written.status = status; },
            end: (body?: Buffer) => { written.body = body?.toString() ?? ''; },
        } as unknown as ServerResponse;

        await expect(listener({ method: 'GET', url: '//[', headers: {}, socket: {} } as unknown as IncomingMessage, res))
            .resolves.toBeUndefined();
        expect(written.status).toBe(400);
        expect(written.body).toContain('Malformed');
    });

    it('rate-limits by the configured client header behind a proxy, taking its last entry', async () => {
        const limited = createServer(createRequestListener(
            { ...deps, store: new MemoryImageStore(), rateLimiter: createRateLimiter({ burst: 1, perMinute: 1 }) },
            { clientHeader: 'x-forwarded-for' },
        ));
        await new Promise<void>((resolve) => limited.listen(0, '127.0.0.1', resolve));
        const limitedBase = `http://127.0.0.1:${(limited.address() as AddressInfo).port}`;
        const as = (chain: string) => fetch(`${limitedBase}/image/evm/7.png`, { headers: { 'x-forwarded-for': chain } });

        expect((await as('6.6.6.6, 1.1.1.1')).status).toBe(200);
        // The caller can write anything before the proxy's entry; only the last one counts.
        expect((await as('7.7.7.7, 1.1.1.1')).status).toBe(429);
        expect((await as('6.6.6.6, 2.2.2.2')).status).toBe(200);

        await new Promise<void>((resolve) => limited.close(() => resolve()));
    });

    it('stays up and answers 500 when a handler throws unexpectedly', async () => {
        const broken = createServer(
            createRequestListener({
                ...deps,
                reader: { read: () => { throw new TypeError('boom'); } },
            }),
        );
        await new Promise<void>((resolve) => broken.listen(0, '127.0.0.1', resolve));
        const brokenBase = `http://127.0.0.1:${(broken.address() as AddressInfo).port}`;
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

        // handleRequest maps this one itself (its catch covers sync throws from
        // the reader too); what matters here is that an unexpected error type
        // still becomes a 500 over the wire and leaves the process serving.
        const response = await fetch(`${brokenBase}/image/evm/7.png`);
        expect(response.status).toBe(500);

        const follow = await fetch(`${brokenBase}/health`);
        expect(follow.status).toBe(200);

        spy.mockRestore();
        await new Promise<void>((resolve) => broken.close(() => resolve()));
    });
});
