import { PNG } from 'pngjs';
import { describe, expect, it, vi } from 'vitest';
import type { WorkersAiConfig } from './config.js';
import { createGenerationGate, GenerationPausedError, GenerationUnavailableError } from './generationGate.js';
import { ArtRefusedError, getOrCreatePetImage, REFUSED_RETRY_MS, UNCUT_RETRY_MS, type PipelineDeps } from './pipeline.js';
import { PROMPT_RUNGS, seedFromDna, type PetPromptSpec } from './prompt.js';
import type { ArtManifest, ImageStore, StoredObject } from './store.js';
import {
    ART_VERSION,
    MemoryImageStore,
    petFailedKey,
    petImageKey,
    petImageKeyAt,
    petManifestKey,
    petManifestKeyAt,
    petUncutImageKey,
    petUncutManifestKey,
} from './store.js';
import { alphaAt, blankPainting, paintedPet } from './testing/pictures.js';
import { animalChangedSince, derivePetVisualTraits } from './traits.js';
import { WorkersAiError } from './workersAi.js';

const DNA = 79_34_05_61_88_13_42_07n;
const PET = { dna: DNA, rarity: 3 };

/** A pet in a slot whose animal version 8 replaced. */
const SWAPPED = (() => {
    for (let dna = 1n; ; dna += 7_919n) {
        const input = { dna, rarity: 3 };
        if (animalChangedSince(derivePetVisualTraits(input), 7)) return input;
    }
})();

const CONFIG: WorkersAiConfig = {
    accountId: 'acct',
    apiToken: 'token',
    model: '@cf/leonardo/phoenix-1.0',
    apiBase: 'https://api.cloudflare.com/client/v4/accounts',
    size: 512,
    steps: 25,
    guidance: 6,
    timeoutMs: 5_000,
    attempts: 1,
    maxConcurrent: 2,
};

type Generate = NonNullable<PipelineDeps['generate']>;

/** Diffusion is not reproducible, so the fake paints a different picture each call: any test
 *  that passes only because two generations happened to match would be lying about the cache.
 *  The pictures are real, because the pipeline cuts them out. */
const fakeGenerator = () => {
    let calls = 0;
    const generate = vi.fn(async (_config: WorkersAiConfig, _spec: PetPromptSpec) => paintedPet(++calls));
    return { generate: generate as unknown as Generate, spy: generate, calls: () => generate.mock.calls.length };
};

const START = new Date('2026-07-29T00:00:00.000Z').getTime();

/** A clock the test moves, shared by the pipeline and its gate. */
const clock = () => {
    let at = START;
    return { now: () => new Date(at), ms: () => at, advance: (ms: number) => { at += ms; } };
};

const deps = (store: ImageStore, generate: Generate, overrides: Partial<PipelineDeps> = {}): PipelineDeps => ({
    config: CONFIG,
    store,
    generate,
    now: () => new Date(START),
    ...overrides,
});

const refused = () => new WorkersAiError('Workers AI returned 400: Input prompt contains NSFW content', {
    kind: 'refused',
    status: 400,
});

const manifestAt = async (store: ImageStore, key: string): Promise<ArtManifest> =>
    JSON.parse((await store.get(key))!.bytes.toString()) as ArtManifest;

