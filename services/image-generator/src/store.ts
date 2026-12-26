/**
 * Immutable image storage.
 *
 * The key is derived from a pet's *art identity* — (dna, rarity, speciesId) —
 * and deliberately NOT from the prompt, the model, or the seed. Keying on the
 * prompt would mean any wording tweak in prompt.ts produces a new key, a cache
 * miss, and a fresh image for a pet that is already minted and already owned.
 * Keying on identity means an existing pet keeps its art no matter how the
 * prompt table later evolves.
 *
 * Regenerating art for existing pets is therefore an explicit, versioned
 * decision: bump ART_VERSION. Old versions stay readable, so a regeneration can
 * be rolled back by pointing the version constant back at the previous value.
 *
 * Two pets with identical dna, rarity, and species look identical by
 * construction, so they share a key and the image is generated once for both.
 */

import { createHash, randomBytes } from 'node:crypto';
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { COMPOSE_VERSION, type ComposeSpec } from './compose.js';
import type { PetArtInput } from './traits.js';
import { clampRarity } from './traits.js';

/**
 * Art generation epoch. Bump ONLY to deliberately regenerate every pet's image
 * (a prompt overhaul, a model migration whose output is clearly better). Every
 * pet gets new art on the next request after a bump, and every owner sees their
 * pet change, so this is a product decision and not a refactor.
 *
 * 2: pets painted alone, as babies, on a flat ground that is cut away, so the art is a
 * transparent picture that can stand in a battle and be rigged (docs/plan-pet-rigs.md). Clients
 * ask for it under `?v=2`, because version 1 was served as immutable for a year under the same
 * address and a browser that has it cached would never ask again.
 *
 * 3: the same cut-out pictures, but young animals with natural proportions rather than babies
 * (prompt.ts), since the baby pictures read as nursery art. Clients ask for it under `?v=3`.
 *
 * 4: version 1's style again (bold outlines, glowing eyes, the element's mood, a finish by
 * rarity), which 2 and 3 had lost, kept with what they added: the cut-out and fifteen animals
 * per body. It first asked for pets facing right, then facing left, and its cut-out thresholds
 * changed, all under the same number, so a version 4 picture may be either. Clients asked for
 * it under `?v=4`.
 *
 * 5: pets face left, and the service makes sure of it: the facing clause leads the prompt,
 * Phoenix is sent a guidance of about 6, and a cut-out whose silhouette faces right is mirrored
 * before it is stored (cutout.ts). The cut-out keeps white and pale pets and the detached parts
 * the prompt asks for, phrases the safety filter refused are reworded, and a refused prompt is
 * retried with plainer rungs (prompt.ts). Clients ask for it under `?v=5`, which is
 * `PET_ART_VERSION` in `@shared/core`; a test there reads this constant and fails if the two
 * disagree, and artVersionGuard.test.ts fails when what decides a pet's look changes without a
 * bump.
 *
 * 6: the same paintings with what the model paints under a pet taken away: the oval of floor its
 * feet stand on, and white ground shut in between its legs (floor.ts). The prompt is unchanged, so
 * a pet already painted at version 5 is carried forward, cleaned again, rather than painted anew
 * (`CARRIED_FROM_VERSION`). Clients ask for it under `?v=6`.
 *
 * 7: every pet has a persona and a signature feature (traits.ts, prompt.ts), so pets are sweet,
 * formidable, unsettling, regal, wild, mechanical, mischievous or ancient rather than one cute
 * collectible in a hundred and twenty animal costumes. It paints pets differently, so nothing is
 * carried forward: every pet is painted anew. Clients ask for it under `?v=7`.
 *
 * 8: twenty-one animals replaced by sea creatures and insects, each in the slot of the one it
 * replaced (`ANIMALS_REPLACED_AT` in traits.ts), so a pet in such a slot is now another animal and
 * is painted anew. Every other pet is painted as at version 7, so its version 7 picture is
 * carried forward as it is (`CARRIED_FROM_VERSION`). Clients ask for it under `?v=8`.
 *
 * 9: EVM pets are the 3.0 contracts' pets, and they are no longer painted: each one's picture is
 * composed from its species' pose sheet, its element's background and its current tier's painted
 * frame (compose.ts, keyed by `composedImageKey` below). Solana pets are painted exactly as at
 * version 8, so their version 8 pictures are carried forward as they are. Clients ask for it under
 * `?v=9`.
 */
