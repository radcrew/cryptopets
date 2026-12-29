/**
 * The generate-once path: cache lookup, then Workers AI on a miss, then an
 * immutable write. Every consumer (CLI, HTTP) goes through here so no code path
 * can accidentally regenerate art for an existing pet.
 *
 * In-flight requests for the same pet are collapsed into one lookup and at most
 * one generation, and the in-flight map is consulted before the store, so a
 * request arriving while a generation is being written waits for it rather than
 * reading the store mid-write. Without the collapse, a pet's page loading in two
 * tabs bills two inferences and races two writers to the same key. The dedupe is
 * per process: with several instances behind a load balancer a simultaneous
 * first-ever request for the same pet can still generate twice, and the store's
 * write-once put (store.ts) keeps the first picture, which every instance then
 * serves.
 *
 * What a failure leaves behind is decided here, because each kind needs a
 * different memory, and with none every view of the pet bought the failure again:
 *
 * - **Bytes that are no picture** (empty, an HTML error page, a truncated JPEG)
 *   fail the generation as a retryable upstream error and nothing is stored.
 *   They used to be stored as the pet's art for a year.
 * - **A picture the cut-out cannot read** is painted once more with the next
 *   seed. If that fails too, the painting is kept apart from the art
 *   (`petUncutImageKey`), served for a short while with a header saying so, and
 *   painted again after `UNCUT_RETRY_MS`.
 * - **A prompt the safety filter refuses** is retried with plainer rungs of the
 *   same prompt (prompt.ts). If every rung is refused, a note is stored
 *   (`petFailedKey`) and the pet is answered at once, so the client shows its
 *   emoji, until `REFUSED_RETRY_MS` has passed.
 * - **A quota or configuration failure** concerns every pet, so it goes to the
 *   shared gate (generationGate.ts).
 */

import { PNG } from 'pngjs';

import type { WorkersAiConfig } from './config.js';
import { cutOutPet, CutoutError, decodePicture, PictureDecodeError, type Facing } from './cutout.js';
import { cleanUnderneath } from './floor.js';
import { gateFor, type GenerationGate } from './generationGate.js';
import { buildPetPrompt, PROMPT_RUNGS, summarisePet, type PetPromptSpec } from './prompt.js';
import type { Limiter } from './retry.js';
import type { ArtManifest, ImageStore, StoredObject } from './store.js';
import {
    ART_VERSION,
    CARRIED_BEFORE,
    CARRIED_FROM_VERSION,
    encodeManifest,
    petFailedKey,
    petImageKey,
    petImageKeyAt,
    petManifestKey,
    petManifestKeyAt,
    petUncutImageKey,
    petUncutManifestKey,
    sniffImageType,
} from './store.js';
import { animalChangedSince, derivePetVisualTraits, type PetArtInput, type PetVisualTraits } from './traits.js';
import { generateImage, WorkersAiError } from './workersAi.js';

export interface PipelineDeps {
    config: WorkersAiConfig;
    store: ImageStore;
    /** Injected for tests; defaults to the real Workers AI call. */
    generate?: typeof generateImage;
    now?: () => Date;
    /** Bounds simultaneous generations. Without one, a marketplace crawling a
     *  collection's images turns into N concurrent Workers AI calls. */
    limiter?: Limiter;
    /** The service's memory of quota and configuration failures. One per store when
     *  absent; buildDeps passes one so pets and items share it. */
    gate?: GenerationGate;
    /** How long an uncut painting is served before the pet is painted again. */
    uncutRetryMs?: number;
    /** How long a pet whose every prompt was refused is left alone. */
    refusedRetryMs?: number;
    /** The earlier version whose pictures are carried forward; `CARRIED_FROM_VERSION` unless set,
     *  which only tests do, so the carrying is tested whatever the current version says. */
    carryFrom?: number | null;
}

