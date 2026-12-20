// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const post = vi.fn();
const apiClient = { post, defaults: { baseURL: 'https://api.test' } };
const auth = { isAuthenticated: true };
vi.mock('../../src/contexts/ApiClientContext', () => ({ useApiClient: () => apiClient }));
vi.mock('../../src/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { describeNoOpponents, useOpponents, type OpponentsEmptyReason } from '../../src/hooks/battle/useOpponents';

const dto = {
    id: 'o1',
    chain: 'evm',
    owner: '0xowner',
    name: 'Foe',
    dna: '42',
    level: 5,
    rarity: 2,
    winCount: 1,
    lossCount: 0,
    readyAt: 0,
    speciesId: 0,
};

const wrapper = ({ children }: { children: React.ReactNode }) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

beforeEach(() => {
    vi.clearAllMocks();
    auth.isAuthenticated = true;
    post.mockResolvedValue({ data: { data: { opponents: { opponents: [dto], total: 1, page: 0, pageSize: 20 } } } });
});

describe('useOpponents', () => {
    it('does not fetch without a chain', () => {
        const { result } = renderHook(() => useOpponents({ chain: null }), { wrapper });
        expect(post).not.toHaveBeenCalled();
        expect(result.current.opponents).toEqual([]);
    });

    it('does not fetch when unauthenticated', () => {
        auth.isAuthenticated = false;
        renderHook(() => useOpponents({ chain: 'evm' }), { wrapper });
        expect(post).not.toHaveBeenCalled();
    });

    it('queries graphql and maps dtos to OpponentPet (dna as bigint)', async () => {
        const { result } = renderHook(() => useOpponents({ chain: 'evm', minLevel: 3 }), { wrapper });

        await waitFor(() => expect(result.current.opponents).toHaveLength(1));

        expect(post).toHaveBeenCalledWith(
            '/graphql',
            expect.objectContaining({ variables: { chain: 'evm', minLevel: 3, page: 0 } }),
        );
        expect(result.current.opponents[0]).toMatchObject({ id: 'o1', dna: 42n, level: 5 });
        expect(result.current.total).toBe(1);
    });

    // The rival's fight plate shows its skill from its species id, read as its own chain reads it:
    // on EVM a 0 is a species, on Solana it is the roster's default and means none.
    it('keeps an EVM species id of 0, and leaves out a Solana one', async () => {
        const solana = (speciesId: number) => ({ ...dto, id: `s${speciesId}`, chain: 'solana', speciesId });
        post.mockResolvedValue({
            data: { data: { opponents: { opponents: [dto, solana(0), solana(5)], total: 3, page: 0, pageSize: 20 } } },
        });
        const { result } = renderHook(() => useOpponents({ chain: 'evm' }), { wrapper });

        await waitFor(() => expect(result.current.opponents).toHaveLength(3));

        expect(post.mock.calls[0]![1].query).toContain('speciesId');
        expect(result.current.opponents.map((o) => o.speciesId)).toEqual([0, undefined, 5]);
    });

    it('surfaces graphql errors', async () => {
        post.mockResolvedValue({ data: { errors: [{ message: 'bad query' }] } });
        const { result } = renderHook(() => useOpponents({ chain: 'evm' }), { wrapper });

        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.error?.message).toBe('bad query');
    });

    it('exposes a refetch that re-queries graphql', async () => {
        const { result } = renderHook(() => useOpponents({ chain: 'evm' }), { wrapper });
        await waitFor(() => expect(result.current.opponents).toHaveLength(1));

        post.mockClear();
        await result.current.refetch();

        expect(post).toHaveBeenCalledTimes(1);
    });

    it('says it is reading while a refetch runs, so a refresh key can show it', async () => {
        const { result } = renderHook(() => useOpponents({ chain: 'evm' }), { wrapper });
        await waitFor(() => expect(result.current.opponents).toHaveLength(1));
        expect(result.current.isFetching).toBe(false);

        // The refetch's answer is held, so the read is seen while it runs.
        let answer: (value: unknown) => void = () => {};
        post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        void result.current.refetch();
        await waitFor(() => expect(result.current.isFetching).toBe(true));
        // Still loaded: a refresh is not a first load.
        expect(result.current.isLoading).toBe(false);

        answer({ data: { data: { opponents: { opponents: [dto], total: 1, page: 0, pageSize: 20 } } } });
        await waitFor(() => expect(result.current.isFetching).toBe(false));
    });
});

describe('describeNoOpponents', () => {
    const reasons: OpponentsEmptyReason[] = ['roster-empty', 'all-yours', 'all-on-cooldown', 'below-min-level', 'no-consent', 'consent-stale'];

    it("speaks the player's words, not the server's, and offers no control the player lacks", () => {
        for (const reason of reasons) {
            const line = describeNoOpponents(reason);
            expect(line).not.toMatch(/index|server-side|minimum level/i);
        }
    });

    it("still says plainly that a roster nobody has filled is not the player's doing", () => {
        expect(describeNoOpponents('roster-empty')).toContain('not anything you did');
    });
});
