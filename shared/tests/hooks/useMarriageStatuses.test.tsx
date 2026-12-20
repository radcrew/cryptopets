// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

import type { Pet } from '../../src/types/pet';

const chain = { kind: 'evm' as 'evm' | 'solana' };
vi.mock('../../src/hooks/session/useChainCapabilities', () => ({ useChainCapabilities: () => chain }));
vi.mock('../../src/contexts/PetsConfigContext', () => ({
    usePetsConfig: () => ({ evm: { chainId: 31337, petCore: { address: '0xPetCore', abi: [] } } }),
}));

const reads = { data: undefined as unknown[] | undefined, isLoading: false, error: null as Error | null, refetch: vi.fn() };
vi.mock('wagmi', () => ({ useReadContracts: () => reads }));

const fetchNullable = vi.fn();
vi.mock('../../src/hooks/chains/solana/useProgram', () => ({
    useProgram: () => ({ program: {}, programId: { toBase58: () => 'Program111' }, isReady: true }),
}));
vi.mock('../../src/utils/solana/accountClient', () => ({ getAccountClient: () => ({ fetchNullable }) }));
vi.mock('../../src/utils/solana/pdas', () => ({ marriageProposalPda: (_: unknown, id: number) => [`pda-${id}`, 255] }));

import { useMarriageStatuses } from '../../src/hooks/marriage/useMarriageStatuses';

const pet = (id: string, over: Partial<Pet> = {}): Pet => ({
    id,
    chain: chain.kind,
    name: `Pet ${id}`,
    dna: 0n,
    level: 1,
    rarity: 1,
    winCount: 0,
    lossCount: 0,
    readyAt: 0,
    ...over,
});

const ok = (result: unknown) => ({ status: 'success', result });
const ZERO = '0x0000000000000000000000000000000000000000';
const future = () => BigInt(Math.floor(Date.now() / 1000) + 3600);

function wrapper({ children }: { children: React.ReactNode }) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return React.createElement(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => {
    vi.clearAllMocks();
    chain.kind = 'evm';
    reads.data = undefined;
    reads.error = null;
    reads.isLoading = false;
});

describe('useMarriageStatuses on EVM', () => {
    it('reads each pet’s spouse, cooldown and live proposal from one multicall', () => {
        reads.data = [
            ok([7n, '0xowner']), ok([0n, ZERO, 0n]), ok(0n),
            ok([0n, ZERO]), ok([9n, '0xme', future()]), ok(0n),
            ok([0n, ZERO]), ok([0n, ZERO, 0n]), ok(4_000_000_000n),
        ];
        const pets = [pet('1'), pet('2'), pet('3')];
        const { result } = renderHook(() => useMarriageStatuses(pets), { wrapper });

        expect(result.current.byPet.get('1')).toEqual({ spouseId: '7', cooldownUntil: 0, proposing: false });
        expect(result.current.byPet.get('2')?.proposing).toBe(true);
        expect(result.current.byPet.get('3')?.cooldownUntil).toBe(4_000_000_000);
        expect(result.current.error).toBeNull();
    });

    it('leaves a pet whose reads failed unknown, and says the list is incomplete', () => {
        reads.data = [{ status: 'failure', error: new Error('rpc') }, ok([0n, ZERO, 0n]), ok(0n)];
        const pets = [pet('1')];
        const { result } = renderHook(() => useMarriageStatuses(pets), { wrapper });

        expect(result.current.byPet.has('1')).toBe(false);
        expect(result.current.error).not.toBeNull();
    });
});

describe('useMarriageStatuses on Solana', () => {
    it('takes the spouse and cooldown from the pet, and the proposal from its account', async () => {
        chain.kind = 'solana';
        fetchNullable.mockImplementation(async (pda: string) => (pda === 'pda-2' ? { expiry: Number(future()) } : null));
        const pets = [pet('1', { spouseId: 5, marriageCooldownUntil: 0 }), pet('2')];
        const { result } = renderHook(() => useMarriageStatuses(pets), { wrapper });

        expect(result.current.byPet.get('1')?.spouseId).toBe('5');
        await waitFor(() => expect(result.current.byPet.get('2')?.proposing).toBe(true));
        expect(result.current.byPet.get('1')?.proposing).toBe(false);
    });
});
