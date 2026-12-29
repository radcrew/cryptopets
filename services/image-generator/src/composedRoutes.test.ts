/**
 * The 3.0 pets' routes: with composition set up (buildDeps always sets it), an EVM pet's picture
 * is composed from its species' pose, its frame follows its current tier, and its metadata names
 * both tiers; a Solana pet is painted as before.
 */
import { describe, expect, it, vi } from 'vitest';

import type { OnChainPet, PetReader } from './chain.js';
import type { ComposeSpec } from './compose.js';
import type { CompositionDeps } from './composedPipeline.js';
import type { WorkersAiConfig } from './config.js';
import type { PetMetadata } from './metadata.js';
import type { PipelineDeps } from './pipeline.js';
import type { PetProgress } from './progress.js';
import { handleRequest, type RouteDeps } from './routes.js';
import { MemoryImageStore } from './store.js';
import { paintedPet } from './testing/pictures.js';

const CONFIG: WorkersAiConfig = {
    accountId: 'acct', apiToken: 'token', model: '@cf/leonardo/phoenix-1.0', apiBase: 'https://example.invalid',
    size: 1024, steps: 8, timeoutMs: 5_000, attempts: 1, maxConcurrent: 2,
};

/** A 3.0 pet: species 13 is body 5, animal 1, an eagle. Its six birth genes total 281, tier 1,
 *  and its cosmetic pair 7 is 0, so its pose is idle. */
const PET: OnChainPet = {
    tokenId: '1', name: 'Gale', dna: 398173550000187130456207n, rarity: 1, speciesId: 13, level: 1, generation: 0,
};

const progressOf = (overrides: Partial<PetProgress> = {}): PetProgress => ({
    level: 21, winCount: 4, lossCount: 1, tier: 2, bond: 430,
    trainedGenes: { hp: 3, atk: 12, def: 0, int: 6, mdef: 0, spd: 9 }, ...overrides,
});

const setup = (
    pet: OnChainPet = PET,
    progress: PetProgress | null = progressOf(),
    composition: { [K in keyof CompositionDeps]?: CompositionDeps[K] | undefined } = {},
) => {
    const composed: ComposeSpec[] = [];
    const reader: PetReader = { read: vi.fn(async () => pet) };
    const poses = { read: vi.fn(async (species: string, pose: string) => Buffer.from(`${species}/${pose}`)), describe: () => 'test' };
    const progressReader = { read: vi.fn(async () => progress) };
    const generate = vi.fn(async () => paintedPet(1));
    const deps: RouteDeps = {
        config: CONFIG,
        store: new MemoryImageStore(),
        generate: generate as unknown as NonNullable<PipelineDeps['generate']>,
        reader,
        publicBaseUrl: 'https://art.example.com',
        composition: Object.fromEntries(Object.entries({
            poses,
            progress: progressReader,
            compose: vi.fn(async (spec: ComposeSpec) => {
                composed.push(spec);
                return Buffer.from(`picture tier ${spec.tier}`);
            }),
            ...composition,
        }).filter(([, value]) => value !== undefined)) as CompositionDeps,
    };
    return { deps, composed, poses, progressReader, generate };
};

