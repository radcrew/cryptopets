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
const authorizations = { status: { kind: 'none' } as { kind: string }, refresh: vi.fn() };

vi.mock('@shared/core', () => ({
    getRarityColor: () => '#7dd6ff',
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
vi.mock('@components/pet/pet-art', () => ({ default: () => <span>art</span> }));

import DefensePanel from '@components/pet/interactions/panels/defense';

beforeEach(() => {
    vi.clearAllMocks();
    authorizations.status = { kind: 'none' };
});

describe('DefensePanel, the guard post', () => {
    it('says whether the gate is open, closed, or out of date', () => {
        const { rerender } = render(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('The gate is closed');

        authorizations.status = { kind: 'active' };
        rerender(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('The gate is open');

        authorizations.status = { kind: 'stale' };
        rerender(<DefensePanel />);
        expect(screen.getByRole('status')).toHaveTextContent('Allow challenges again to restore it.');
    });

    it('offers Withdraw only while there is consent to withdraw', () => {
        const { rerender } = render(<DefensePanel />);
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeDisabled();

        authorizations.status = { kind: 'active' };
        rerender(<DefensePanel />);
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled();

        authorizations.status = { kind: 'stale' };
        rerender(<DefensePanel />);
        expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled();
    });

    it('allows every pet at once by default', async () => {
        render(<DefensePanel />);
        expect(screen.getByRole('radio', { name: /All my pets/ })).toHaveAttribute('aria-checked', 'true');
        await userEvent.click(screen.getByRole('button', { name: 'Allow Challenges' }));
        expect(consent.grant).toHaveBeenCalledWith({ allPets: true });
        expect(await screen.findByText('Every pet you own can now be challenged.')).toBeInTheDocument();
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
