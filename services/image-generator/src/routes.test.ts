import { describe, expect, it, vi } from 'vitest';
import { UnknownPetError, UnsupportedChainError, type OnChainPet, type PetReader } from './chain.js';
import type { WorkersAiConfig } from './config.js';
import { createGenerationGate } from './generationGate.js';
import type { PetMetadata } from './metadata.js';
import type { PipelineDeps } from './pipeline.js';
import { createRateLimiter } from './rateLimit.js';
import { ChainNotConfiguredError } from './readerRouter.js';
import { handleRequest, type RouteDeps } from './routes.js';
import { ART_VERSION, MemoryImageStore, petImageKey, petImageKeyAt } from './store.js';
import { blankPainting, paintedPet } from './testing/pictures.js';
import { WorkersAiError } from './workersAi.js';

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

const reader = (pet: OnChainPet | Error = PET): PetReader => ({
    read: vi.fn(async () => {
        if (pet instanceof Error) throw pet;
        return pet;
    }),
});

type Generate = NonNullable<PipelineDeps['generate']>;

/** A real painting, since the pipeline cuts the pet out of it. */
const painter = () => vi.fn(async () => paintedPet(1));

const deps = (overrides: Partial<RouteDeps> = {}): RouteDeps => ({
    config: CONFIG,
    store: new MemoryImageStore(),
    generate: painter() as unknown as Generate,
    reader: reader(),
    publicBaseUrl: 'https://art.example.com',
    ...overrides,
});

const parse = <T>(body: Buffer): T => JSON.parse(body.toString()) as T;

describe('GET /health', () => {
    it('reports the store and model in use', async () => {
        const response = await handleRequest(deps(), 'GET', '/health');

        expect(response.status).toBe(200);
        expect(parse<{ status: string; model: string }>(response.body)).toMatchObject({
            status: 'ok',
            model: CONFIG.model,
        });
        expect(response.headers['cache-control']).toBe('no-store');
    });
});

describe('GET /ready', () => {
    it('answers 200 when the dependencies respond', async () => {
        const response = await handleRequest(deps(), 'GET', '/ready');

        expect(response.status).toBe(200);
        expect(parse<{ ready: boolean }>(response.body).ready).toBe(true);
    });

    // A deploy with bad credentials must fail its readiness gate rather than
    // going live and 500-ing on the first image.
    it('answers 503 and names the failing dependency', async () => {
        const response = await handleRequest(
            deps({ reader: reader(new Error('fetch failed: ECONNREFUSED')) }),
            'GET',
            '/ready',
        );

        expect(response.status).toBe(503);
        const report = parse<{ ready: boolean; checks: { name: string; ok: boolean }[] }>(response.body);
        expect(report.ready).toBe(false);
        expect(report.checks.find((c) => c.name === 'chain:evm')?.ok).toBe(false);
    });

    it('is never cached, unlike the image routes', async () => {
        expect((await handleRequest(deps(), 'GET', '/ready')).headers['cache-control']).toBe('no-store');
    });

    // Liveness must not depend on anything external, or a platform that restarts
    // unhealthy instances would restart them over an upstream blip.
    it('does not affect /health, which stays up when a dependency is down', async () => {
        const broken = deps({ reader: reader(new Error('ECONNREFUSED')) });
        expect((await handleRequest(broken, 'GET', '/health')).status).toBe(200);
    });
});

