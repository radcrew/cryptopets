/**
 * Remembers successful chain reads for about a minute.
 *
 * Every image and metadata request reads the pet from the chain first, because a
 * stale DNA renders a different pet (chain.ts). A gallery, though, asks for the
 * same pets over and over, and each ask was an RPC round trip, two on EVM. A minute
 * is short enough that a stale read costs nothing: metadata is itself cached for
 * 60 seconds by every client, and DNA does not change for a minted pet.
 *
 * Only successes are kept. "No such pet" is not, so a pet minted a second ago is
 * found on the next request rather than a minute later. `/ready` reads through the
 * uncached reader, or it would report a dead RPC as healthy for a minute.
 */

import type { OnChainPet, PetReader } from './chain.js';

export interface CachingReaderOptions {
    ttlMs?: number;
    /** Bound on remembered pets; the oldest go first. */
    maxEntries?: number;
    now?: () => number;
}

export const createCachingReader = (inner: PetReader, options: CachingReaderOptions = {}): PetReader => {
    const ttlMs = options.ttlMs ?? 60_000;
    const maxEntries = options.maxEntries ?? 10_000;
    const now = options.now ?? Date.now;
    const entries = new Map<string, { pet: OnChainPet; until: number }>();

    return {
        async read(chain: string, tokenId: string): Promise<OnChainPet> {
            const key = `${chain}:${tokenId}`;
            const hit = entries.get(key);
            if (hit && hit.until > now()) return hit.pet;

            const pet = await inner.read(chain, tokenId);
            entries.delete(key);
            entries.set(key, { pet, until: now() + ttlMs });
            // A Map iterates in insertion order, so the first key is the oldest.
            if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
            return pet;
        },
    };
};
