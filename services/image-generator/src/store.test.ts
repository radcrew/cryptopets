import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    ART_VERSION,
    FilesystemImageStore,
    MemoryImageStore,
    contentTypeFor,
    petArtDigest,
    petArtDigestAt,
    petImageKeyAt,
    petManifestKeyAt,
    petFailedKey,
    petImageKey,
    petManifestKey,
    petUncutImageKey,
    petUncutManifestKey,
    removeSoon,
    sniffImageType,
} from './store.js';
import { paintedPet } from './testing/pictures.js';

const DNA = 79_34_05_61_88_13_42_07n;
const PET = { dna: DNA, rarity: 3 };

/**
 * Golden keys, in the spirit of contracts/test-vectors. The key derivation is the
 * one thing here that must never change by accident: every already-generated
 * image lives at its key, so a different derivation orphans all of them at once
 * and every pet silently gets new art. Nothing else in this service has a blast
 * radius like that.
 *
 * A test that only checks the derivation agrees with itself cannot catch this. If
 * someone folds the prompt, model, or seed into the key, or reorders the fields,
 * or changes the hash, the values below change and this fails.
 *
 * If a change here is deliberate, it is an ART_VERSION bump, not a fixture edit.
 *
 * These are version 9's keys: the bump that composed EVM pets instead of painting them (see
 * ART_VERSION) moved every key on purpose, and older images stay where they were under `art/v1/`
 * to `art/v8/`. Versions 8, 7 and 5 are pinned too: carrying a version forward
 * (CARRIED_FROM_VERSION, as version 9 does from 8, version 8 did from 7 and version 6 did from 5)
 * must find an earlier version's pictures at exactly the keys it stored them under.
 */
const GOLDEN_KEYS = [
    { label: 'evm pet with a species', input: { dna: DNA, rarity: 3, speciesId: 6 }, digest: '035df20e2266a46231bd626c062618ed', v8: '01584d2aab340238cf1b8eec29568d26', v7: '98859e32ac26a7ae659850f9fe357187', v5: '87cca0848a7fd2612024f8b119048a1a' },
    { label: 'pet with no species', input: { dna: DNA, rarity: 3 }, digest: '14f39b6d21d43442fe8cfb6ac12e3f2c', v8: '17b37c17a32310f7da78e7fd36dd260d', v7: 'e7ff7a014d1b47ccb751d8e088e2d911', v5: 'e2563008ae24eaf1e27e8057162027d8' },
    { label: 'rarity 0 clamped to 1', input: { dna: 1n, rarity: 0 }, digest: '3bcaadd8841c8fef40adc11a72bc0f67', v8: 'b71674359b74a4f28faee707cb83aca0', v7: '1c0c2b8147bbca4c2af149e2a210afd7', v5: '2932f451f2fdce06d9cd1c80dc53e3b7' },
] as const;

describe('petArtDigest', () => {
    it.each(GOLDEN_KEYS)('pins the key for $label', ({ input, digest }) => {
        expect(petArtDigest(input)).toBe(digest);
    });

    it.each(GOLDEN_KEYS)("still finds version 8's key for $label, to carry it forward", ({ input, v8 }) => {
        expect(petArtDigestAt(input, 8)).toBe(v8);
        expect(petImageKeyAt(input, 8)).toBe(`art/v8/${v8}.png`);
        expect(petManifestKeyAt(input, 8)).toBe(`art/v8/${v8}.json`);
    });

    it.each(GOLDEN_KEYS)("still finds version 7's key for $label, to carry it forward", ({ input, v7 }) => {
        expect(petArtDigestAt(input, 7)).toBe(v7);
        expect(petImageKeyAt(input, 7)).toBe(`art/v7/${v7}.png`);
        expect(petManifestKeyAt(input, 7)).toBe(`art/v7/${v7}.json`);
    });

    it.each(GOLDEN_KEYS)("still finds version 5's key for $label, to carry it forward", ({ input, v5 }) => {
        expect(petArtDigestAt(input, 5)).toBe(v5);
        expect(petImageKeyAt(input, 5)).toBe(`art/v5/${v5}.png`);
        expect(petManifestKeyAt(input, 5)).toBe(`art/v5/${v5}.json`);
    });

    it('puts the image and its manifest at the same digest', () => {
        expect(petImageKey(GOLDEN_KEYS[0].input)).toBe(`art/v9/${GOLDEN_KEYS[0].digest}.png`);
        expect(petManifestKey(GOLDEN_KEYS[0].input)).toBe(`art/v9/${GOLDEN_KEYS[0].digest}.json`);
    });

    // The prompt is deliberately absent from the key: any wording tweak in
    // prompt.ts would otherwise be a cache miss and brand-new art for a pet
    // somebody already owns.
    it('depends only on identity, so the prompt cannot reach it', () => {
        expect(petArtDigest(PET)).toBe(petArtDigest({ dna: DNA, rarity: 3 }));
    });

    it('separates pets that look different', () => {
        expect(petArtDigest({ dna: DNA, rarity: 4 })).not.toBe(petArtDigest(PET));
        expect(petArtDigest({ dna: DNA + 1n, rarity: 3 })).not.toBe(petArtDigest(PET));
        expect(petArtDigest({ ...PET, speciesId: 2 })).not.toBe(petArtDigest(PET));
    });

    it('treats rarity 0 and rarity 1 as one pet, matching the clamp', () => {
        expect(petArtDigest({ dna: DNA, rarity: 0 })).toBe(petArtDigest({ dna: DNA, rarity: 1 }));
    });

    it('does not collide an explicit speciesId with the DNA fallback', () => {
        // DNA pair 6 is 34, which the body derivation reduces to 34 % 8 = 2. An
        // explicit speciesId of 2 looks identical but must stay a distinct key,
        // because the pet it describes is a different record.
        expect(petArtDigest({ ...PET, speciesId: 2 })).not.toBe(petArtDigest(PET));
    });
});

