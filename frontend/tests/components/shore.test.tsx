import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// Mocked rather than provider-wrapped, like the sidebar test: these tests are about the
// scene's doors and pets, not about wallets or queries.
const useChainCapabilities = vi.fn(() => ({ isConnected: true }));
const usePetList = vi.fn((): { pets: unknown[]; isLoading: boolean; progressSettled?: boolean } => ({ pets: [], isLoading: false }));
/** Each pet's spouse, as its marriage read reports it. */
const spouseOf = new Map<string, bigint>();
const useBattleConfig = vi.fn(() => ({ data: { team: { enabled: false } } }));

vi.mock('@shared/core', () => ({
    useChainCapabilities: () => useChainCapabilities(),
    usePetList: () => usePetList(),
    useBattleConfig: () => useBattleConfig(),
    usePulseRound: () => ({ round: 34_316_621, nextBeatAt: 0 }),
    useMarriageInfo: (p: { id: string }) => ({ isMarried: spouseOf.has(p.id), spouseId: spouseOf.get(p.id), isLoading: false }),
    getRarityColor: () => '#7dd6ff',
    getRarityName: () => 'Rare',
    // A pet whose readyAt is in the future is on its battle cooldown, with a fixed label.
    usePetCooldowns: () => ({
        statusFor: (p: { readyAt?: number }) => ({
            battleOnCooldown: (p.readyAt ?? 0) > Date.now() / 1000,
            battleLabel: '2h 14m',
        }),
    }),
}));
vi.mock('@components/pet/pet-art', () => ({ default: () => <span>art</span>, petSpecies: () => null }));
const party = vi.hoisted(() => ({ openParty: vi.fn(), openPet: vi.fn(), openSummon: vi.fn() }));
vi.mock('@contexts/party', () => ({ useParty: () => party }));

import ShoreScene from '@components/shore';

const pet = (id: string, name: string) => ({ id, name, level: 2, rarity: 2, winCount: 3, lossCount: 1 });

/** Shows where a door led, and any pet the arena was asked to preselect. */
const Destination = () => {
    const location = useLocation();
    const state = location.state as { petId?: string } | null;
    return <p>{`at ${location.pathname}${state?.petId ? ` with ${state.petId}` : ''}`}</p>;
};

const renderShore = () =>
    render(
        <MemoryRouter initialEntries={['/main']}>
            <Routes>
                <Route path="/main" element={<ShoreScene />} />
                <Route path="*" element={<Destination />} />
            </Routes>
        </MemoryRouter>,
    );

beforeEach(() => {
    vi.clearAllMocks();
    useChainCapabilities.mockReturnValue({ isConnected: true });
    usePetList.mockReturnValue({ pets: [], isLoading: false });
    useBattleConfig.mockReturnValue({ data: { team: { enabled: false } } });
    spouseOf.clear();
    localStorage.clear();
});