describe('GET /image/:chain/:tokenId.png', () => {
    it('generates on first request and serves bytes with an immutable cache header', async () => {
        const response = await handleRequest(deps(), 'GET', '/image/evm/7.png');

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(response.headers['x-art-cache']).toBe('miss');
        expect(response.headers['x-art-cutout']).toBeUndefined();
        expect(response.body.subarray(1, 4).toString()).toBe('PNG');
        expect(response.headers['content-length']).toBe(String(response.body.length));
    });

    it('lets any page draw the art into a canvas', async () => {
        const response = await handleRequest(deps(), 'GET', '/image/evm/7.png');

        expect(response.headers['access-control-allow-origin']).toBe('*');
    });

    it('reports a cache hit on the second request without regenerating', async () => {
        const generate = painter();
        const d = deps({ generate: generate as unknown as NonNullable<PipelineDeps['generate']> });

        await handleRequest(d, 'GET', '/image/evm/7.png');
        const second = await handleRequest(d, 'GET', '/image/evm/7.png');

        expect(generate).toHaveBeenCalledTimes(1);
        expect(second.headers['x-art-cache']).toBe('hit');
    });

    it('redirects to the bucket when the store is public, keeping bytes out of this service', async () => {
        const store = new MemoryImageStore() as MemoryImageStore & {
            publicUrl?: (key: string) => string;
        };
        store.publicUrl = (key) => `https://cdn.example/${key}`;

        const response = await handleRequest(deps({ store }), 'GET', '/image/evm/7.png');

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe(`https://cdn.example/${petImageKey(PET)}`);
        expect(response.headers['access-control-allow-origin']).toBe('*');
        expect(response.body).toHaveLength(0);
    });

    it('answers 404 for a pet that was never minted', async () => {
        const response = await handleRequest(
            deps({ reader: reader(new UnknownPetError('999')) }),
            'GET',
            '/image/evm/999.png',
        );

        expect(response.status).toBe(404);
    });

    it('answers 400 for a chain it cannot read', async () => {
        const response = await handleRequest(
            deps({ reader: reader(new UnsupportedChainError('solana')) }),
            'GET',
            '/image/solana/7.png',
        );

        expect(response.status).toBe(400);
        expect(parse<{ error: string }>(response.body).error).toContain('not supported yet');
    });

    it('answers 502 when generation fails upstream, so a retry is possible', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const response = await handleRequest(
            deps({
                generate: (async () => {
                    throw new WorkersAiError('Workers AI returned 500: upstream said something private', {
                        status: 500,
                    });
                }) as unknown as Generate,
            }),
            'GET',
            '/image/evm/7.png',
        );

        expect(response.status).toBe(502);
        // The upstream's own words go to the log, never to an anonymous caller.
        expect(response.body.toString()).not.toContain('private');
        expect(error.mock.calls.flat().join(' ')).toContain('private');
        error.mockRestore();
    });

    // viem's errors name the full RPC URL, which for a hosted provider holds its API key.
    it('never repeats an error message to the caller', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const leak = new Error('HTTP request failed. URL: https://rpc.example/v2/SECRET-KEY');
        const image = await handleRequest(deps({ reader: reader(leak) }), 'GET', '/image/evm/7.png');
        const metadata = await handleRequest(deps({ reader: reader(leak) }), 'GET', '/metadata/evm/7');
        error.mockRestore();

        for (const response of [image, metadata]) {
            expect(response.status).toBe(500);
            expect(response.body.toString()).not.toContain('SECRET-KEY');
            expect(parse<{ error: string }>(response.body).error).toBe('Internal error');
        }
    });

    it('never logs the Workers AI token, even if an error quotes it', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        await handleRequest(
            deps({
                generate: (async () => {
                    throw new WorkersAiError(`Workers AI returned 500: echoed ${CONFIG.apiToken}-suffix`, { status: 500 });
                }) as unknown as Generate,
            }),
            'GET',
            '/image/evm/7.png',
        );
        const logged = error.mock.calls.flat().join(' ');
        error.mockRestore();

        expect(logged).toContain('[token]-suffix');
        expect(logged).not.toContain(`${CONFIG.apiToken}-suffix`);
    });

    it('answers at once with 503 and the pause in Retry-After while the quota is spent', async () => {
        const gate = createGenerationGate();
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429, retryAfterMs: 90_000 }));
        const generate = painter();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const response = await handleRequest(deps({ gate, generate: generate as unknown as Generate }), 'GET', '/image/evm/7.png');
        warn.mockRestore();

        expect(response.status).toBe(503);
        expect(Number(response.headers['retry-after'])).toBeGreaterThanOrEqual(89);
        expect(generate).not.toHaveBeenCalled();
    });

    it("serves the pet's earlier picture briefly while the quota is spent, and says which version it is", async () => {
        const store = new MemoryImageStore();
        const input = { dna: PET.dna, rarity: PET.rarity, speciesId: PET.speciesId! };
        // Three versions back: the two before are carried forward rather than standing in (9 from
        // 8, and 8 from 7), and 7 painted every pet anew, so a version 6 picture only stands in.
        await store.put(petImageKeyAt(input, ART_VERSION - 3), { bytes: paintedPet(3), contentType: 'image/png' });
        const gate = createGenerationGate();
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));

        const response = await handleRequest(deps({ store, gate }), 'GET', '/image/evm/7.png');

        expect(response.status).toBe(200);
        expect(response.headers['x-art-stale-from']).toBe(String(ART_VERSION - 3));
        expect(response.headers['cache-control']).toBe('public, max-age=300');
    });

    it('still serves art that already exists while the quota is spent', async () => {
        const d = deps();
        await handleRequest(d, 'GET', '/image/evm/7.png');
        const gate = createGenerationGate();
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));

        expect((await handleRequest({ ...d, gate }, 'GET', '/image/evm/7.png')).status).toBe(200);
    });

    it('serves a painting the cut-out could not read briefly, and says so', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const response = await handleRequest(
            deps({ generate: (async () => blankPainting('jpeg')) as unknown as Generate }),
            'GET',
            '/image/evm/7.png',
        );
        warn.mockRestore();

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/jpeg');
        expect(response.headers['x-art-cutout']).toBe('false');
        expect(response.headers['cache-control']).toBe('public, max-age=300');
    });

    it('does not redirect to the bucket for an uncut painting, which must not be cached for a year', async () => {
        const store = new MemoryImageStore() as MemoryImageStore & { publicUrl?: (key: string) => string };
        store.publicUrl = (key) => `https://cdn.example/${key}`;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const response = await handleRequest(
            deps({ store, generate: (async () => blankPainting('jpeg')) as unknown as Generate }),
            'GET',
            '/image/evm/7.png',
        );
        warn.mockRestore();

        expect(response.status).toBe(200);
        expect(response.headers.location).toBeUndefined();
    });

    it('answers quickly when every version of a pet\'s prompt was refused, so the client shows its emoji', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const generate = vi.fn(async () => {
            throw new WorkersAiError('400: NSFW', { kind: 'refused', status: 400 });
        });
        const d = deps({ generate: generate as unknown as Generate });

        const first = await handleRequest(d, 'GET', '/image/evm/7.png');
        const calls = generate.mock.calls.length;
        const second = await handleRequest(d, 'GET', '/image/evm/7.png');
        warn.mockRestore();

        expect(first.status).toBe(503);
        expect(second.status).toBe(503);
        expect(Number(second.headers['retry-after'])).toBeGreaterThan(3600);
        expect(generate.mock.calls.length).toBe(calls);
    });

    it('rate-limits one client on the routes that can generate, and not another', async () => {
        const d = deps({ rateLimiter: createRateLimiter({ burst: 2, perMinute: 60 }) });

        expect((await handleRequest(d, 'GET', '/image/evm/7.png', 'a')).status).toBe(200);
        expect((await handleRequest(d, 'GET', '/image/evm/7.png', 'a')).status).toBe(200);
        const limited = await handleRequest(d, 'GET', '/image/evm/7.png', 'a');
        expect(limited.status).toBe(429);
        expect(limited.headers['retry-after']).toBe('1');
        expect((await handleRequest(d, 'GET', '/image/evm/7.png', 'b')).status).toBe(200);
        // Metadata never generates, so it is not counted.
        expect((await handleRequest(d, 'GET', '/metadata/evm/7', 'a')).status).toBe(200);
    });

    // The chain read used to sit outside the deadline, so a silent RPC held the request open.
    it('answers 503 at the deadline when the chain read itself hangs', async () => {
        const hanging: PetReader = { read: () => new Promise(() => undefined) };
        const started = Date.now();
        const response = await handleRequest(deps({ reader: hanging, responseTimeoutMs: 20 }), 'GET', '/image/evm/7.png');

        expect(response.status).toBe(503);
        expect(Date.now() - started).toBeLessThan(1_000);
    });

    // A cold gallery would otherwise hold a connection open for minutes while its
    // generation waits behind the concurrency limit.
    it('answers 503 with Retry-After when generation outruns the response deadline', async () => {
        const store = new MemoryImageStore();
        const response = await handleRequest(
            deps({
                store,
                responseTimeoutMs: 10,
                generate: (async () => {
                    await new Promise((r) => setTimeout(r, 60));
                    return paintedPet(2);
                }) as unknown as Generate,
            }),
            'GET',
            '/image/evm/7.png',
        );

        expect(response.status).toBe(503);
        expect(response.headers['retry-after']).toBe('30');
        expect(response.headers['cache-control']).toBe('no-store');
    });

    // The reason bounding the response is free: the inference was paid for and
    // still completes, so nothing is wasted and the next request is a hit.
    it('lets the abandoned generation finish and land in the store', async () => {
        const store = new MemoryImageStore();
        const d = deps({
            store,
            responseTimeoutMs: 10,
            generate: (async () => {
                await new Promise((r) => setTimeout(r, 40));
                return paintedPet(2);
            }) as unknown as Generate,
        });

        expect((await handleRequest(d, 'GET', '/image/evm/7.png')).status).toBe(503);

        await new Promise((r) => setTimeout(r, 80));
        expect(await store.get(petImageKey(PET))).not.toBeNull();

        // And the retry the client was told to make is now a cache hit.
        const retry = await handleRequest(d, 'GET', '/image/evm/7.png');
        expect(retry.status).toBe(200);
        expect(retry.headers['x-art-cache']).toBe('hit');
    });

    it('does not treat a query string as part of the route', async () => {
        // server.ts strips the query before routing; the path itself must not match
        // with one attached, or ?v=2 would 404 instead of serving the pet.
        expect((await handleRequest(deps(), 'GET', '/image/evm/7.png?v=2')).status).toBe(404);
    });
});

