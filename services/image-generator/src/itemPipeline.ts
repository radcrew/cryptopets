/**
 * The generate-once path for item art (roadmap §4), mirroring `pipeline.ts`.
 *
 * Deliberately the same shape as the pet pipeline — cache lookup, in-flight dedupe, Workers
 * AI on a miss, immutable write — because the property that matters is identical: an item's
 * art must be generated once and then never change. Marketplaces cache the first image they
 * fetch, so art that varies between calls varies between viewers permanently. Generation is
 * nondeterministic; the *store* is what makes the result stable.
 *
 * The economics are much kinder here than for pets. There are 15 item types rather than one
 * per pet, they are shared by every holder, and `warmItems` can generate the whole catalog in
 * one command ahead of a deploy — so in steady state every request is a cache hit and the
 * bill does not grow with the player base.
 *
 * A separate module rather than a generic over the pet one: the two share a silhouette but
 * not their inputs (`PetArtInput` vs a catalog row), their keys (digest vs token id), or
 * their manifests. Unifying them would mean a type parameter threaded through every field
 * to save a cache-then-generate that is eight lines long.
 */

import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gateFor } from './generationGate.js';
import { findItem, hasBundledArt, type ItemDefinition } from './items.js';
import { buildItemPrompt, summariseItem } from './itemPrompt.js';
import type { PipelineDeps } from './pipeline.js';
import type { StoredObject } from './store.js';
import { ITEM_ART_VERSION, itemImageKey, itemManifestKey, sniffImageType } from './store.js';
import { generateImage, WorkersAiError } from './workersAi.js';

export class UnknownItemError extends Error {
    constructor(readonly itemType: string) {
        super(`Unknown item type ${itemType}`);
        this.name = 'UnknownItemError';
    }
}

export interface ItemImageResult extends StoredObject {
    key: string;
    /** False when this request paid for an inference. */
    cached: boolean;
    url?: string;
    summary: string;
}

/** Provenance sidecar, the item counterpart of `ArtManifest`. */
export interface ItemArtManifest {
    artVersion: number;
    itemType: string;
    key: string;
    rarity: number;
    model: string;
    prompt: string;
    negativePrompt: string;
    seed: number;
    bytes: number;
    /** The picture's real type: Phoenix answers with a JPEG, stored under the `.png` key. */
    contentType?: string;
    size?: number;
    steps?: number;
    guidance?: number | null;
    generatedAt: string;
}

/** Where the Pulse Armory's painted pictures are: assets/items beside src and dist. */
export const ITEM_ASSETS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'items');

/**
 * An item's picture shipped with the service, or null when it has none. The Pulse Armory's 123
 * pictures were painted and approved before the items existed (docs/plan-pulse-armory.md), so
 * each is served as it is, under its key, and no model ever paints one. Read per request rather
 * than held in memory: they are 2 MB together and a picture is cached for a year downstream.
 */
export const bundledItemArt = async (
    item: ItemDefinition,
    read: (file: string) => Promise<Buffer> = (file) => readFile(join(ITEM_ASSETS_DIR, file)),
): Promise<StoredObject | null> => {
    if (!hasBundledArt(item)) return null;
    try {
        return { bytes: await read(`${item.key}.webp`), contentType: 'image/webp' };
    } catch {
        return null;
    }
};

/** Per-store, for the reason `pipeline.ts` documents: two stores asked for the same item are
 *  two separate generations, and a global map would hand the second caller a promise that
 *  writes somewhere it cannot read. */
const inFlightByStore = new WeakMap<object, Map<string, Promise<ItemImageResult>>>();

const inFlightFor = (store: object): Map<string, Promise<ItemImageResult>> => {
    let map = inFlightByStore.get(store);
    if (!map) {
        map = new Map();
        inFlightByStore.set(store, map);
    }
    return map;
};

export const getOrCreateItemImage = async (
    deps: PipelineDeps,
    itemType: string,
): Promise<ItemImageResult> => {
    const item = findItem(itemType);
    if (!item) throw new UnknownItemError(itemType);

    const key = itemImageKey(item.itemType);

    // A bundled picture first, ahead of the store, so a painting generated before it shipped
    // never stands in for it. Answered directly: the store holds nothing at this key to send
    // a caller to.
    const bundled = await bundledItemArt(item);
    if (bundled) return { ...bundled, key, cached: true, summary: summariseItem(item) };

    // In flight first, then the store, as for pets (pipeline.ts): a request arriving while a
    // generation is being written waits for it rather than reading a half-written object.
    const inFlight = inFlightFor(deps.store);
    const pending = inFlight.get(key);
    if (pending) return pending;

    const work = (async () => {
        const cached = await deps.store.get(key);
        if (cached) return describe(deps, key, cached, true, item);
        return generateAndStore(deps, key, item);
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, work);
    return work;
};

const generateAndStore = async (
    deps: PipelineDeps,
    key: string,
    item: ItemDefinition,
): Promise<ItemImageResult> => {
    const spec = buildItemPrompt(item);
    const generate = deps.generate ?? generateImage;
    const gate = gateFor(deps);

    const call = (): Promise<Buffer> => {
        gate.check();
        return generate(deps.config, spec);
    };
    let bytes: Buffer;
    try {
        bytes = deps.limiter ? await deps.limiter.run(call) : await call();
    } catch (error) {
        gate.record(error);
        gate.check();
        throw error;
    }
    // The bytes decide the type, not the key: Phoenix answers with a JPEG. Bytes that are no
    // picture at all are an upstream failure, and nothing is stored.
    const contentType = sniffImageType(bytes);
    if (!contentType) {
        throw new WorkersAiError(`Workers AI returned ${bytes.length} bytes that are not a picture`, { retryable: true });
    }
    const object: StoredObject = { bytes, contentType };

    const manifest: ItemArtManifest = {
        artVersion: ITEM_ART_VERSION,
        itemType: item.itemType,
        key: item.key,
        rarity: item.rarity,
        model: deps.config.model,
        prompt: spec.prompt,
        negativePrompt: spec.negativePrompt,
        seed: spec.seed,
        bytes: bytes.length,
        contentType,
        size: deps.config.size,
        steps: deps.config.steps,
        guidance: deps.config.guidance ?? null,
        generatedAt: (deps.now?.() ?? new Date()).toISOString(),
    };

    // Image first, manifest second: a manifest with no image is a cache miss forever, while
    // an image with no manifest still serves and only loses provenance.
    const stored = (await deps.store.put(key, object)) ?? object;
    if (stored !== object) return describe(deps, key, stored, true, item);
    await deps.store.put(itemManifestKey(item.itemType), {
        bytes: Buffer.from(JSON.stringify(manifest, null, 2)),
        contentType: 'application/json; charset=utf-8',
    });

    return describe(deps, key, object, false, item);
};

const describe = (
    deps: PipelineDeps,
    key: string,
    object: StoredObject,
    cached: boolean,
    item: ItemDefinition,
): ItemImageResult => {
    const url = deps.store.publicUrl?.(key);
    return { ...object, key, cached, summary: summariseItem(item), ...(url ? { url } : {}) };
};