describe('getOrCreatePetImage', () => {
    it('generates on a miss, cuts the pet out, and writes both the image and its manifest', async () => {
        const store = new MemoryImageStore();
        const fake = fakeGenerator();

        const result = await getOrCreatePetImage(deps(store, fake.generate), PET);

        expect(result.cached).toBe(false);
        expect(result.cutOut).toBe(true);
        expect(result.key).toBe(petImageKey(PET));
        expect(result.contentType).toBe('image/png');
        expect(result.summary).toContain('Rare Feral Water');
        const stored = (await store.get(petImageKey(PET)))!.bytes;
        expect(stored.subarray(1, 4).toString()).toBe('PNG');
        expect(alphaAt(stored, 1, 1)).toBe(0); // the white ground is gone
        expect(await store.get(petManifestKey(PET))).not.toBeNull();
    });

    it('serves the cached image and never bills a second inference', async () => {
        const store = new MemoryImageStore();
        const fake = fakeGenerator();
        const d = deps(store, fake.generate);

        const first = await getOrCreatePetImage(d, PET);
        const second = await getOrCreatePetImage(d, PET);

        expect(fake.calls()).toBe(1);
        expect(second.cached).toBe(true);
        expect(second.bytes.equals(first.bytes)).toBe(true);
    });

    it('records provenance a prompt change would otherwise lose, with everything the model was sent', async () => {
        const store = new MemoryImageStore();
        const fake = fakeGenerator();
        await getOrCreatePetImage(deps(store, fake.generate), { ...PET, speciesId: 6 });

        const manifest = await manifestAt(store, petManifestKey({ ...PET, speciesId: 6 }));

        expect(manifest.dna).toBe(DNA.toString());
        expect(manifest.rarity).toBe(3);
        expect(manifest.speciesId).toBe(6);
        expect(manifest.model).toBe(CONFIG.model);
        expect(manifest.prompt).toContain('a feral hummingbird-like creature'); // speciesId 6 (Phoenix), animal 5 by its DNA
        expect(manifest.seed).toBe(seedFromDna(DNA));
        expect(manifest).toMatchObject({ size: 512, steps: 25, guidance: 6, rung: 0, attempt: 0, cutOut: true });
        expect(['left', 'right', 'unsure']).toContain(manifest.facing);
        expect(typeof manifest.mirrored).toBe('boolean');
        expect(manifest.bytes).toBe((await store.get(petImageKey({ ...PET, speciesId: 6 })))!.bytes.length);
        expect(manifest.generatedAt).toBe('2026-07-29T00:00:00.000Z');
    });

    it('collapses concurrent first requests for one pet into a single generation', async () => {
        const store = new MemoryImageStore();
        const fake = fakeGenerator();
        const d = deps(store, fake.generate);

        const results = await Promise.all([
            getOrCreatePetImage(d, PET),
            getOrCreatePetImage(d, PET),
            getOrCreatePetImage(d, PET),
        ]);

        expect(fake.calls()).toBe(1);
        for (const result of results) expect(result.bytes.equals(results[0]!.bytes)).toBe(true);
    });

    // Reading the store first let a request arriving mid-write read a half-written picture and,
    // the key being present, serve it as a permanent hit.
    it('consults in-flight work before the store, so a request during a generation waits for it', async () => {
        const store = new MemoryImageStore();
        const get = vi.spyOn(store, 'get');
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const generate = vi.fn(async () => {
            await gate;
            return paintedPet(1);
        }) as unknown as Generate;
        const d = deps(store, generate);

        const first = getOrCreatePetImage(d, PET);
        await new Promise((r) => setTimeout(r, 5));
        const readsBefore = get.mock.calls.length;
        const second = getOrCreatePetImage(d, PET);
        expect(get.mock.calls.length).toBe(readsBefore);

        release();
        const [a, b] = await Promise.all([first, second]);
        expect(b.bytes.equals(a.bytes)).toBe(true);
    });

    it('does not share in-flight work between two stores', async () => {
        // The dedupe key alone does not identify the work: handing store B the
        // promise that writes into store A would leave B permanently empty while
        // reporting success.
        const storeA = new MemoryImageStore();
        const storeB = new MemoryImageStore();
        const fake = fakeGenerator();

        const [a, b] = await Promise.all([
            getOrCreatePetImage(deps(storeA, fake.generate), PET),
            getOrCreatePetImage(deps(storeB, fake.generate), PET),
        ]);

        expect(fake.calls()).toBe(2);
        expect(a.bytes.equals(b.bytes)).toBe(false);
        expect(await storeA.get(petImageKey(PET))).not.toBeNull();
        expect(await storeB.get(petImageKey(PET))).not.toBeNull();
    });

    it('still generates separately for different pets', async () => {
        const store = new MemoryImageStore();
        const fake = fakeGenerator();
        const d = deps(store, fake.generate);

        await Promise.all([
            getOrCreatePetImage(d, PET),
            getOrCreatePetImage(d, { dna: DNA, rarity: 5 }),
        ]);

        expect(fake.calls()).toBe(2);
    });

    it('does not leave a poisoned in-flight entry after a failure', async () => {
        const store = new MemoryImageStore();
        const generate = vi
            .fn()
            .mockRejectedValueOnce(new Error('workers ai down'))
            .mockResolvedValueOnce(paintedPet(7));
        const d = deps(store, generate as unknown as Generate);

        await expect(getOrCreatePetImage(d, PET)).rejects.toThrow('workers ai down');

        const retry = await getOrCreatePetImage(d, PET);
        expect(retry.cached).toBe(false);
        expect(retry.cutOut).toBe(true);
    });

    it('writes nothing when generation fails, so the next request retries', async () => {
        const store = new MemoryImageStore();
        const generate = vi.fn().mockRejectedValue(new Error('nope'));

        await expect(getOrCreatePetImage(deps(store, generate as unknown as Generate), PET)).rejects.toThrow('nope');
        expect(store.size).toBe(0);
    });

    it('surfaces the store public URL when it has one', async () => {
        const store = new MemoryImageStore() as MemoryImageStore & ImageStore;
        store.publicUrl = (key: string) => `https://cdn.example/${key}`;
        const fake = fakeGenerator();

        const result = await getOrCreatePetImage(deps(store, fake.generate), PET);
        expect(result.url).toBe(`https://cdn.example/${petImageKey(PET)}`);
    });

    it('omits the URL for a store without one', async () => {
        const fake = fakeGenerator();
        const result = await getOrCreatePetImage(deps(new MemoryImageStore(), fake.generate), PET);
        expect(result.url).toBeUndefined();
    });

    // With a public bucket a hit is redirected, so downloading the picture to learn it exists
    // is wasted.
    it('asks a public store whether the art exists rather than downloading it', async () => {
        const store = new MemoryImageStore() as MemoryImageStore & ImageStore;
        store.publicUrl = (key: string) => `https://cdn.example/${key}`;
        const fake = fakeGenerator();
        await getOrCreatePetImage(deps(store, fake.generate), PET);

        store.has = vi.fn(async () => true);
        const get = vi.spyOn(store, 'get');
        const hit = await getOrCreatePetImage(deps(store, fake.generate), PET);

        expect(hit.cached).toBe(true);
        expect(hit.url).toBe(`https://cdn.example/${petImageKey(PET)}`);
        expect(get).not.toHaveBeenCalled();
    });
});

