// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const state = vi.hoisted(() => ({
    isAuthenticated: true,
    status: { kind: 'none' } as { kind: string },
    sessionKey: null as object | null,
    grant: vi.fn(),
    approve: vi.fn(),
    refresh: vi.fn(),
}));

vi.mock('@shared/core', () => ({
    useAuth: () => ({ isAuthenticated: state.isAuthenticated }),
    useChainCapabilities: () => ({ isConnected: true, walletAddress: '0xAbC' }),
    useBattleConfig: () => ({ data: { enabled: true } }),
    usePetList: () => ({ pets: [{ id: '1' }] }),
    useDefenseAuthorizations: () => ({ status: state.status, refresh: state.refresh }),
    useDefenseAuthorization: () => ({ grant: state.grant, error: null }),
    useBattleSession: () => ({ supported: true, key: state.sessionKey, approve: state.approve, error: null }),
}));
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: vi.fn() }));
const successAlert = vi.fn();
vi.mock('@hooks/useNoticeAlert', () => ({ useSuccessAlert: (...args: unknown[]) => successAlert(...args) }));

import BattleReady from '@components/game/battle-ready';
import { readSealed } from '@components/game/battle-ready/sealed';

beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    // Past the title screen, as on any page but a first visit home.
    sessionStorage.setItem('cp.title.entered', 'true');
    state.isAuthenticated = true;
    state.status = { kind: 'none' };
    state.sessionKey = null;
    state.grant.mockResolvedValue('0xhash');
    state.approve.mockResolvedValue({ address: '0xkey' });
});

describe('BattleReady', () => {
    it('offers challenges and a battle session, both ticked, and signs them in turn', async () => {
        render(<BattleReady />);
        expect(await screen.findByRole('checkbox', { name: /Open all my pets to challenges/ })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: /Start battles without a wallet prompt/ })).toBeChecked();
        expect(screen.getByText(/Two free signatures/)).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Sign and play' }));
        expect(state.grant).toHaveBeenCalledWith({ allPets: true });
        expect(state.approve).toHaveBeenCalledOnce();
        expect(state.grant.mock.invocationCallOrder[0]).toBeLessThan(state.approve.mock.invocationCallOrder[0]!);
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(successAlert).toHaveBeenLastCalledWith(expect.stringMatching(/challenged.*wallet prompt/), 'Ready for battle');
    });

    // A player who keeps the gate sealed is not offered it again until they open it themselves.
    it('remembers a gate kept sealed, and asks only for the session then', async () => {
        render(<BattleReady />);
        await userEvent.click(await screen.findByRole('checkbox', { name: /Open all my pets to challenges/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Sign and play' }));
        expect(state.grant).not.toHaveBeenCalled();
        expect(state.approve).toHaveBeenCalledOnce();
        expect(readSealed('0xabc')).toBe(true);
    });

    it('offers nothing a player already has, nor anything to a sealed gate', () => {
        state.status = { kind: 'active' };
        state.sessionKey = { address: '0xkey' };
        render(<BattleReady />);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    // A refused request ends the session: the dialog closes rather than failing on every press,
    // and comes back once the player has signed in again.
    it('closes when the player is signed out, and offers itself again after signing back in', async () => {
        const { rerender } = render(<BattleReady />);
        expect(await screen.findByRole('dialog')).toBeTruthy();

        state.isAuthenticated = false;
        rerender(<BattleReady />);
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        state.isAuthenticated = true;
        rerender(<BattleReady />);
        expect(await screen.findByRole('button', { name: 'Sign and play' })).toBeInTheDocument();
    });

    it('stays quiet for the tab after "Not now", and waits for signing in', async () => {
        state.isAuthenticated = false;
        const { rerender } = render(<BattleReady />);
        expect(screen.queryByRole('dialog')).toBeNull();

        state.isAuthenticated = true;
        rerender(<BattleReady />);
        await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        rerender(<BattleReady />);
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