describe('key layout', () => {
    it('namespaces by art version so a bump cannot overwrite old art', () => {
        expect(petImageKey(PET)).toBe(`art/v${ART_VERSION}/${petArtDigest(PET)}.png`);
        expect(petManifestKey(PET)).toBe(`art/v${ART_VERSION}/${petArtDigest(PET)}.json`);
    });

    // An uncut painting under the art's own key was served for a year and never retried.
    it('keeps an uncut painting and a refusal note apart from the art, at the same digest', () => {
        const digest = petArtDigest(PET);
        expect(petUncutImageKey(PET, 'image/jpeg')).toBe(`art/v${ART_VERSION}/${digest}.uncut.jpg`);
        expect(petUncutImageKey(PET, 'image/png')).toBe(`art/v${ART_VERSION}/${digest}.uncut.png`);
        expect(petUncutManifestKey(PET)).toBe(`art/v${ART_VERSION}/${digest}.uncut.json`);
        expect(petFailedKey(PET)).toBe(`art/v${ART_VERSION}/${digest}.failed.json`);
    });
});

describe('contentTypeFor', () => {
    it('maps the extensions the store writes', () => {
        expect(contentTypeFor('art/v1/abc.png')).toBe('image/png');
        expect(contentTypeFor('art/v1/abc.jpg')).toBe('image/jpeg');
        expect(contentTypeFor('art/v1/abc.json')).toBe('application/json');
        expect(contentTypeFor('noextension')).toBe('application/octet-stream');
    });

    // Item art from Phoenix is a JPEG under a .png key.
    it('believes the bytes over the key when they are a picture', () => {
        expect(contentTypeFor('art/v1/item-1.png', paintedPet(1, 'jpeg'))).toBe('image/jpeg');
        expect(contentTypeFor('art/v1/item-1.png', paintedPet(1, 'png'))).toBe('image/png');
        expect(contentTypeFor('art/v1/abc.json', Buffer.from('{}'))).toBe('application/json');
    });

    it('sniffs only real picture signatures', () => {
        expect(sniffImageType(Buffer.alloc(0))).toBeUndefined();
        expect(sniffImageType(Buffer.from('<html>'))).toBeUndefined();
        expect(sniffImageType(paintedPet(1, 'jpeg'))).toBe('image/jpeg');
    });
});

describe('MemoryImageStore', () => {
    it('round-trips and misses cleanly', async () => {
        const store = new MemoryImageStore();
        expect(await store.get('missing')).toBeNull();

        await store.put('k.png', { bytes: Buffer.from('x'), contentType: 'image/png' });
        expect((await store.get('k.png'))?.bytes.toString()).toBe('x');
    });

    it('keeps the first write to a key, and returns it, unless the write says replace', async () => {
        const store = new MemoryImageStore();
        await store.put('k.png', { bytes: Buffer.from('first'), contentType: 'image/png' });

        const kept = await store.put('k.png', { bytes: Buffer.from('second'), contentType: 'image/png' });
        expect(kept.bytes.toString()).toBe('first');

        await store.put('k.png', { bytes: Buffer.from('third'), contentType: 'image/png' }, { replace: true });
        expect((await store.get('k.png'))?.bytes.toString()).toBe('third');
    });
});