describe('bytes that are no picture', () => {
    // These used to be "kept as painted" and stored as the pet's art for a year.
    it.each([
        ['empty bytes', Buffer.alloc(0)],
        ['an HTML error page', Buffer.from('<html><body>502 Bad Gateway</body></html>')],
        ['a truncated PNG', paintedPet(1, 'png').subarray(0, 60)],
        ['a truncated JPEG', paintedPet(1, 'jpeg').subarray(0, 300)],
    ])('fails the generation as a retryable upstream error for %s, storing nothing', async (_label, bytes) => {
        const store = new MemoryImageStore();
        const generate = vi.fn(async () => bytes) as unknown as Generate;

        const error = await getOrCreatePetImage(deps(store, generate), PET).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkersAiError);
        expect((error as WorkersAiError).retryable).toBe(true);
        expect(store.size).toBe(0);
    });
});

describe('a painting the cut-out cannot read', () => {
    it('is painted once more with the next seed, and the second painting is kept', async () => {
        const store = new MemoryImageStore();
        const specs: PetPromptSpec[] = [];
        const generate = vi.fn(async (_config: WorkersAiConfig, spec: PetPromptSpec) => {
            specs.push(spec);
            return specs.length === 1 ? blankPainting() : paintedPet(2);
        }) as unknown as Generate;

        const result = await getOrCreatePetImage(deps(store, generate), PET);

        expect(result.cutOut).toBe(true);
        expect(specs).toHaveLength(2);
        expect(specs[1]!.seed).toBe(specs[0]!.seed + 1);
        expect(specs[1]!.prompt).toBe(specs[0]!.prompt);
        expect(await manifestAt(store, petManifestKey(PET))).toMatchObject({ attempt: 1, seed: specs[1]!.seed });
    });

    it('is kept apart from the art, typed as what it really is, when the second fails too', async () => {
        const store = new MemoryImageStore();
        const generate = vi.fn(async () => blankPainting('jpeg')) as unknown as Generate;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const result = await getOrCreatePetImage(deps(store, generate), PET);
        warn.mockRestore();

        expect(generate).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ cutOut: false, cached: false, contentType: 'image/jpeg' });
        expect(result.key).toBe(petUncutImageKey(PET, 'image/jpeg'));
        expect(result.key).toMatch(/\.uncut\.jpg$/);
        // Never under the art's own key, which is served for a year.
        expect(await store.get(petImageKey(PET))).toBeNull();
        expect(await store.get(petManifestKey(PET))).toBeNull();
        expect((await store.get(result.key))?.contentType).toBe('image/jpeg');
        expect(await manifestAt(store, petUncutManifestKey(PET))).toMatchObject({
            cutOut: false,
            imageKey: result.key,
            contentType: 'image/jpeg',
            attempt: 1,
        });
    });

    it('is served without painting again until the back-off passes, then the pet is painted again', async () => {
        const store = new MemoryImageStore();
        const time = clock();
        let cutOutable = false;
        const generate = vi.fn(async () => (cutOutable ? paintedPet(3) : blankPainting('jpeg'))) as unknown as Generate;
        const d = deps(store, generate, { now: time.now, gate: createGenerationGate(time.ms) });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await getOrCreatePetImage(d, PET);
        time.advance(UNCUT_RETRY_MS - 1_000);
        const within = await getOrCreatePetImage(d, PET);
        expect(within).toMatchObject({ cutOut: false, cached: true });
        expect(generate).toHaveBeenCalledTimes(2);

        time.advance(2_000);
        cutOutable = true;
        const after = await getOrCreatePetImage(d, PET);
        warn.mockRestore();

        expect(after).toMatchObject({ cutOut: true, cached: false });
        expect(generate).toHaveBeenCalledTimes(3);
        expect(await store.get(petImageKey(PET))).not.toBeNull();
    });
});