describe('GET /image/evm/:id.png with composition', () => {
    it("composes the pet from its species' pose at its current tier, once", async () => {
        const { deps, composed, poses, generate } = setup();
        const first = await handleRequest(deps, 'GET', '/image/evm/1.png');
        const second = await handleRequest(deps, 'GET', '/image/evm/1.png');

        expect(first.status).toBe(200);
        expect(first.body.toString()).toBe('picture tier 2');
        expect(first.headers['x-art-cache']).toBe('miss');
        expect(second.headers['x-art-cache']).toBe('hit');
        expect(first.headers['cache-control']).toBe('public, max-age=300');
        expect(composed).toHaveLength(1);
        expect(composed[0]).toMatchObject({ species: 'eagle', pose: 'idle', element: 1, tier: 2, bornFable: false });
        expect(poses.read).toHaveBeenCalledWith('eagle', 'idle');
        expect(generate).not.toHaveBeenCalled();
    });

    it('composes a new picture when the pet trains up a tier', async () => {
        const { deps, composed, progressReader } = setup();
        await handleRequest(deps, 'GET', '/image/evm/1.png');
        progressReader.read.mockResolvedValue(progressOf({ tier: 3 }));
        const after = await handleRequest(deps, 'GET', '/image/evm/1.png');
        expect(after.body.toString()).toBe('picture tier 3');
        expect(composed.map((s) => s.tier)).toEqual([2, 3]);
    });

    it('shows the birth tier when the backend has nothing for the pet', async () => {
        const { deps, composed } = setup(PET, null);
        await handleRequest(deps, 'GET', '/image/evm/1.png');
        expect(composed[0]!.tier).toBe(1);
    });

    it('marks a pet born Fable and places its sparkles by its DNA', async () => {
        const { deps, composed } = setup({ ...PET, rarity: 7 }, progressOf({ tier: 7 }));
        await handleRequest(deps, 'GET', '/image/evm/1.png');
        expect(composed[0]).toMatchObject({ tier: 7, bornFable: true });
        expect(composed[0]!.sparkleSeed).toBe(Number(PET.dna % 2147483646n));
    });

    it('answers a probe from the store and never composes for it', async () => {
        const { deps, composed } = setup();
        expect((await handleRequest(deps, 'HEAD', '/image/evm/1.png')).status).toBe(503);
        await handleRequest(deps, 'GET', '/image/evm/1.png');
        expect((await handleRequest(deps, 'HEAD', '/image/evm/1.png')).status).toBe(200);
        expect(composed).toHaveLength(1);
    });

    it('answers 503 when no pose sheets are configured or the species has none', async () => {
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const noPoses = setup(PET, progressOf(), { poses: undefined });
        expect((await handleRequest(noPoses.deps, 'GET', '/image/evm/1.png')).status).toBe(503);
        const unknownSpecies = setup({ ...PET, speciesId: 200 });
        expect((await handleRequest(unknownSpecies.deps, 'GET', '/image/evm/1.png')).status).toBe(503);
        quiet.mockRestore();
    });

    it('still paints a Solana pet', async () => {
        const { deps, composed, generate } = setup({ ...PET, dna: 79_34_05_61_88_13_42_07n, rarity: 3, speciesId: 6 });
        const response = await handleRequest(deps, 'GET', '/image/solana/7.png');
        expect(response.status).toBe(200);
        expect(generate).toHaveBeenCalled();
        expect(composed).toHaveLength(0);
    });
});

describe('GET /metadata/evm/:id with composition', () => {
    const attribute = (metadata: PetMetadata, trait: string) => metadata.attributes.find((a) => a.trait_type === trait)?.value;

    it('names both tiers, the progress and the genes, and links the current tier\'s picture', async () => {
        const { deps } = setup();
        const metadata = JSON.parse((await handleRequest(deps, 'GET', '/metadata/evm/1')).body.toString()) as PetMetadata;
        expect(metadata.image).toBe('https://art.example.com/image/evm/1.png?v=9&t=2');
        expect(metadata.description).toBe('Water Eagle, Uncommon, born Common.');
        expect(attribute(metadata, 'Tier')).toBe('Uncommon');
        expect(attribute(metadata, 'Birth Tier')).toBe('Common');
        expect(attribute(metadata, 'Born Fable')).toBeUndefined();
        expect(attribute(metadata, 'Level')).toBe(21);
        expect(attribute(metadata, 'Bond')).toBe(430);
        expect(attribute(metadata, 'ATK Gene')).toBe(57);
        expect(attribute(metadata, 'SPD Gene')).toBe(64);
        expect(attribute(metadata, 'Range')).toBe('Reach');
        expect(attribute(metadata, 'Temperament')).toBe('Loyal');
    });

    it('reports what the chain knows when the backend has nothing', async () => {
        const { deps } = setup(PET, null);
        const metadata = JSON.parse((await handleRequest(deps, 'GET', '/metadata/evm/1')).body.toString()) as PetMetadata;
        expect(metadata.image).toBe('https://art.example.com/image/evm/1.png?v=9&t=1');
        expect(attribute(metadata, 'Level')).toBe(1);
        expect(attribute(metadata, 'Bond')).toBeUndefined();
        expect(attribute(metadata, 'Wins')).toBeUndefined();
    });
});