export interface PetImageResult extends StoredObject {
    key: string;
    /** False when this request paid for an inference. */
    cached: boolean;
    /** Set when the store exposes a public URL for the key. The bytes may then be
     *  empty, because a hit with a public URL is only ever redirected to. */
    url?: string;
    /** One-line description of the pet, for metadata and logs. */
    summary: string;
    /** False when the bytes are a painting the cut-out could not read: served for a
     *  short while, then painted again. */
    cutOut: boolean;
    /** The earlier art version these bytes are from, when this version's picture cannot be painted
     *  yet (generation is paused) and the pet's last picture stands in: served for a short while,
     *  never stored as this version's. */
    staleFrom?: number;
}

/** Every rung of the pet's prompt was refused; the pet is left alone for a while. */
export class ArtRefusedError extends Error {
    constructor(readonly retryAfterMs: number) {
        super('The model refused every version of this pet\'s prompt');
        this.name = 'ArtRefusedError';
    }
}

/** Paintings per prompt before an uncut one is kept: the first, and one more seed. */
const CUTOUT_ATTEMPTS = 2;
export const UNCUT_RETRY_MS = 6 * 60 * 60 * 1000;
export const REFUSED_RETRY_MS = 12 * 60 * 60 * 1000;

interface FailedRecord {
    artVersion: number;
    dna: string;
    reason: 'refused';
    rungs: number;
    failedAt: string;
}

/**
 * In-flight work, scoped per store rather than held in one module-level map. The
 * key alone does not identify the work: two stores asked for the same pet are two
 * separate generations, and a global map would hand the second caller a promise
 * that writes somewhere it cannot read. Production runs a single store, but tests
 * build many, and a WeakMap costs nothing to get right.
 */
const inFlightByStore = new WeakMap<ImageStore, Map<string, Promise<PetImageResult>>>();

const inFlightFor = (store: ImageStore): Map<string, Promise<PetImageResult>> => {
    let map = inFlightByStore.get(store);
    if (!map) {
        map = new Map();
        inFlightByStore.set(store, map);
    }
    return map;
};

export const getOrCreatePetImage = (deps: PipelineDeps, input: PetArtInput): Promise<PetImageResult> => {
    const key = petImageKey(input);
    const inFlight = inFlightFor(deps.store);
    const pending = inFlight.get(key);
    if (pending) return pending;

    const work = resolvePetImage(deps, input, key).finally(() => inFlight.delete(key));
    inFlight.set(key, work);
    return work;
};

const nowMs = (deps: PipelineDeps): number => (deps.now?.() ?? new Date()).getTime();

const readJson = async <T>(store: ImageStore, key: string): Promise<T | null> => {
    const object = await store.get(key);
    if (!object) return null;
    try {
        return JSON.parse(object.bytes.toString('utf8')) as T;
    } catch {
        return null;
    }
};

interface Uncut {
    manifest: ArtManifest;
    object: StoredObject;
}

const readUncut = async (store: ImageStore, input: PetArtInput): Promise<Uncut | null> => {
    const manifest = await readJson<ArtManifest>(store, petUncutManifestKey(input));
    if (!manifest?.imageKey) return null;
    const object = await store.get(manifest.imageKey);
    return object ? { manifest, object } : null;
};

/** With a public bucket a hit is redirected to, so only its existence is needed. */
const readArt = async (deps: PipelineDeps, key: string): Promise<StoredObject | null> => {
    if (deps.store.has && deps.store.publicUrl?.(key)) {
        return (await deps.store.has(key)) ? { bytes: Buffer.alloc(0), contentType: 'image/png' } : null;
    }
    return deps.store.get(key);
};