describe('a prompt the safety filter refuses', () => {
    it('is retried with a plainer rung, and the rung is recorded', async () => {
        const store = new MemoryImageStore();
        const prompts: string[] = [];
        const generate = vi.fn(async (_config: WorkersAiConfig, spec: PetPromptSpec) => {
            prompts.push(spec.prompt);
            if (prompts.length === 1) throw refused();
            return paintedPet(4);
        }) as unknown as Generate;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const result = await getOrCreatePetImage(deps(store, generate), PET);

        expect(result.cutOut).toBe(true);
        // PET is a Sleek squirrel: rung 1 drops the archetype's character.
        expect(prompts[0]).toContain('slender and built for speed');
        expect(prompts[1]).not.toContain('slender and built for speed');
        expect(prompts[1]).toContain('a feral squirrel-like creature');
        expect(await manifestAt(store, petManifestKey(PET))).toMatchObject({ rung: 1, attempt: 0 });
        // Logged with the traits, so the phrase that trips the filter can be found.
        expect(warn.mock.calls.some(([line]) => String(line).includes('"animal":5'))).toBe(true);
        warn.mockRestore();
    });

    it('is remembered when every rung is refused, and not asked for again until the back-off passes', async () => {
        const store = new MemoryImageStore();
        const time = clock();
        const generate = vi.fn(async () => { throw refused(); }) as unknown as Generate;
        const d = deps(store, generate, { now: time.now, gate: createGenerationGate(time.ms) });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await expect(getOrCreatePetImage(d, PET)).rejects.toBeInstanceOf(ArtRefusedError);
        expect(generate).toHaveBeenCalledTimes(PROMPT_RUNGS);
        expect(JSON.parse((await store.get(petFailedKey(PET)))!.bytes.toString())).toMatchObject({
            reason: 'refused',
            failedAt: '2026-07-29T00:00:00.000Z',
        });

        time.advance(REFUSED_RETRY_MS - 1_000);
        const quick = await getOrCreatePetImage(d, PET).catch((e: unknown) => e);
        expect(quick).toBeInstanceOf(ArtRefusedError);
        expect((quick as ArtRefusedError).retryAfterMs).toBe(1_000);
        expect(generate).toHaveBeenCalledTimes(PROMPT_RUNGS);

        time.advance(2_000);
        await getOrCreatePetImage(d, PET).catch(() => undefined);
        warn.mockRestore();
        expect(generate).toHaveBeenCalledTimes(PROMPT_RUNGS * 2);
    });
});