describe('GET /metadata/:chain/:tokenId', () => {
    it('returns ERC-721 metadata pointing at the image route', async () => {
        const response = await handleRequest(deps(), 'GET', '/metadata/evm/7');
        const metadata = parse<PetMetadata>(response.body);

        expect(response.status).toBe(200);
        expect(metadata.name).toBe('Sparky');
        expect(metadata.image).toBe('https://art.example.com/image/evm/7.png?v=9');
        expect(metadata.description).toContain('Rare Feral Water Hummingbird (Phoenix)');
        expect(metadata.attributes).toEqual(
            expect.arrayContaining([
                { trait_type: 'Element', value: 'Water' },
                { trait_type: 'Body', value: 'Phoenix' },
                { trait_type: 'Level', value: 4, display_type: 'number' },
            ]),
        );
    });

    it('does not generate the image, so indexing a collection costs nothing', async () => {
        const generate = painter();
        await handleRequest(deps({ generate: generate as unknown as Generate }), 'GET', '/metadata/evm/7');

        expect(generate).not.toHaveBeenCalled();
    });

    it('caches briefly, because level and record change as the pet is played', async () => {
        const response = await handleRequest(deps(), 'GET', '/metadata/evm/7');
        expect(response.headers['cache-control']).toBe('public, max-age=60');
    });

    it('lets a page on another origin read it', async () => {
        const response = await handleRequest(deps(), 'GET', '/metadata/evm/7');
        expect(response.headers['access-control-allow-origin']).toBe('*');
    });

    it('trims a trailing slash from the configured base URL', async () => {
        const response = await handleRequest(
            deps({ publicBaseUrl: 'https://art.example.com/' }),
            'GET',
            '/metadata/evm/7',
        );
        expect(parse<PetMetadata>(response.body).image).toBe('https://art.example.com/image/evm/7.png?v=9');
    });

    it('fills the external URL template when one is configured', async () => {
        const response = await handleRequest(
            deps({ externalUrlTemplate: 'https://cryptopets.vercel.app/{chain}/pet/{tokenId}' }),
            'GET',
            '/metadata/evm/7',
        );
        expect(parse<PetMetadata>(response.body).external_url).toBe(
            'https://cryptopets.vercel.app/evm/pet/7',
        );
    });

    it('omits external_url when no template is configured', async () => {
        const response = await handleRequest(deps(), 'GET', '/metadata/evm/7');
        expect(parse<PetMetadata>(response.body).external_url).toBeUndefined();
    });

    it('answers 404 for a pet that was never minted', async () => {
        const response = await handleRequest(
            deps({ reader: reader(new UnknownPetError('999')) }),
            'GET',
            '/metadata/evm/999',
        );
        expect(response.status).toBe(404);
    });
});

