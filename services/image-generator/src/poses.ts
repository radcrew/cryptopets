/**
 * Where a 3.0 pet's composed picture gets its pose: the species' pose sheet
 * (frontend/src/assets/pets/<species>/<pose>.webp), the same pictures the game draws the pet
 * from, so a pet looks on a marketplace as it does in the game.
 *
 * The sheets are not copied into this service: five poses of 120 species are some 35 MB, and the
 * service is built from its own directory alone (Dockerfile). So a deployment names where they
 * are: a directory (POSE_SHEETS_DIR, which in a monorepo checkout defaults to the frontend's
 * own folder) or a public base URL serving the same `<species>/<pose>.webp` layout
 * (POSE_SHEETS_URL). With neither, 3.0 pets have no picture and the route says so.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PoseSource {
    /** The pose's bytes, or null when the source has no such picture. Throws when the source
     *  itself fails, so a dead host is not mistaken for a missing species. */
    read(species: string, pose: string): Promise<Buffer | null>;
    /** A line for the boot log. */
    describe(): string;
}

/** A species folder or pose name is a known, plain word, never a path. */
const SAFE = /^[a-z0-9-]{1,40}$/;

const checked = (species: string, pose: string): void => {
    if (!SAFE.test(species) || !SAFE.test(pose)) throw new Error(`Not a pose name: ${species}/${pose}`);
};

export class DirectoryPoseSource implements PoseSource {
    constructor(private readonly root: string) {}

    async read(species: string, pose: string): Promise<Buffer | null> {
        checked(species, pose);
        try {
            return await readFile(join(this.root, species, `${pose}.webp`));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
            throw error;
        }
    }

    describe(): string {
        return `directory ${this.root}`;
    }
}

export class UrlPoseSource implements PoseSource {
    constructor(
        private readonly base: string,
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly timeoutMs = 10_000,
    ) {}

    async read(species: string, pose: string): Promise<Buffer | null> {
        checked(species, pose);
        const response = await this.fetchImpl(`${this.base.replace(/\/+$/, '')}/${species}/${pose}.webp`, {
            signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Pose sheet host answered ${response.status} for ${species}/${pose}`);
        return Buffer.from(await response.arrayBuffer());
    }

    describe(): string {
        return `url ${this.base}`;
    }
}

/** Keeps the most recently read poses in memory: a collection's pictures are composed from a few
 *  hundred sheets, read over and over while a marketplace crawls it. */
export class CachingPoseSource implements PoseSource {
    private readonly cache = new Map<string, Buffer>();

    constructor(
        private readonly inner: PoseSource,
        private readonly capacity = 128,
    ) {}

    async read(species: string, pose: string): Promise<Buffer | null> {
        const key = `${species}/${pose}`;
        const hit = this.cache.get(key);
        if (hit) {
            this.cache.delete(key);
            this.cache.set(key, hit);
            return hit;
        }
        const bytes = await this.inner.read(species, pose);
        if (bytes) {
            this.cache.set(key, bytes);
            if (this.cache.size > this.capacity) this.cache.delete(this.cache.keys().next().value!);
        }
        return bytes;
    }

    describe(): string {
        return this.inner.describe();
    }
}

/** The frontend's pose sheets, two levels above this service, when it runs in a monorepo checkout. */
export const MONOREPO_POSE_SHEETS = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'frontend', 'src', 'assets', 'pets');

/** The configured source: a URL first, then a directory, then the monorepo's own folder when it is
 *  there; undefined when there is none. */
export const createPoseSource = (options: { url?: string; dir?: string }): PoseSource | undefined => {
    if (options.url) return new CachingPoseSource(new UrlPoseSource(options.url));
    const dir = options.dir ?? (existsSync(MONOREPO_POSE_SHEETS) ? MONOREPO_POSE_SHEETS : undefined);
    return dir ? new CachingPoseSource(new DirectoryPoseSource(dir)) : undefined;
};
