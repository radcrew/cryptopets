// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiClient = { post: vi.fn(), defaults: { baseURL: 'https://api.test' } };
vi.mock('../../src/contexts/ApiClientContext', () => ({ useApiClient: () => apiClient }));
vi.mock('../../src/contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true }) }));

import { usePetEquipmentForPets } from '../../src/hooks/inventory/usePetEquipmentForPets';
import type { PetChain } from '../../src/types/pet';

const ROD = {
    itemType: '1103',
    key: 'chainspark_rod',
    category: 'equipment',
    slot: 0,
    rarity: 3,
    name: 'Chainspark Rod',
    description: '',
    effect: null,
};
/** Pet 3 wears the rod. */
const answer = { data: { data: { petEquipmentForPets: [{ petId: '3', equipped: [{ slot: 0, item: ROD }] }] } } };

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const render = (queryClient: QueryClient, initial: { chain: PetChain; petIds: string[] }) =>
    renderHook((props: { chain: PetChain; petIds: string[] }) => usePetEquipmentForPets(props), {
        initialProps: initial,
        wrapper: ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
    });

beforeEach(() => {
    vi.clearAllMocks();
});

describe('usePetEquipmentForPets while a new answer loads', () => {
    // A pet added to a team changes the list; the pets already in it keep their gear meanwhile.
    it('keeps the last answer for the same chain', async () => {
        apiClient.post.mockResolvedValueOnce(answer).mockReturnValue(new Promise(() => {}));
        const { result, rerender } = render(client(), { chain: 'evm', petIds: ['3'] });
        await waitFor(() => expect(result.current.byPet.get('3')?.[0]?.item.name).toBe('Chainspark Rod'));

        rerender({ chain: 'evm', petIds: ['3', '4'] });
        expect(result.current.byPet.get('3')?.[0]?.item.name).toBe('Chainspark Rod');
    });

    // Both chains number their pets, so EVM pet 3's gear on Solana's pet 3 would be another pet's.
    it('drops it when the chain changes', async () => {
        apiClient.post.mockResolvedValueOnce(answer).mockReturnValue(new Promise(() => {}));
        const { result, rerender } = render(client(), { chain: 'evm', petIds: ['3'] });
        await waitFor(() => expect(result.current.byPet.get('3')).toBeDefined());

        rerender({ chain: 'solana', petIds: ['3'] });
        expect(result.current.byPet.get('3')).toBeUndefined();
    });
});