describe('routing', () => {
    it('rejects non-GET methods', async () => {
        expect((await handleRequest(deps(), 'POST', '/image/evm/7.png')).status).toBe(405);
        expect((await handleRequest(deps(), 'DELETE', '/health')).status).toBe(405);
    });

    // Marketplaces and link previewers probe image URLs with HEAD. Generating for
    // a probe would bill an inference for something nobody is looking at yet, in
    // a burst that bypasses both the client's lazy loading and the rule that
    // metadata never generates. A HEAD is not a fetch of the image.
    it('never generates for a HEAD probe, reporting not-ready instead', async () => {
        const generate = painter();
        const d = deps({ generate: generate as unknown as Generate });

        const response = await handleRequest(d, 'HEAD', '/image/evm/7.png');

        expect(response.status).toBe(503);
        expect(response.headers['retry-after']).toBe('30');
        expect(generate).not.toHaveBeenCalled();
    });

    it('answers HEAD with real image headers once the art exists', async () => {
        const d = deps();
        const generated = await handleRequest(d, 'GET', '/image/evm/7.png');

        const response = await handleRequest(d, 'HEAD', '/image/evm/7.png');

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.headers['content-length']).toBe(String(generated.body.length));
    });

    it('still answers 404 to a HEAD for a pet that was never minted', async () => {
        // The existence read is cheap and still runs; only generation is skipped.
        const response = await handleRequest(
            deps({ reader: reader(new UnknownPetError('999')) }),
            'HEAD',
            '/image/evm/999.png',
        );
        expect(response.status).toBe(404);
    });

    it('404s structurally wrong paths', async () => {
        for (const path of [
            '/nope',
            '/image/evm/7', // no .png
            '/image/evm/-1.png', // hyphen is not an identifier character
            '/metadata/evm/1.5', // nor is a dot
            '/metadata/evm', // no identifier at all
            `/image/evm/${'9'.repeat(89)}.png`, // longer than any real identifier
        ]) {
            expect((await handleRequest(deps(), 'GET', path)).status).toBe(404);
        }
    });

    // Whether an identifier is *valid* is the reader's call, not the route's: the
    // route cannot know that decimal means EVM and base58 means Solana. So
    // /image/evm/abc.png matches here and the reader rejects it, which is why this
    // asserts against a reader rather than against the pattern (EvmPetReader's own
    // rejection of non-decimal ids is covered in chain.test.ts).
    it('leaves identifier validity to the reader, surfacing its 404', async () => {
        const notFound = deps({ reader: reader(new UnknownPetError('abc')) });

        expect((await handleRequest(notFound, 'GET', '/image/evm/abc.png')).status).toBe(404);
        expect((await handleRequest(notFound, 'GET', '/metadata/evm/abc')).status).toBe(404);
    });

    it('accepts a base58 identifier, so a non-EVM chain can be added without touching the route', async () => {
        // Every character class that matters: digits, upper, lower, mixed.
        for (const id of ['7', '10', '1000000', 'So11111111111111111111111111111111111111112']) {
            expect((await handleRequest(deps(), 'GET', `/image/evm/${id}.png`)).status).toBe(200);
        }
    });

    it('answers 404 with a fixed sentence, not the reader\'s message', async () => {
        const response = await handleRequest(deps({ reader: reader(new UnknownPetError('999')) }), 'GET', '/metadata/evm/999');
        expect(parse<{ error: string }>(response.body).error).toBe('No such pet');
    });

    it('answers 501 for a real chain this deployment has no reader for', async () => {
        const response = await handleRequest(
            deps({ reader: reader(new ChainNotConfiguredError('solana')) }),
            'GET',
            '/image/solana/So11111111111111111111111111111111111111112.png',
        );

        expect(response.status).toBe(501);
        expect(parse<{ error: string }>(response.body).error).toContain('not configured');
    });
});