const resolvePetImage = async (deps: PipelineDeps, input: PetArtInput, key: string): Promise<PetImageResult> => {
    const art = await readArt(deps, key);
    if (art) return describe(deps, key, art, true, input);

    const carried = await carryForward(deps, input, key);
    if (carried) return carried;

    const failed = await readJson<FailedRecord>(deps.store, petFailedKey(input));
    if (failed) {
        const left = Date.parse(failed.failedAt) + (deps.refusedRetryMs ?? REFUSED_RETRY_MS) - nowMs(deps);
        if (left > 0) throw new ArtRefusedError(left);
    }

    const uncut = await readUncut(deps.store, input);
    if (uncut && Date.parse(uncut.manifest.generatedAt) + (deps.uncutRetryMs ?? UNCUT_RETRY_MS) > nowMs(deps)) {
        return describeUncut(uncut, true, input);
    }

    // A stale uncut painting still beats no picture while generation is paused, and so does the
    // pet's picture from an earlier version: a new look reaches a whole roster over days at a
    // free allowance of some thirty pictures a day, and meanwhile a pet keeps the look it had
    // rather than falling back to its emoji.
    try {
        gateFor(deps).check();
    } catch (error) {
        if (uncut) return describeUncut(uncut, true, input);
        const earlier = await readEarlier(deps, input);
        if (earlier) return earlier;
        throw error;
    }
    return generateAndStore(deps, key, input);
};

/** The oldest art version whose picture can stand in for this one: version 2 was the first cut
 *  out of its ground, which a battle needs. */
const EARLIEST_STAND_IN = 2;

/** The pet's newest picture from an earlier version, to stand in while this version's cannot be
 *  painted; null when it has none, or only pictures from before its slot held its animal. */
const readEarlier = async (deps: PipelineDeps, input: PetArtInput): Promise<PetImageResult | null> => {
    const traits = derivePetVisualTraits(input);
    for (let version = ART_VERSION - 1; version >= EARLIEST_STAND_IN; version--) {
        if (animalChangedSince(traits, version)) return null;
        const key = petImageKeyAt(input, version);
        const object = await deps.store.get(key);
        if (!object) continue;
        return {
            ...object,
            key,
            cached: true,
            cutOut: true,
            staleFrom: version,
            summary: summarisePet(traits),
        };
    }
    return null;
};

/**
 * A pet painted at `CARRIED_FROM_VERSION`, or at a version that one carried from (`CARRIED_BEFORE`),
 * and not yet at this version: its stored picture, stored
 * as this version's with nothing painted, so a version that paints pets as the earlier one did, or
 * changes only what is done with a painting, costs no generation for pets already painted. A
 * picture cleaned before (its manifest records what the cleaning took, from version 6 on) is
 * stored as it is; an older one is cleaned by this version's cut-out steps first (floor.ts). Null
 * when there is nothing to carry: no earlier version named, a pet whose slot holds another animal
 * since then, no picture there, or bytes there that are not a picture.
 */
const carryForward = async (deps: PipelineDeps, input: PetArtInput, key: string): Promise<PetImageResult | null> => {
    const newest = deps.carryFrom === undefined ? CARRIED_FROM_VERSION : deps.carryFrom;
    if (newest === null) return null;
    const traits = derivePetVisualTraits(input);
    // The newest picture along the chain of versions that each carried from the one before, so
    // a pet last painted two such versions back is carried rather than painted anew.
    let from: number | undefined = newest;
    let earlier: StoredObject | null = null;
    for (; from !== undefined; from = CARRIED_BEFORE[from]) {
        if (animalChangedSince(traits, from)) return null;
        earlier = await deps.store.get(petImageKeyAt(input, from));
        if (earlier) break;
    }
    if (!earlier || from === undefined) return null;
    let picture: ReturnType<typeof decodePicture>;
    try {
        picture = decodePicture(earlier.bytes);
    } catch {
        return null;
    }
    const before = await readJson<ArtManifest>(deps.store, petManifestKeyAt(input, from));
    let underneath: { floor: number; ground: number };
    let object: StoredObject;
    if (before?.floor !== undefined) {
        underneath = { floor: before.floor, ground: before.ground ?? 0 };
        object = { bytes: earlier.bytes, contentType: 'image/png' };
    } else {
        underneath = cleanUnderneath(picture.data, picture.width, picture.height);
        const png = new PNG({ width: picture.width, height: picture.height });
        png.data = Buffer.from(picture.data.buffer, picture.data.byteOffset, picture.data.byteLength);
        object = { bytes: PNG.sync.write(png, { colorType: 6 }), contentType: 'image/png' };
    }
    const stored = (await deps.store.put(key, object)) ?? object;
    if (stored !== object) return describe(deps, key, stored, true, input);

    const manifest: ArtManifest = {
        // What painted it is the earlier manifest's to say; with none, only the pet is known.
        ...(before ?? {
            dna: input.dna.toString(),
            rarity: input.rarity,
            speciesId: input.speciesId ?? null,
            traits: { ...traits },
            model: 'unknown',
            prompt: '',
            negativePrompt: '',
            seed: 0,
            generatedAt: new Date(nowMs(deps)).toISOString(),
        }),
        artVersion: ART_VERSION,
        bytes: object.bytes.length,
        cutOut: true,
        floor: underneath.floor,
        ground: underneath.ground,
        carriedFrom: from,
    };
    await deps.store.put(petManifestKey(input), encodeManifest(manifest));
    return describe(deps, key, object, false, input);
};