describe('failures that concern every pet', () => {
    it('pauses all generation after a 429 and answers the next pet without calling the model', async () => {
        const store = new MemoryImageStore();
        const time = clock();
        const generate = vi.fn(async () => {
            throw new WorkersAiError('Workers AI returned 429', { kind: 'quota', status: 429, retryAfterMs: 60_000 });
        }) as unknown as Generate;
        const d = deps(store, generate, { now: time.now, gate: createGenerationGate(time.ms) });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const first = await getOrCreatePetImage(d, PET).catch((e: unknown) => e);
        const second = await getOrCreatePetImage(d, { dna: DNA + 1n, rarity: 2 }).catch((e: unknown) => e);
        warn.mockRestore();

        expect(first).toBeInstanceOf(GenerationPausedError);
        expect(second).toBeInstanceOf(GenerationPausedError);
        expect((second as GenerationPausedError).retryAfterMs).toBe(60_000);
        expect(generate).toHaveBeenCalledTimes(1);
    });

    it('stops generating once the model or token is wrong', async () => {
        const gate = createGenerationGate();
        const generate = vi.fn(async () => {
            throw new WorkersAiError('Workers AI returned 410', { kind: 'misconfigured', status: 410 });
        }) as unknown as Generate;
        const d = deps(new MemoryImageStore(), generate, { gate });

        await expect(getOrCreatePetImage(d, PET)).rejects.toBeInstanceOf(GenerationUnavailableError);
        await expect(getOrCreatePetImage(d, { dna: DNA + 1n, rarity: 2 })).rejects.toBeInstanceOf(GenerationUnavailableError);
        expect(generate).toHaveBeenCalledTimes(1);
        expect(gate.state()).toMatchObject({ status: 'misconfigured' });
    });

    it('serves a stale uncut painting rather than nothing while generation is paused', async () => {
        const store = new MemoryImageStore();
        const time = clock();
        const gate = createGenerationGate(time.ms);
        const blank = vi.fn(async () => blankPainting('jpeg')) as unknown as Generate;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await getOrCreatePetImage(deps(store, blank, { now: time.now, gate }), PET);

        time.advance(UNCUT_RETRY_MS + 1_000);
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));
        const generate = vi.fn() as unknown as Generate;
        const result = await getOrCreatePetImage(deps(store, generate, { now: time.now, gate }), PET);
        warn.mockRestore();

        expect(result).toMatchObject({ cutOut: false, cached: true });
        expect(generate).not.toHaveBeenCalled();
    });

    it("lets the pet's newest earlier picture stand in while generation is paused, storing nothing", async () => {
        const store = new MemoryImageStore();
        const gate = createGenerationGate(() => START);
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));
        await store.put(petImageKeyAt(PET, ART_VERSION - 2), { bytes: paintedPet(2), contentType: 'image/png' });
        await store.put(petImageKeyAt(PET, ART_VERSION - 1), { bytes: paintedPet(1), contentType: 'image/png' });
        const generate = vi.fn() as unknown as Generate;

        const result = await getOrCreatePetImage(deps(store, generate, { gate, carryFrom: null }), PET);

        expect(result).toMatchObject({ staleFrom: ART_VERSION - 1, key: petImageKeyAt(PET, ART_VERSION - 1), cutOut: true });
        expect(result.bytes.equals(paintedPet(1))).toBe(true);
        expect(generate).not.toHaveBeenCalled();
        expect(await store.get(petImageKey(PET))).toBeNull();
    });

    it('lets no picture from before stand in for a pet whose slot holds another animal now', async () => {
        const gate = createGenerationGate(() => START);
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));
        const store = new MemoryImageStore();
        await store.put(petImageKeyAt(SWAPPED, 7), { bytes: paintedPet(1), contentType: 'image/png' });
        await expect(getOrCreatePetImage(deps(store, vi.fn() as unknown as Generate, { gate, carryFrom: null }), SWAPPED)).rejects.toBeInstanceOf(GenerationPausedError);
    });

    it('still says paused when the pet has no earlier picture either', async () => {
        const gate = createGenerationGate(() => START);
        gate.record(new WorkersAiError('429', { kind: 'quota', status: 429 }));
        await expect(getOrCreatePetImage(deps(new MemoryImageStore(), vi.fn() as unknown as Generate, { gate }), PET)).rejects.toBeInstanceOf(GenerationPausedError);
    });
});

