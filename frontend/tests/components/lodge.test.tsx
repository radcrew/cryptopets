// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Pet } from '@shared/core';

const session = { isConnected: true, walletAddress: '0x86f8000000000000000000000000000000cef5' as string | null, activeKind: 'evm' };
const pet = (id: string, over: Partial<Pet>): Pet => ({
    id,
    chain: 'evm',
    name: `Pet ${id}`,
    dna: 600n,
    level: 1,
    rarity: 1,
    winCount: 0,
    lossCount: 0,
    readyAt: 0,
    ...over,
});
const pets = [
    pet('1', { name: 'Yasu', dna: 603n, speciesId: 0, level: 4, winCount: 3, lossCount: 1 }),
    pet('2', { name: 'Offspring', dna: 601n, speciesId: 2, generation: 2 }),
];
const stones = { data: [{ battleId: 'b1' }, { battleId: 'b2' }] as unknown[] | undefined, isError: false };
const marriedIds = new Set<string>();

vi.mock('@shared/core', async (importOriginal) => ({
    // The real progression rules; only the reads are stood in for.
    ...(await importOriginal<typeof import('@shared/core')>()),
    useAuth: () => ({ isAuthenticated: true }),
    useChainCapabilities: () => session,
    useLedgerStones: () => stones,
    useMarriageInfo: (p: Pet) => ({ isMarried: marriedIds.has(p.id), spouseId: marriedIds.has(p.id) ? 9n : undefined, isLoading: false }),
    usePetList: () => ({ pets, isLoading: false, progressSettled: true }),
    usePlayerRank: () => ({ rank: { rank: 12, winCount: 3 }, isLoading: false }),
}));
vi.mock('@components/pet/pet-art', () => ({ default: ({ pet: p }: { pet: Pet }) => <span>{p.name}</span> }));

import Lodge from '@components/lodge';

const renderLodge = () =>
    render(
        <MemoryRouter>
            <Lodge />
        </MemoryRouter>,
    );

beforeEach(() => {
    session.isConnected = true;
    stones.data = [{ battleId: 'b1' }, { battleId: 'b2' }];
    stones.isError = false;
    marriedIds.clear();
    localStorage.clear();
});

describe('Lodge', () => {
    it('asks for a wallet before there is a trainer to show', () => {
        session.isConnected = false;
        renderLodge();
        expect(screen.getByText('Connect your wallet to open your trainer card.')).toBeInTheDocument();
    });

    it("shows the trainer's card from their pets, rank and Ledger", () => {
        renderLodge();
        const card = screen.getByRole('region', { name: 'Your trainer card' });
        expect(within(card).getByText('Rank #12 on the player board')).toBeInTheDocument();
        const stat = (label: string) => within(card).getByText(label).nextElementSibling?.textContent;
        expect(stat('Wins')).toBe('3');
        expect(stat('Losses')).toBe('1');
        expect(stat('Pets')).toBe('2');
        expect(stat('On the Ledger')).toBe('2');
        expect(stat('Bestiary')).toBe('2 / 48');
        // The champion is the highest-level pet.
        expect(within(card).getByText('Your champion').parentElement).toHaveTextContent('Yasu');
    });

    it('says plainly when the Ledger cannot be read, rather than waiting forever', () => {
        stones.data = undefined;
        stones.isError = true;
        renderLodge();
        const card = screen.getByRole('region', { name: 'Your trainer card' });
        expect(within(card).getByText('On the Ledger').nextElementSibling).toHaveTextContent('—');
    });

    it('files each pet in the bestiary by kind and skill, and explains an empty entry', async () => {
        renderLodge();
        await userEvent.click(screen.getByRole('tab', { name: 'Bestiary' }));
        // DNA 603 is kind 3 (Nature); species 0 is Tank.
        expect(screen.getByRole('button', { name: 'Nature, Tank: Yasu, level 4' })).toBeInTheDocument();
        const empty = screen.getByRole('button', { name: 'Fire, Tank: not found yet' });
        await userEvent.click(empty);
        expect(empty).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('status')).toHaveTextContent('not found yet');
    });

    it('counts a marriage once a pet reports one, and marks new achievements once', async () => {
        marriedIds.add('2');
        const { unmount } = renderLodge();
        // First victory (3 wins), First hatch (generation 2) and Wedding bells are earned.
        const tab = screen.getByRole('tab', { name: /Achievements/ });
        expect(tab).toHaveTextContent('3 new');
        await userEvent.click(tab);
        expect(screen.getAllByText('New')).toHaveLength(3);
        const wedding = screen.getByRole('heading', { name: 'Wedding bells' }).closest('article');
        expect(wedding).toHaveTextContent('Earned');
        unmount();

        // The next visit, this browser has seen them.
        renderLodge();
        expect(screen.getByRole('tab', { name: 'Achievements' })).toBeInTheDocument();
    });
});