interface Painting {
    bytes: Buffer;
    spec: PetPromptSpec;
    rung: number;
    attempt: number;
}

const generateAndStore = async (deps: PipelineDeps, key: string, input: PetArtInput): Promise<PetImageResult> => {
    const traits = derivePetVisualTraits(input);
    const generate = deps.generate ?? generateImage;
    const gate = gateFor(deps);

    // Queued rather than shed when the limiter is full: a caller waiting a few
    // seconds beats telling them their pet has no image. The gate is checked again
    // once a slot frees, so callers queued behind a quota failure are answered then
    // rather than each buying the same 429.
    const paint = async (spec: PetPromptSpec): Promise<Buffer> => {
        const call = (): Promise<Buffer> => {
            gate.check();
            return generate(deps.config, spec);
        };
        return deps.limiter ? deps.limiter.run(call) : call();
    };

    let uncut: Painting | undefined;
    for (let rung = 0; rung < PROMPT_RUNGS; rung++) {
        let refused = false;
        for (let attempt = 0; attempt < CUTOUT_ATTEMPTS && !refused; attempt++) {
            const spec = buildPetPrompt(traits, input.dna, { rung, attempt });
            let painted: Buffer;
            try {
                painted = await paint(spec);
            } catch (error) {
                if (error instanceof WorkersAiError && error.kind === 'refused') {
                    // Logged with the traits, so the table phrase that trips the filter can be found.
                    console.warn(
                        `workers ai refused the prompt for ${summarisePet(traits)} at rung ${rung}:`
                        + ` traits ${JSON.stringify(traits)}`,
                    );
                    refused = true;
                    continue;
                }
                gate.record(error);
                // A painting already in hand is worth keeping when the next call fails.
                if (uncut) return storeUncut(deps, input, traits, uncut);
                gate.check();
                throw error;
            }

            let cut;
            try {
                cut = cutOutPet(painted);
            } catch (error) {
                if (error instanceof PictureDecodeError) {
                    // An error page or a cut-off transfer, never a pet: nothing is stored, and the
                    // next request asks again.
                    throw new WorkersAiError(
                        `Workers AI returned ${painted.length} bytes that are not a whole picture: ${error.message}`,
                        { retryable: true },
                    );
                }
                if (!(error instanceof CutoutError)) throw error;
                uncut = { bytes: painted, spec, rung, attempt };
                continue;
            }
            return storeArt(deps, key, input, traits, { bytes: cut.png, spec, rung, attempt }, cut);
        }
        // The prompt was accepted and only the cut-out failed: a plainer prompt would not help.
        if (uncut) return storeUncut(deps, input, traits, uncut);
    }

    // Every rung was refused. Remembered, so the pet is not asked for on every view.
    const record: FailedRecord = {
        artVersion: ART_VERSION,
        dna: input.dna.toString(),
        reason: 'refused',
        rungs: PROMPT_RUNGS,
        failedAt: new Date(nowMs(deps)).toISOString(),
    };
    await deps.store.put(
        petFailedKey(input),
        { bytes: Buffer.from(JSON.stringify(record, null, 2)), contentType: 'application/json' },
        { replace: true },
    );
    throw new ArtRefusedError(deps.refusedRetryMs ?? REFUSED_RETRY_MS);
};

