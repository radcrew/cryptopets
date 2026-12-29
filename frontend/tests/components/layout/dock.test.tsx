import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const useBattleConfig = vi.fn(() => ({ data: { team: { enabled: false } } }));
const petList = vi.hoisted(() => ({ pets: [] as { id: string }[] }));
vi.mock('@shared/core', () => ({ useBattleConfig: () => useBattleConfig(), usePetList: () => petList }));
const party = vi.hoisted(() => ({ openParty: vi.fn(), openPet: vi.fn(), openSummon: vi.fn() }));
vi.mock('@contexts/party', () => ({ useParty: () => party }));

import Dock from '@components/layout/dock';

/** Prints where the dock led. */
const Where = () => <p>{`at ${useLocation().pathname}`}</p>;

const renderDock = (path = '/main') =>
    render(
        <MemoryRouter initialEntries={[path]}>
            <Dock />
            <Routes>
                <Route path="*" element={<Where />} />
            </Routes>
        </MemoryRouter>,
    );

const openSheet = () => userEvent.click(screen.getByRole('button', { name: 'More' }));

beforeEach(() => {
    useBattleConfig.mockReturnValue({ data: { team: { enabled: false } } });
    petList.pets = [];
    localStorage.clear();
});

describe('Dock keys', () => {
    it('opens the page behind each key', async () => {
        renderDock();
        await userEvent.click(screen.getByRole('button', { name: 'Nest' }));
        expect(screen.getByText('at /breed')).toBeInTheDocument();
    });

    it('opens the party from the Pets key, over the page you are on', async () => {
        renderDock('/inventory');
        await userEvent.click(screen.getByRole('button', { name: 'Pets' }));
        expect(party.openParty).toHaveBeenCalled();
        expect(screen.getByText('at /inventory')).toBeInTheDocument();
    });

    // Team 3v3 is where a squad's worth of pets starts; the mode last chosen wins after that.
    it('opens the Arena on Team 3v3 for a squad, and on the mode last chosen after that', async () => {
        useBattleConfig.mockReturnValue({ data: { team: { enabled: true } } });
        petList.pets = [{ id: '1' }];
        const few = renderDock();
        await userEvent.click(screen.getByRole('button', { name: 'Battle' }));
        expect(screen.getByText('at /battle')).toBeInTheDocument();
        few.unmount();

        petList.pets = [{ id: '1' }, { id: '2' }, { id: '3' }];
        const squad = renderDock();
        await userEvent.click(screen.getByRole('button', { name: 'Battle' }));
        expect(screen.getByText('at /team-battle')).toBeInTheDocument();
        squad.unmount();

        localStorage.setItem('cp.arena.mode', 'duel');
        renderDock();
        await userEvent.click(screen.getByRole('button', { name: 'Battle' }));
        expect(screen.getByText('at /battle')).toBeInTheDocument();
    });

    it('marks the key for the page you are on, battle included for team battles', () => {
        renderDock('/team-battle');
        expect(screen.getByRole('button', { name: 'Battle' })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('button', { name: 'Pets' })).not.toHaveAttribute('aria-current');
    });
});

describe('Dock More sheet', () => {
    it('lists every page, the Shore first, so nothing lacks a door', async () => {
        renderDock();
        await openSheet();
        const sheet = screen.getByRole('dialog', { name: 'All places' });
        for (const name of ['Sky Islands', 'Training Ground', 'Marriage', 'Rename Pet', 'Messages', 'Hall of Champions']) {
            expect(within(sheet).getByRole('button', { name })).toBeInTheDocument();
        }
        // The paid level-up left the game with contracts 3.0.
        expect(within(sheet).queryByRole('button', { name: 'Level Up' })).toBeNull();
    });

    it('has no team battle door while the backend does not accept them, and one once it does', async () => {
        const { unmount } = renderDock();
        await openSheet();
        expect(screen.queryByRole('button', { name: 'Team Battle' })).toBeNull();
        unmount();

        useBattleConfig.mockReturnValue({ data: { team: { enabled: true } } });
        renderDock();
        await openSheet();
        expect(screen.getByRole('button', { name: 'Team Battle' })).toBeInTheDocument();
    });

    it('tags a planned mode Soon but still opens its preview', async () => {
        renderDock();
        await openSheet();
        const tower = screen.getByRole('button', { name: /The Tower/ });
        expect(tower).toHaveTextContent('Soon');
        expect(tower).toBeEnabled();
        await userEvent.click(tower);
        expect(screen.getByText('at /tower')).toBeInTheDocument();
    });

    it('closes on arrival and on Escape', async () => {
        renderDock();
        await openSheet();
        await userEvent.click(screen.getByRole('button', { name: 'Messages' }));
        expect(screen.getByText('at /messages')).toBeInTheDocument();
        expect(screen.queryByRole('dialog', { name: 'All places' })).toBeNull();

        await openSheet();
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('dialog', { name: 'All places' })).toBeNull();
    });

    it('moves focus to the first place, and gives it back to More on closing', async () => {
        renderDock();
        await openSheet();
        expect(screen.getByRole('button', { name: 'Sky Islands' })).toHaveFocus();
        await userEvent.keyboard('{Escape}');
        expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
    });

    // Arriving was the only thing that closed it, so the page already open left it up.
    it('closes from the tile of the page already open, without going there again', async () => {
        renderDock('/messages');
        await openSheet();
        await userEvent.click(screen.getByRole('button', { name: 'Messages' }));
        expect(screen.queryByRole('dialog', { name: 'All places' })).toBeNull();
        expect(screen.getByText('at /messages')).toBeInTheDocument();
    });

    it('closes when a dock key is pressed, Pets included', async () => {
        renderDock();
        await openSheet();
        await userEvent.click(screen.getByRole('button', { name: 'Pets' }));
        expect(party.openParty).toHaveBeenCalled();
        expect(screen.queryByRole('dialog', { name: 'All places' })).toBeNull();
    });
});