export const ART_VERSION = 9;

/**
 * The earlier version whose stored pictures this one reuses: a pet with a picture there but none
 * here has that picture cleaned by this version's cut-out steps and stored here, with nothing
 * painted (pipeline.ts). Only for a version that paints a pet as the earlier one did, or changes
 * only what is done with a painting afterwards; null when a version paints pets differently. A
 * pet whose slot holds another animal since then is never carried (`animalChangedSince`).
 */
export const CARRIED_FROM_VERSION: number | null = 8;

/**
 * The version each carrying version carried from, as `CARRIED_FROM_VERSION` read when it shipped:
 * 6 from 5, 8 from 7 and 9 from 8. A carry walks back through these, so a pet last painted at 7
 * and never asked for under 8 is carried on to 9 rather than painted anew. It stops at 7, which
 * painted every pet anew.
 */
export const CARRIED_BEFORE: Readonly<Record<number, number>> = { 6: 5, 8: 7, 9: 8 };

export interface StoredObject {
    bytes: Buffer;
    contentType: string;
}

export interface PutOptions {
    /**
     * A record a later write replaces: an uncut painting waiting to be painted again, or the note
     * that a pet's prompt was refused. Everything else is art, written once and served for a
     * year, and a second write to its key keeps the first.
     */
    replace?: boolean;
}

/** Minimal storage contract. Deliberately narrow so filesystem, R2, and a
 *  later IPFS pin are interchangeable. Implementations must treat a written key
 *  as immutable unless the write says `replace`, and must never let a reader see
 *  half of a write. */
export interface ImageStore {
    /** Null on miss. Must not throw for a missing key. */
    get(key: string): Promise<StoredObject | null>;
    /**
     * Write once. When the key already holds an object (another instance got there first), the
     * existing one is kept and returned, so every caller serves the same picture; nothing (void)
     * means the given object is what is stored.
     */
    put(key: string, object: StoredObject, options?: PutOptions): Promise<StoredObject | void>;
    /** Whether a key holds an object, without downloading it. Optional: callers fall back to get. */
    has?(key: string): Promise<boolean>;
    /** Publicly reachable URL, when the backing store has one. */
    publicUrl?(key: string): string | undefined;
}

/** Stable digest of the inputs that fully determine a pet's appearance, at an art version. */
export const petArtDigestAt = ({ dna, rarity, speciesId }: PetArtInput, version: number): string =>
    createHash('sha256')
        .update(`v${version}|${dna.toString()}|${clampRarity(rarity)}|${speciesId ?? 'dna'}`)
        .digest('hex')
        .slice(0, 32);

export const petArtDigest = (input: PetArtInput): string => petArtDigestAt(input, ART_VERSION);

/** A pet's picture at an art version; `petImageKey` is the current one's. */
export const petImageKeyAt = (input: PetArtInput, version: number): string =>
    `art/v${version}/${petArtDigestAt(input, version)}.png`;

export const petImageKey = (input: PetArtInput): string => petImageKeyAt(input, ART_VERSION);

/** Sidecar recording what produced an image: provenance for a pet whose art
 *  cannot be re-derived from the prompt alone once a model version moves on. */
export const petManifestKeyAt = (input: PetArtInput, version: number): string =>
    `art/v${version}/${petArtDigestAt(input, version)}.json`;

export const petManifestKey = (input: PetArtInput): string => petManifestKeyAt(input, ART_VERSION);

/**
 * Where a painting the cut-out could not read is kept, apart from the pet's art. It is served
 * for a short while with a header saying so, and painted again after a back-off (pipeline.ts);
 * under the art's own key it would be served for a year and never retried. The extension is the
 * bytes' real type, since Phoenix answers with a JPEG.
 */
export const petUncutImageKey = (input: PetArtInput, contentType: string): string =>
    `art/v${ART_VERSION}/${petArtDigest(input)}.uncut.${contentType === 'image/jpeg' ? 'jpg' : 'png'}`;

