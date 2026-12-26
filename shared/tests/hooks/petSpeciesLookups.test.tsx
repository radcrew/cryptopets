// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());
const get = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock('../../src/contexts/ApiClientContext', () => ({
    useApiClient: () => ({ defaults: { baseURL: 'http://api' }, get, post }),
}));
vi.mock('../../src/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { usePetNames } from '../../src/hooks/pets/usePetNames';
import { usePetSpecies } from '../../src/hooks/pets/usePetSpecies';
import { useSpousePet } from '../../src/hooks/pets/useSpousePet';

/**
 * The lookups that bring another trainer's pet to a screen by id. A 3.0 EVM pet's animal is its
 * species id, so each must carry it, read the way the pet's own chain reads it: on EVM every value
 * is a species, 0 included; on Solana a 0 means none, and the pet's animal stays its DNA's.
 */
const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {children}
    </QueryClientProvider>
);

const queryOf = (call: unknown[]) => (call[1] as { query: string }).query;

beforeEach(() => {
    post.mockReset();
    get.mockReset();
    auth.isAuthenticated = true;
});

describe('useSpousePet', () => {
    it("returns a 3.0 pet's species id, which names its animal, beside its DNA", async () => {
        post.mockResolvedValue({ data: { data: { pet: { id: '7', name: 'Juniper', level: 4, dna: '123', rarity: 2, speciesId: 72 } } } });
        const { result } = renderHook(() => useSpousePet('evm', '7'), { wrapper });

        await waitFor(() => expect(result.current.speciesId).toBe(72));
        expect(queryOf(post.mock.calls[0]!)).toMatch(/\bspeciesId\b/);
    });

    it('keeps an EVM species of 0, the first species, and drops a Solana 0, which is none', async () => {
        post.mockResolvedValue({ data: { data: { pet: { id: '7', name: 'Moth', level: 1, dna: '123', rarity: 1, speciesId: 0 } } } });
        const evm = renderHook(() => useSpousePet('evm', '7'), { wrapper });
        const solana = renderHook(() => useSpousePet('solana', '7'), { wrapper });

        await waitFor(() => expect(evm.result.current.dna).toBe('123'));
        await waitFor(() => expect(solana.result.current.dna).toBe('123'));
        expect(evm.result.current.speciesId).toBe(0);
        expect(solana.result.current.speciesId).toBeUndefined();
    });

    // Both lookups share the ['pet', baseURL, chain, id] cache key, so whichever fills it first
    // serves the other: a names-only answer there would leave the spouse drawn without a species.
    it('asks for the same fields as the name lookup that shares its cache', async () => {
        post.mockResolvedValue({ data: { data: { pet: null } } });
        renderHook(() => useSpousePet('evm', '7'), { wrapper });
        renderHook(() => usePetNames('evm', ['8']), { wrapper });

        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        const fields = (query: string) => query.match(/\{\s*([^{}]*)\}/)?.[1]?.trim();
        expect(fields(queryOf(post.mock.calls[0]!))).toBe(fields(queryOf(post.mock.calls[1]!)));
    });
});

describe('usePetSpecies', () => {
    it('reads the species of pets held only by id, in one request', async () => {
        get.mockResolvedValue({ data: { species: { '1': 83, '42': 0 } } });
        const { result } = renderHook(() => usePetSpecies('evm', ['42', '1', '9', '1']), { wrapper });

        await waitFor(() => expect(result.current.size).toBe(2));
        expect(result.current.get('1')).toBe(83);
        // The first species, not a missing one.
        expect(result.current.get('42')).toBe(0);
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith('/api/pets/evm/species', { params: { ids: '1,42,9' } });
    });

    it('leaves out a Solana pet whose species is 0, so its animal stays its DNA', async () => {
        get.mockResolvedValue({ data: { species: { '1': 0, '2': 5 } } });
        const { result } = renderHook(() => usePetSpecies('solana', ['1', '2']), { wrapper });

        await waitFor(() => expect(result.current.size).toBe(1));
        expect(result.current.has('1')).toBe(false);
        expect(result.current.get('2')).toBe(5);
    });

    // The Ledger is read signed out, and its stones need their pets' faces all the same.
    it('asks signed out too, and asks for nothing without a chain or an id', async () => {
        get.mockResolvedValue({ data: { species: { '1': 83 } } });
        auth.isAuthenticated = false;
        const { result } = renderHook(() => usePetSpecies('evm', ['1']), { wrapper });
        await waitFor(() => expect(result.current.get('1')).toBe(83));
        auth.isAuthenticated = true;

        get.mockClear();
        renderHook(() => usePetSpecies(null, ['1']), { wrapper });
        renderHook(() => usePetSpecies('evm', []), { wrapper });
        expect(get).not.toHaveBeenCalled();
        expect(post).not.toHaveBeenCalled();
    });
});