describe('FilesystemImageStore', () => {
    let root: string;
    let store: FilesystemImageStore;

    beforeEach(async () => {
        root = await mkdtemp(join(tmpdir(), 'art-store-'));
        store = new FilesystemImageStore(root);
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
    });

    it('returns null for a missing key rather than throwing', async () => {
        expect(await store.get(petImageKey(PET))).toBeNull();
    });

    it('creates nested directories and round-trips bytes with a content type', async () => {
        const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
        await store.put(petImageKey(PET), { bytes, contentType: 'image/png' });

        const read = await store.get(petImageKey(PET));
        expect(read?.bytes.equals(bytes)).toBe(true);
        expect(read?.contentType).toBe('image/png');
    });

    it('refuses keys that escape the store root', async () => {
        const object = { bytes: Buffer.from('x'), contentType: 'image/png' };

        for (const key of [
            '../escaped.png',
            '../../escaped.png',
            // A sibling directory whose name merely starts with the root's name.
            // A startsWith(root) check passes these, which is the whole point:
            // for a root of ".../art", "../artifacts/x" resolves outside it but
            // still shares the prefix.
            `../${'art'}ifacts/escaped.png`,
            '../art-backup/escaped.png',
        ]) {
            await expect(store.put(key, object)).rejects.toThrow(/outside the store root/);
            await expect(store.get(key)).rejects.toThrow(/outside the store root/);
        }
    });

    it('still allows ordinary nested keys', async () => {
        const object = { bytes: Buffer.from('x'), contentType: 'image/png' };
        await expect(store.put('art/v1/deep/nested.png', object)).resolves.toEqual(object);
    });

    // Written in place, a request arriving mid-write read a torn picture and served it as a hit.
    it('writes through a temporary file and leaves none behind', async () => {
        await store.put('art/v1/a.png', { bytes: paintedPet(1), contentType: 'image/png' });
        await store.put('art/v1/b.json', { bytes: Buffer.from('{}'), contentType: 'application/json' }, { replace: true });

        expect((await readdir(join(root, 'art', 'v1'))).sort()).toEqual(['a.png', 'b.json']);
    });

    it('keeps the first picture written to a key, as another instance would see it', async () => {
        await store.put('art/v1/a.png', { bytes: Buffer.from('first'), contentType: 'image/png' });
        const kept = await store.put('art/v1/a.png', { bytes: Buffer.from('second'), contentType: 'image/png' });

        expect(kept.bytes.toString()).toBe('first');
        expect((await store.get('art/v1/a.png'))?.bytes.toString()).toBe('first');
    });

    it('replaces a record when the write says so', async () => {
        await store.put('art/v1/a.json', { bytes: Buffer.from('1'), contentType: 'application/json' }, { replace: true });
        await store.put('art/v1/a.json', { bytes: Buffer.from('2'), contentType: 'application/json' }, { replace: true });

        expect((await store.get('art/v1/a.json'))?.bytes.toString()).toBe('2');
    });

    it('reads a picture\'s real type back, since the disk keeps none', async () => {
        await store.put('art/v1/item-1.png', { bytes: paintedPet(1, 'jpeg'), contentType: 'image/jpeg' });
        expect((await store.get('art/v1/item-1.png'))?.contentType).toBe('image/jpeg');
    });
});

describe('removeSoon', () => {
    const busy = () => Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });

    it('tries again while the file will not go, as a hard link to an open file on Windows', async () => {
        let tries = 0;
        const removed = await removeSoon('x.tmp', async () => {
            tries += 1;
            if (tries < 3) throw busy();
        }, [0, 0, 0]);
        expect(removed).toBe(true);
        expect(tries).toBe(3);
    });

    it('counts a file already gone as removed', async () => {
        const gone = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        expect(await removeSoon('x.tmp', async () => Promise.reject(gone), [0])).toBe(true);
    });

    it('gives up after its last wait rather than trying for ever', async () => {
        let tries = 0;
        const removed = await removeSoon('x.tmp', async () => {
            tries += 1;
            throw busy();
        }, [0, 0]);
        expect(removed).toBe(false);
        expect(tries).toBe(3);
    });
});