/** The uncut painting's manifest, which names its image key and when it was painted. */
export const petUncutManifestKey = (input: PetArtInput): string =>
    `art/v${ART_VERSION}/${petArtDigest(input)}.uncut.json`;

/** The note that every rung of a pet's prompt was refused, and when, so the pet is not asked for
 *  again on every view until the back-off has passed. */
export const petFailedKey = (input: PetArtInput): string =>
    `art/v${ART_VERSION}/${petArtDigest(input)}.failed.json`;

/**
 * A 3.0 pet's composed picture (compose.ts), keyed by everything it is made of rather than by the
 * pet: two pets that compose alike share one picture, and a pet that trains up a tier moves to a
 * new key, so the picture it had stays valid for anyone still holding its address.
 */
export const composedImageKey = (spec: ComposeSpec): string => {
    const digest = createHash('sha256')
        .update([spec.species, spec.pose, spec.element, spec.tier, spec.spark, spec.sparkleSeed, spec.bornFable ? 1 : 0].join('|'))
        .digest('hex')
        .slice(0, 32);
    return `nft/c${COMPOSE_VERSION}/${digest}.png`;
};

/**
 * Item art keys.
 *
 * Keyed on the token id alone, not a digest of appearance inputs. A pet's key is a digest
 * because its art is a function of DNA and two pets with identical DNA should share one
 * image; an item's token id *is* its type, so the id already is the identity and a digest
 * would only obscure which object a key belongs to when reading a bucket listing.
 *
 * Items keep an epoch of their own. They used to share the pets', but pet art version 2
 * changed only how pets are painted (prompt.ts), and regenerating every item's icon for that
 * would have changed art nobody asked to change.
 */
export const ITEM_ART_VERSION = 1;

export const itemImageKey = (itemType: string): string => `art/v${ITEM_ART_VERSION}/item-${itemType}.png`;

export const itemManifestKey = (itemType: string): string => `art/v${ITEM_ART_VERSION}/item-${itemType}.json`;

export interface ArtManifest {
    artVersion: number;
    dna: string;
    rarity: number;
    speciesId: number | null;
    traits: Record<string, number>;
    model: string;
    prompt: string;
    negativePrompt: string;
    /** The seed actually sent: the DNA's seed plus `attempt`. */
    seed: number;
    bytes: number;
    /** Version 2 on: whether the pet was cut out of its ground (cutout.ts), or kept as painted
     *  because the cut-out could not read the picture. Absent on version 1 paintings. */
    cutOut?: boolean;
    /** Version 5 on: what the model was sent besides the prompt. */
    size?: number;
    steps?: number;
    guidance?: number | null;
    /** Version 5 on: the rung of the prompt that was painted (prompt.ts, PROMPT_RUNGS), above 0
     *  when the safety filter refused the fuller prompts. */
    rung?: number;
    /** Version 5 on: 0 for the first painting, 1 when the first could not be cut out. */
    attempt?: number;
    /** Version 5 on: which way the cut-out's silhouette faced, and whether it was mirrored so the
     *  stored picture faces left. */
    facing?: string;
    mirrored?: boolean;
    /** Version 6 on: pixels of floor taken from under the feet, and of white ground from between
     *  the legs (floor.ts). */
    floor?: number;
    ground?: number;
    /** Version 6 on: the version whose stored picture was cleaned again to make this one, when it
     *  was carried forward rather than painted (CARRIED_FROM_VERSION). */
    carriedFrom?: number;
    /** Uncut manifests only: where the painting is, and its real type. */
    imageKey?: string;
    contentType?: string;
    generatedAt: string;
}

export const encodeManifest = (manifest: ArtManifest): StoredObject => ({
    bytes: Buffer.from(JSON.stringify(manifest, null, 2)),
    contentType: 'application/json',
});

/** In-memory store. Used by tests, and the sane default for `pnpm generate`
 *  where nothing should persist. */
export class MemoryImageStore implements ImageStore {
    private readonly objects = new Map<string, StoredObject>();

    async get(key: string): Promise<StoredObject | null> {
        return this.objects.get(key) ?? null;
    }