const manifestFor = (
    deps: PipelineDeps,
    input: PetArtInput,
    traits: PetVisualTraits,
    painting: Painting,
    extra: Partial<ArtManifest>,
): ArtManifest => ({
    artVersion: ART_VERSION,
    dna: input.dna.toString(),
    rarity: input.rarity,
    speciesId: input.speciesId ?? null,
    traits: { ...traits },
    model: deps.config.model,
    prompt: painting.spec.prompt,
    negativePrompt: painting.spec.negativePrompt,
    seed: painting.spec.seed,
    bytes: painting.bytes.length,
    size: deps.config.size,
    steps: deps.config.steps,
    guidance: deps.config.guidance ?? null,
    rung: painting.rung,
    attempt: painting.attempt,
    ...extra,
    generatedAt: new Date(nowMs(deps)).toISOString(),
});

const storeArt = async (
    deps: PipelineDeps,
    key: string,
    input: PetArtInput,
    traits: PetVisualTraits,
    painting: Painting,
    cut: { facing: Facing; mirrored: boolean; floor: number; ground: number },
): Promise<PetImageResult> => {
    const object: StoredObject = { bytes: painting.bytes, contentType: 'image/png' };
    // Image first: a manifest with no image would be a cache miss forever, while
    // an image with no manifest still serves correctly and only loses provenance.
    const stored = (await deps.store.put(key, object)) ?? object;
    if (stored !== object) {
        // Another instance painted this pet first and the store kept its picture. Its manifest
        // is the one that describes what is served, so ours is not written.
        return describe(deps, key, stored, true, input);
    }
    await deps.store.put(
        petManifestKey(input),
        encodeManifest(manifestFor(deps, input, traits, painting, {
            cutOut: true,
            facing: cut.facing,
            mirrored: cut.mirrored,
            floor: cut.floor,
            ground: cut.ground,
        })),
    );
    return describe(deps, key, object, false, input);
};

const storeUncut = async (
    deps: PipelineDeps,
    input: PetArtInput,
    traits: PetVisualTraits,
    painting: Painting,
): Promise<PetImageResult> => {
    const contentType = sniffImageType(painting.bytes) ?? 'image/png';
    const imageKey = petUncutImageKey(input, contentType);
    const object: StoredObject = { bytes: painting.bytes, contentType };
    console.warn(`the cut-out could not read ${summarisePet(traits)}; keeping the painting uncut for now`);
    await deps.store.put(imageKey, object, { replace: true });
    const manifest = manifestFor(deps, input, traits, painting, { cutOut: false, imageKey, contentType });
    await deps.store.put(petUncutManifestKey(input), encodeManifest(manifest), { replace: true });
    return describeUncut({ manifest, object }, false, input);
};

const describe = (
    deps: PipelineDeps,
    key: string,
    object: StoredObject,
    cached: boolean,
    input: PetArtInput,
): PetImageResult => {
    const url = deps.store.publicUrl?.(key);
    return {
        ...object,
        key,
        cached,
        cutOut: true,
        summary: summarisePet(derivePetVisualTraits(input)),
        ...(url ? { url } : {}),
    };
};

/** Never a public URL: the uncut painting is served through the service, with a short
 *  cache lifetime and a header that says what it is. */
const describeUncut = (uncut: Uncut, cached: boolean, input: PetArtInput): PetImageResult => ({
    ...uncut.object,
    key: uncut.manifest.imageKey!,
    cached,
    cutOut: false,
    summary: summarisePet(derivePetVisualTraits(input)),
});