describe('two instances painting one pet', () => {
    // The store keeps the first write (store.ts); every instance then serves that picture.
    it("serves the first writer's picture and leaves its manifest alone", async () => {
        const theirs: StoredObject = { bytes: paintedPet(9), contentType: 'image/png' };
        class RacingStore extends MemoryImageStore {
            private raced = false;
            override async get(key: string): Promise<StoredObject | null> {
                const found = await super.get(key);
                if (key === petImageKey(PET) && !this.raced) {
                    // The other instance writes just after this one looked.
                    this.raced = true;
                    await super.put(key, theirs);
                    return null;
                }
                return found;
            }
        }
        const store = new RacingStore();
        const fake = fakeGenerator();

        const result = await getOrCreatePetImage(deps(store, fake.generate), PET);

        expect(result.bytes.equals(theirs.bytes)).toBe(true);
        expect(result.cached).toBe(true);
        expect(await store.get(petManifestKey(PET))).toBeNull();
    });
});

describe("carrying an earlier version's picture forward", () => {
    it('carries nothing from a version older than the one it names', async () => {
        const store = new MemoryImageStore();
        await store.put(petImageKeyAt(PET, 6), { bytes: paintedPet(1), contentType: 'image/png' });
        const { generate, calls } = fakeGenerator();
        await getOrCreatePetImage(deps(store, generate), PET);
        expect(calls()).toBe(1);
    });

    /** A version 5 cut-out: a teal pet standing on a lavender oval of floor, its ground transparent. */
    const storedCutOut = (): Buffer => {
        const size = 200;
        const png = new PNG({ width: size, height: size });
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const body = x >= 60 && x < 140 && y >= 60 && y < 140;
                const leg = [72, 116].some((left) => x >= left && x < left + 12 && y >= 140 && y < 180);
                const floor = ((x - 100) / 70) ** 2 + ((y - 178) / 8) ** 2 <= 1;
                const colour = body || leg ? [30, 140, 150] : floor ? [150, 140, 220] : null;
                if (!colour) continue;
                const i = (y * size + x) * 4;
                png.data[i] = colour[0]!;
                png.data[i + 1] = colour[1]!;
                png.data[i + 2] = colour[2]!;
                png.data[i + 3] = 255;
            }
        }
        return PNG.sync.write(png);
    };

    it('cleans the stored picture and stores it as this version, painting nothing', async () => {
        const store = new MemoryImageStore();
        await store.put(petImageKeyAt(PET, 5), { bytes: storedCutOut(), contentType: 'image/png' });
        const earlier = { artVersion: 5, prompt: 'the version 5 prompt', model: '@cf/leonardo/phoenix-1.0', seed: 42 };
        await store.put(petManifestKeyAt(PET, 5), { bytes: Buffer.from(JSON.stringify(earlier)), contentType: 'application/json' });
        const { generate, calls } = fakeGenerator();

        const result = await getOrCreatePetImage(deps(store, generate, { carryFrom: 5 }), PET);

        expect(calls()).toBe(0);
        expect(result).toMatchObject({ key: petImageKey(PET), cached: false, cutOut: true });
        // The floor's tip is gone; the pet stays.
        expect(alphaAt(result.bytes, 35, 178)).toBe(0);
        expect(alphaAt(result.bytes, 100, 100)).toBe(255);
        const manifest = await manifestAt(store, petManifestKey(PET));
        expect(manifest).toMatchObject({ artVersion: ART_VERSION, carriedFrom: 5, prompt: 'the version 5 prompt', seed: 42, cutOut: true });
        expect(manifest.floor).toBeGreaterThan(1000);

        // Asked again, it is this version's own picture now.
        expect(await getOrCreatePetImage(deps(store, generate, { carryFrom: 5 }), PET)).toMatchObject({ cached: true });
        expect(calls()).toBe(0);
    });

    it('stores a picture cleaned before as it is, rather than cleaning it twice', async () => {
        const store = new MemoryImageStore();
        const bytes = storedCutOut();
        await store.put(petImageKeyAt(PET, 7), { bytes, contentType: 'image/png' });
        const earlier = { artVersion: 7, prompt: 'the version 7 prompt', seed: 7, floor: 0, ground: 0 };
        await store.put(petManifestKeyAt(PET, 7), { bytes: Buffer.from(JSON.stringify(earlier)), contentType: 'application/json' });
        const { generate, calls } = fakeGenerator();

        const result = await getOrCreatePetImage(deps(store, generate, { carryFrom: 7 }), PET);

        expect(calls()).toBe(0);
        expect(result.bytes.equals(bytes)).toBe(true);
        expect(await manifestAt(store, petManifestKey(PET))).toMatchObject({ artVersion: ART_VERSION, carriedFrom: 7, prompt: 'the version 7 prompt', floor: 0 });
    });

    it('paints anew a pet whose slot holds another animal since, rather than carry the old one', async () => {
        const store = new MemoryImageStore();
        await store.put(petImageKeyAt(SWAPPED, 7), { bytes: storedCutOut(), contentType: 'image/png' });
        await store.put(petManifestKeyAt(SWAPPED, 7), { bytes: Buffer.from(JSON.stringify({ artVersion: 7, floor: 0, ground: 0 })), contentType: 'application/json' });
        const { generate, calls } = fakeGenerator();

        await getOrCreatePetImage(deps(store, generate, { carryFrom: 7 }), SWAPPED);

        expect(calls()).toBe(1);
        expect((await manifestAt(store, petManifestKey(SWAPPED))).carriedFrom).toBeUndefined();
    });

    // Version 9 carries from 8, which carried from 7. A Solana pet painted at 7 and never asked
    // for under 8 has no picture at 8: it is carried on from 7, rather than painted anew with
    // the day's allowance and perhaps a look its players have not seen.
    it('carries on from the version the newest one carried from, when the pet was never asked for in between', async () => {
        const store = new MemoryImageStore();
        const bytes = storedCutOut();
        await store.put(petImageKeyAt(PET, 7), { bytes, contentType: 'image/png' });
        await store.put(petManifestKeyAt(PET, 7), { bytes: Buffer.from(JSON.stringify({ artVersion: 7, prompt: 'the version 7 prompt', floor: 0, ground: 0 })), contentType: 'application/json' });
        const { generate, calls } = fakeGenerator();

        const result = await getOrCreatePetImage(deps(store, generate, { carryFrom: 8 }), PET);

        expect(calls()).toBe(0);
        expect(result.bytes.equals(bytes)).toBe(true);
        expect(await manifestAt(store, petManifestKey(PET))).toMatchObject({ artVersion: ART_VERSION, carriedFrom: 7 });
    });

    it('paints the pet as usual when the earlier version never painted it', async () => {
        const store = new MemoryImageStore();
        const { generate, calls } = fakeGenerator();
        await getOrCreatePetImage(deps(store, generate, { carryFrom: 5 }), PET);
        expect(calls()).toBe(1);
        expect((await manifestAt(store, petManifestKey(PET))).carriedFrom).toBeUndefined();
    });
});