    async put(key: string, object: StoredObject, options: PutOptions = {}): Promise<StoredObject> {
        const existing = this.objects.get(key);
        if (existing && !options.replace) return existing;
        this.objects.set(key, object);
        return object;
    }

    get size(): number {
        return this.objects.size;
    }
}

const CONTENT_TYPES: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.json': 'application/json',
};

/** A picture's type from its first bytes, which is what it really is whatever its key says:
 *  Phoenix answers with a JPEG, and item art has been stored under a `.png` key. */
export const sniffImageType = (bytes: Buffer): 'image/png' | 'image/jpeg' | undefined => {
    if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        return 'image/png';
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    return undefined;
};

/** Filesystem store for local development. Not for production: instances do not
 *  share a disk, so each one would generate its own copy of every pet. */
/** Waits between tries at removing a temporary file, in milliseconds: about three seconds in all. */
const REMOVE_WAITS_MS = [50, 150, 300, 600, 900, 1200];

/**
 * Removes a file, trying again for a few seconds while it will not go. On Windows a hard link
 * cannot be removed while the file it shares is open under its other name, and a picture just
 * moved into place is read at once (by the request that asked for it, and by antivirus software
 * looking at a new file), so a single try failed and left a `.tmp` beside every picture. `put`
 * does not wait for it: the picture is already in place, and a reply need not wait for the tidying.
 */
export const removeSoon = async (
    path: string,
    remove: (path: string) => Promise<void> = unlink,
    waits: readonly number[] = REMOVE_WAITS_MS,
): Promise<boolean> => {
    for (let attempt = 0; ; attempt++) {
        try {
            await remove(path);
            return true;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
            if (attempt >= waits.length) {
                console.warn(`could not remove ${path}: ${(error as Error).message}`);
                return false;
            }
        }
        await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
    }
};

export class FilesystemImageStore implements ImageStore {
    constructor(private readonly root: string) {}

    private path(key: string): string {
        const root = resolve(this.root);
        const full = resolve(join(root, key));

        // Keys are internally generated, but this is the one place a key reaches
        // the filesystem, so it is worth guarding properly. Compared via relative()
        // rather than startsWith(root): a bare prefix test passes for sibling
        // directories that merely share a name prefix, so a root of ".../art"
        // would happily accept "../artifacts/x.png".
        const rel = relative(root, full);
        if (rel.startsWith('..') || isAbsolute(rel)) {
            throw new Error(`Refusing to resolve key outside the store root: ${key}`);
        }
        return full;
    }

    async get(key: string): Promise<StoredObject | null> {
        try {
            const bytes = await readFile(this.path(key));
            // The disk keeps no content type, so the bytes say what a picture is.
            return { bytes, contentType: contentTypeFor(key, bytes) };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
            throw error;
        }
    }

    /**
     * Written under a temporary name in the same directory, then moved into place, so a reader
     * sees the whole file or none of it: written in place, a request arriving mid-write read a
     * torn picture and, the key being present, served it as a permanent hit. A write-once key is
     * moved with a hard link, which fails when the key exists, so the first writer's picture is
     * kept; a replaceable record is renamed over the old one.
     */
    async put(key: string, object: StoredObject, options: PutOptions = {}): Promise<StoredObject> {
        const path = this.path(key);
        await mkdir(dirname(path), { recursive: true });
        const temporary = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
        await writeFile(temporary, object.bytes);

        if (options.replace) {
            await rename(temporary, path);
            return object;
        }
        try {
            await link(temporary, path);
            return object;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
                return (await this.get(key)) ?? object;
            }
            throw error;
        } finally {
            // One try now, which almost always works; while the file is held open, the tries
            // after it go on in the background.
            await unlink(temporary).catch(() => void removeSoon(temporary));
        }
    }
}

export const contentTypeFor = (key: string, bytes?: Buffer): string => {
    const sniffed = bytes ? sniffImageType(bytes) : undefined;
    if (sniffed) return sniffed;
    const dot = key.lastIndexOf('.');
    return (dot === -1 ? undefined : CONTENT_TYPES[key.slice(dot)]) ?? 'application/octet-stream';
};
