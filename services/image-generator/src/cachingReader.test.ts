import { describe, expect, it, vi } from 'vitest';
import { createCachingReader } from './cachingReader.js';
import { UnknownPetError, type OnChainPet, type PetReader } from './chain.js';

const pet = (tokenId: string): OnChainPet => ({
    tokenId,
    name: `Pet ${tokenId}`,
    dna: 79_34_05_61_88_13_42_07n,
    rarity: 3,
    level: 1,
    generation: 0,
});

const counting = (): PetReader & { read: ReturnType<typeof vi.fn> } => ({
    read: vi.fn(async (_chain: string, tokenId: string) => {
        if (tokenId === '404') throw new UnknownPetError(tokenId);
        return pet(tokenId);
    }),
});

describe('createCachingReader', () => {
    // A gallery asks for the same pets over and over, and each ask was an RPC round trip.
    it('answers a repeat read within the minute without the chain', async () => {
        let at = 0;
        const inner = counting();
        const reader = createCachingReader(inner, { now: () => at });

        await reader.read('evm', '7');
        at += 59_000;
        expect((await reader.read('evm', '7')).tokenId).toBe('7');
        expect(inner.read).toHaveBeenCalledTimes(1);

        at += 2_000;
        await reader.read('evm', '7');
        expect(inner.read).toHaveBeenCalledTimes(2);
    });

    it('keeps chains apart', async () => {
        const inner = counting();
        const reader = createCachingReader(inner);

        await reader.read('evm', '7');
        await reader.read('solana', '7');
        expect(inner.read).toHaveBeenCalledTimes(2);
    });

    // A pet minted a second ago must be found on the next request, not a minute later.
    it('does not remember that a pet does not exist', async () => {
        const inner = counting();
        const reader = createCachingReader(inner);

        await expect(reader.read('evm', '404')).rejects.toBeInstanceOf(UnknownPetError);
        await expect(reader.read('evm', '404')).rejects.toBeInstanceOf(UnknownPetError);
        expect(inner.read).toHaveBeenCalledTimes(2);
    });

    it('forgets the oldest pet once full', async () => {
        const inner = counting();
        const reader = createCachingReader(inner, { maxEntries: 2 });

        await reader.read('evm', '1');
        await reader.read('evm', '2');
        await reader.read('evm', '3');
        await reader.read('evm', '1');
        expect(inner.read).toHaveBeenCalledTimes(4);
        await reader.read('evm', '3');
        expect(inner.read).toHaveBeenCalledTimes(4);
    });
});
