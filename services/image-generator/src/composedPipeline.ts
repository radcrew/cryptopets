/**
 * The 3.0 pets' picture path: compose once, store, serve. Composing costs no inference, so there
 * is no quota, refusal or cut-out to remember (pipeline.ts holds those for painted art); what is
 * kept is the composed bytes, under a key made of everything the picture depends on, so a pet
 * that trains up a tier asks for a new key and gets a new picture while the old one stays valid
 * for anyone still holding it.
 *
 * In-flight requests for one key share one composition, the same way pipeline.ts shares a
 * generation, so a marketplace crawling a collection does not compose a picture twice at once.
 */

import { composeNftPicture, type ComposeSpec } from './compose.js';
import type { OnChainPet } from './chain.js';
import type { PoseSource } from './poses.js';
import type { PetProgress, ProgressReader } from './progress.js';
import type { Limiter } from './retry.js';
import { composedImageKey, type ImageStore, type StoredObject } from './store.js';
import { clampTier, deriveComposedTraits, type ComposedTraits } from './traits.js';

export interface CompositionDeps {
    /** Where pose sheets are read; without one, 3.0 pets have no picture. */
    poses?: PoseSource;
    /** Where a pet's progress is read; without one, the frame shows the birth tier. */
    progress?: ProgressReader;
    /** Bounds simultaneous compositions, each a second or two of image work. */
    limiter?: Limiter;
    /** Injected for tests. */
    compose?: typeof composeNftPicture;
}

/** The picture cannot be made: its species has no pose sheet here, or none are configured. */
export class ArtUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ArtUnavailableError';
    }
}

/** The tiers whose picture places sparkles by the pet's DNA, so only theirs depend on it. */
const SPARKLING_FROM = 5;

export interface ComposedPet {
    traits: ComposedTraits;
    /** 1-7: from the backend when it knows, otherwise the tier the birth genes give. */
    currentTier: number;
    birthTier: number;
    bornFable: boolean;
    spec: ComposeSpec;
}

/** What a 3.0 pet's picture and metadata are made from, or null when its species has no art. */
export const composedPetFor = (pet: OnChainPet, progress: PetProgress | null): ComposedPet | null => {
    if (pet.speciesId === undefined) return null;
    const traits = deriveComposedTraits(pet.dna, pet.speciesId);
    if (!traits) return null;
    const currentTier = clampTier(progress?.tier ?? traits.birthTier);
    const birthTier = clampTier(pet.rarity);
    const bornFable = birthTier === 7;
    return {
        traits,
        currentTier,
        birthTier,
        bornFable,
        spec: {
            species: traits.species,
            pose: traits.pose,
            element: traits.element,
            tier: currentTier,
            spark: traits.spark,
            sparkleSeed: currentTier >= SPARKLING_FROM ? Number(pet.dna % 2147483646n) : 0,
            bornFable,
        },
    };
};

export interface ComposedImageResult extends StoredObject {
    key: string;
    /** False when this request composed the picture. */
    cached: boolean;
    url?: string;
}

const inFlightByStore = new WeakMap<ImageStore, Map<string, Promise<ComposedImageResult>>>();

const inFlightFor = (store: ImageStore): Map<string, Promise<ComposedImageResult>> => {
    let map = inFlightByStore.get(store);
    if (!map) {
        map = new Map();
        inFlightByStore.set(store, map);
    }
    return map;
};

export const getOrCreateComposedImage = (
    deps: { store: ImageStore; composition: CompositionDeps },
    spec: ComposeSpec,
): Promise<ComposedImageResult> => {
    const key = composedImageKey(spec);
    const inFlight = inFlightFor(deps.store);
    const pending = inFlight.get(key);
    if (pending) return pending;
    const work = resolveComposed(deps, spec, key).finally(() => inFlight.delete(key));
    inFlight.set(key, work);
    return work;
};

const described = (store: ImageStore, key: string, object: StoredObject, cached: boolean): ComposedImageResult => {
    const url = store.publicUrl?.(key);
    return { ...object, key, cached, ...(url ? { url } : {}) };
};

const resolveComposed = async (
    deps: { store: ImageStore; composition: CompositionDeps },
    spec: ComposeSpec,
    key: string,
): Promise<ComposedImageResult> => {
    const { store, composition } = deps;
    if (store.has && store.publicUrl?.(key)) {
        if (await store.has(key)) return described(store, key, { bytes: Buffer.alloc(0), contentType: 'image/png' }, true);
    } else {
        const stored = await store.get(key);
        if (stored) return described(store, key, stored, true);
    }

    if (!composition.poses) throw new ArtUnavailableError('No pose sheets are configured (POSE_SHEETS_DIR or POSE_SHEETS_URL)');
    const pose = await composition.poses.read(spec.species, spec.pose);
    if (!pose) throw new ArtUnavailableError(`No ${spec.pose} pose for ${spec.species}`);

    const compose = composition.compose ?? composeNftPicture;
    const run = (): Promise<Buffer> => compose(spec, { pose });
    const bytes = await (composition.limiter ? composition.limiter.run(run) : run());
    const object: StoredObject = { bytes, contentType: 'image/png' };
    // Write once: another instance composing the same key first wrote the same picture.
    const kept = (await store.put(key, object)) ?? object;
    return described(store, key, kept, false);
};