describe('ShoreScene', () => {
    it('lets a pet on its battle cooldown sleep, and says how long for', () => {
        const resting = { ...pet('7', 'Sparring'), readyAt: Date.now() / 1000 + 8000 };
        usePetList.mockReturnValue({ pets: [resting, pet('9', 'Yasu')], isLoading: false });
        renderShore();
        expect(screen.getByRole('button', { name: 'Sparring, level 2, resting for 2h 14m' })).toHaveTextContent('2h 14m');
        expect(screen.getByRole('button', { name: 'Yasu, level 2' })).not.toHaveTextContent('2h 14m');
    });

    it('walks a married pair side by side, and rings a pet whose spouse lives elsewhere', () => {
        // Bea is married to Cid, further down the list; Ash to a pet this player does not own.
        spouseOf.set('1', 3n);
        spouseOf.set('3', 1n);
        spouseOf.set('2', 40n);
        usePetList.mockReturnValue({ pets: [pet('1', 'Bea'), pet('2', 'Ash'), pet('3', 'Cid')], isLoading: false });
        renderShore();
        const labels = screen.getAllByRole('button', { name: /, level 2/ }).map((b) => b.getAttribute('aria-label'));
        expect(labels).toEqual(['Bea, level 2, married to Cid', 'Cid, level 2, married to Bea', 'Ash, level 2, married']);
    });

    it('makes a pet that levelled up glow with its new level until it is tapped', async () => {
        localStorage.setItem('cp.levels.seen', JSON.stringify({ 'evm:7': 1 }));
        const pets = [
            { ...pet('7', 'Sparring'), chain: 'evm' },
            { ...pet('9', 'Yasu'), chain: 'evm' },
        ];
        usePetList.mockReturnValue({ pets, isLoading: false, progressSettled: true });
        renderShore();

        const risen = screen.getByRole('button', { name: 'Sparring, level 2, just levelled up' });
        expect(risen).toHaveTextContent('Lv 2');
        // Seen for the first time, Yasu is recorded at its level rather than glowing.
        expect(screen.getByRole('button', { name: 'Yasu, level 2' })).not.toHaveTextContent('Lv 2');

        await userEvent.click(risen);
        expect(party.openPet).toHaveBeenCalledWith('7');
        expect(screen.getByRole('button', { name: 'Sparring, level 2' })).not.toHaveTextContent('Lv 2');
        expect(JSON.parse(localStorage.getItem('cp.levels.seen') ?? '{}')).toEqual({ 'evm:7': 2, 'evm:9': 2 });
    });

    it('shows the live Pulse round', () => {
        renderShore();
        expect(screen.getByRole('img', { name: 'The Pulse, drand round 34316621' })).toBeInTheDocument();
    });

    it('opens an existing page from each island', async () => {
        renderShore();
        await userEvent.click(screen.getByRole('button', { name: /^Nest:/ }));
        expect(screen.getByText('at /breed')).toBeInTheDocument();
    });

    // The stall the painting shows is a shop, so it opens the Sky Market; the Bag is on the dock.
    it('has an island for every place, the stall for the market', async () => {
        renderShore();
        for (const name of [/^Arena:/, /^Training:/, /^Nest:/, /^Hall of Champions:/, /^Market · soon:/, /^Ledger Stones:/, /^Tower · soon:/]) {
            expect(screen.getByRole('button', { name })).toBeInTheDocument();
        }
        await userEvent.click(screen.getByRole('button', { name: /^Market · soon:/ }));
        expect(screen.getByText('at /market')).toBeInTheDocument();
    });

    // Team battles are the Arena's second mode, reached from inside it, so they have no island of
    // their own even while the backend accepts them.
    it('opens battles of every kind from the Arena alone', () => {
        useBattleConfig.mockReturnValue({ data: { team: { enabled: true } } });
        renderShore();
        expect(screen.queryByRole('button', { name: /^Team 3v3:/ })).toBeNull();
        expect(screen.getByRole('button', { name: /^Arena:/ })).toBeInTheDocument();
    });

    it("opens a pet's sheet on tap", async () => {
        usePetList.mockReturnValue({ pets: [pet('7', 'Sparring'), pet('9', 'Yasu')], isLoading: false });
        renderShore();

        await userEvent.click(screen.getByRole('button', { name: 'Sparring, level 2' }));
        expect(party.openPet).toHaveBeenCalledWith('7');
    });

    it('invites a summon when the player has no pets yet', async () => {
        renderShore();
        expect(screen.getByText('The islands are empty. Summon your first pet!')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Summon a pet' }));
        expect(party.openSummon).toHaveBeenCalled();
    });

    it('waits for the pets before calling the islands empty', () => {
        usePetList.mockReturnValue({ pets: [], isLoading: true });
        renderShore();
        expect(screen.queryByText(/The islands are empty/)).toBeNull();
    });

    it('caps the walkers so the islands never turn into a crowd', () => {
        usePetList.mockReturnValue({ pets: Array.from({ length: 12 }, (_, i) => pet(String(i), `Pet ${i}`)), isLoading: false });
        renderShore();
        expect(screen.getAllByRole('button', { name: /, level 2$/ })).toHaveLength(8);
    });

    it('invites a signed-out visitor in instead of showing pets', () => {
        useChainCapabilities.mockReturnValue({ isConnected: false });
        usePetList.mockReturnValue({ pets: [pet('7', 'Sparring')], isLoading: false });
        renderShore();
        expect(screen.queryByRole('button', { name: /, level 2$/ })).toBeNull();
        expect(screen.getByText(/your pets will come out to play/)).toBeInTheDocument();
    });
});
