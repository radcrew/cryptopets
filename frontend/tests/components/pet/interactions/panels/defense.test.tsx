// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const consent = {
    grant: vi.fn(async () => '0xhash' as string | null),
    revoke: vi.fn(async () => true),
    isPending: false,
    error: null as Error | null,
};
const authorizations = {
    status: { kind: 'none' } as { kind: string; authorizations?: unknown[] },
    refresh: vi.fn(),
    error: null as Error | null,
};
const session = { isAuthenticated: true, signAndLogin: vi.fn() };
/** A live grant as the server reads it back: every pet or the ones named, until a date. */
const grant = (over: Record<string, unknown> = {}) => ({
    authorizationHash: '0xa',
    allPets: false,
    petIds: [] as string[],
    minLevel: 1,
    maxLevel: 100,
    maxBattlesPerDay: 50,
    notBefore: 0,
    expiresAt: Date.UTC(2027, 0, 19) / 1000,
    rulesetHash: '0xr',
    isStale: false,
    createdAt: '',
    ...over,
});

vi.mock('@shared/core', () => ({
    getRarityColor: () => '#7dd6ff',
    useAuth: () => session,
    useBattleSession: () => ({ supported: false }),
    useChainCapabilities: () => ({ isConnected: true }),
    useDefenseAuthorization: () => consent,
    useDefenseAuthorizations: () => authorizations,
    usePetList: () => ({
        pets: [
            { id: '1', name: 'Rex', level: 3, rarity: 2 },
            { id: '2', name: 'Blaze', level: 5, rarity: 3 },
        ],
        isLoading: false,
    }),
}));
vi.mock('@hooks/useNotifyError', () => ({ useNotifyError: () => vi.fn() }));
const successAlert = vi.fn();
vi.mock('@hooks/useNoticeAlert', () => ({ useSuccessAlert: (...args: unknown[]) => successAlert(...args) }));
vi.mock('@components/pet/pet-art', () => ({ default: () => <span>art</span> }));

import DefensePanel from '@components/pet/interactions/panels/defense';

beforeEach(() => {
    vi.clearAllMocks();
    authorizations.status = { kind: 'none' };
    authorizations.error = null;
    session.isAuthenticated = true;
});

describe('DefensePanel, the guard post', () => {
    it('says whether the gate is open, closed, or out of date', () => {
        const { rerender } = render(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('The gate is closed');

        authorizations.status = { kind: 'active', authorizations: [grant({ allPets: true })] };
        rerender(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('The gate is open');

        authorizations.status = { kind: 'stale', authorizations: [grant({ isStale: true })] };
        rerender(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('Allow challenges again to restore it.');
    });

    it('offers Withdraw only while there is consent to withdraw', () => {
        const { rerender } = render(<DefensePanel />);
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeDisabled();

        authorizations.status = { kind: 'active', authorizations: [grant({ allPets: true })] };
        rerender(<DefensePanel />);
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled();

        authorizations.status = { kind: 'stale', authorizations: [grant({ isStale: true })] };
        rerender(<DefensePanel />);
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled();
    });

    it('allows every pet at once by default', async () => {
        render(<DefensePanel />);
        expect(screen.getByRole('radio', { name: /All my pets/ })).toHaveAttribute('aria-checked', 'true');
        await userEvent.click(screen.getByRole('button', { name: 'Allow Challenges' }));
        expect(consent.grant).toHaveBeenCalledWith({ allPets: true });
        // Raised as an alert over the page, not a ribbon in it.
        await vi.waitFor(() => expect(successAlert).toHaveBeenLastCalledWith('Every pet you own can now be challenged.'));
    });

    it('allows only the pets tapped in, and nothing until one is', async () => {
        render(<DefensePanel />);
        await userEvent.click(screen.getByRole('radio', { name: /Chosen pets/ }));
        const allow = screen.getByRole('button', { name: 'Allow Challenges' });
        expect(allow).toBeDisabled();

        const rex = screen.getByRole('button', { name: /Rex/ });
        await userEvent.click(rex);
        expect(rex).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(allow);
        expect(consent.grant).toHaveBeenCalledWith({ petIds: ['1'] });
    });

    it('writes the terms on a scroll, and keeps it sealed only for the terms that were signed', async () => {
        render(<DefensePanel />);
        expect(screen.getByRole('img', { name: 'Not sealed yet' })).toBeInTheDocument();
        expect(screen.getByText(/now and later, may be challenged/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Allow Challenges' }));
        expect(await screen.findByRole('img', { name: 'Sealed with your signature' })).toBeInTheDocument();

        // Choosing pets makes a new document: unsealed, and naming them.
        await userEvent.click(screen.getByRole('radio', { name: /Chosen pets/ }));
        await userEvent.click(screen.getByRole('button', { name: /Rex/ }));
        await userEvent.click(screen.getByRole('button', { name: /Blaze/ }));
        expect(screen.getByRole('img', { name: 'Not sealed yet' })).toBeInTheDocument();
        expect(screen.getByText('Rex and Blaze')).toBeInTheDocument();
    });

    it('starts from what was granted: the pets it covers, until when, with the scroll sealed', async () => {
        authorizations.status = { kind: 'active', authorizations: [grant({ petIds: ['2'] })] };
        render(<DefensePanel />);

        expect(screen.getByRole('radio', { name: /Chosen pets/ })).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByRole('button', { name: /Blaze/ })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('status')).toHaveTextContent(/Blaze can be challenged under the current rules until/);
        expect(screen.getByRole('img', { name: 'Sealed with your signature' })).toBeInTheDocument();

        // Different terms are a new document.
        await userEvent.click(screen.getByRole('button', { name: /Rex/ }));
        expect(screen.getByRole('img', { name: 'Not sealed yet' })).toBeInTheDocument();
    });

    it('asks a signed-out player to sign in, rather than asking for a signature that will fail', () => {
        session.isAuthenticated = false;
        render(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('Sign in to see whether your pets can be challenged.');
        expect(screen.queryByRole('button', { name: 'Allow Challenges' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    });

    it('says when the gate could not be read, with a key to try again', async () => {
        authorizations.error = new Error('Network Error');
        render(<DefensePanel />);
        expect(screen.getByRole('alert')).toHaveTextContent('We could not check whether your pets can be challenged.');
        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(authorizations.refresh).toHaveBeenCalled();
    });

    it("says, beside the arena, that it covers duels and where a team battle's defence is set", () => {
        render(<DefensePanel isStandaloneView={false} />);
        expect(screen.getByText(/This covers duels/)).toHaveTextContent('Team 3v3');
    });

    it('drips the seal while the wallet asks for the signature', async () => {
        let finish: (hash: string) => void = () => {};
        consent.grant.mockImplementationOnce(() => new Promise<string>((resolve) => (finish = resolve)));
        render(<DefensePanel />);
        await userEvent.click(screen.getByRole('button', { name: 'Allow Challenges' }));
        expect(screen.getByRole('img', { name: 'Sealing: confirm the signature in your wallet' })).toBeInTheDocument();

        await act(async () => finish('0xhash'));
        expect(screen.getByRole('img', { name: 'Sealed with your signature' })).toBeInTheDocument();
    });
});
