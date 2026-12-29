// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Pet } from '../../src/types/pet';

const pets = {
    data: [] as Pet[],
    isLoading: false,
    error: null as Error | null,
    refetch: vi.fn(),
};

vi.mock('../../src/hooks/adapters/useChainAdapter', () => ({
    useChainAdapter: () => ({ pets }),
}));

const activeChain = { kind: 'evm' as 'evm' | 'solana' | 'none' };
vi.mock('../../src/hooks/session/useActiveChain', () => ({
    useActiveChain: () => activeChain,
}));

const refetchProgress = vi.fn();
const useBattleProgress = vi.fn((_chain: unknown, list: Pet[]) => ({ pets: list, settled: true, refetch: refetchProgress }));
vi.mock('../../src/hooks/battle/useBattleProgress', () => ({
    useBattleProgress: (chain: unknown, list: Pet[]) => useBattleProgress(chain, list),
}));

import { usePetList } from '../../src/hooks/pets/usePetList';

/** One render of the hook, as a component would see it. */
const read = () => renderHook(() => usePetList()).result.current;

const pet = {
    id: '1',
    name: 'Sparky',
    dna: 42n,
    level: 1,
    rarity: 2,
    experience: 0,
    wins: 0,
    losses: 0,
    cooldownEnd: 0,
    owner: '0xowner',
    chain: 'evm',
} as Pet;

beforeEach(() => {
    pets.data = [];
    pets.isLoading = false;
    pets.error = null;
    pets.refetch = vi.fn();
    activeChain.kind = 'evm';
    useBattleProgress.mockClear();
    refetchProgress.mockClear();
    useBattleProgress.mockImplementation((_chain, list) => ({ pets: list, settled: true, refetch: refetchProgress }));
});

describe('usePetList', () => {
    it('returns the active adapter pet list state', () => {
        const error = new Error('failed to load pets');
        pets.data = [pet];
        pets.isLoading = true;
        pets.error = error;

        const result = read();

        expect(result).toEqual({
            pets: [pet],
            isLoading: true,
            progressSettled: true,
            error,
            refetch: expect.any(Function),
        });
    });

    // A duel's new cooldown lives in the backend's progress, cached for five minutes: re-reading
    // only the chain left a resting pet walking about the islands and offered for the next fight.
    it('re-reads both the chain and the backend progress', () => {
        read().refetch();

        expect(pets.refetch).toHaveBeenCalledOnce();
        expect(refetchProgress).toHaveBeenCalledOnce();
    });

    it('returns pets with backend progression applied, not the raw chain read', () => {
        // The whole point of the seam: battles no longer move on-chain stats, so what the
        // adapter hands back is stale for any pet that has fought.
        pets.data = [pet];
        const levelled = { ...pet, level: 12, winCount: 25 };
        useBattleProgress.mockReturnValue({ pets: [levelled], settled: true, refetch: refetchProgress });

        expect(read().pets).toEqual([levelled]);
    });

    it('says whether the levels are final, so nothing mistakes the frozen chain level for a real one', () => {
        pets.data = [pet];
        useBattleProgress.mockReturnValue({ pets: [pet], settled: false, refetch: refetchProgress });

        expect(read().progressSettled).toBe(false);
    });

    it('passes the active chain through so progression is looked up on the right one', () => {
        activeChain.kind = 'solana';
        pets.data = [pet];

        read();

        expect(useBattleProgress).toHaveBeenCalledWith('solana', [pet]);
    });

    it('asks for no progression while disconnected', () => {
        activeChain.kind = 'none';

        read();

        expect(useBattleProgress).toHaveBeenCalledWith(null, []);
    });
});
