import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { parseEther } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The stud fee the chain reads for the chosen pet; a save moves it, as the refetch would. */
const fee = vi.hoisted(() => ({ current: 1_000_000_000_000_000n as bigint | undefined }));
const allocate = vi.hoisted(() => vi.fn());

vi.mock('@shared/core', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useChainCapabilities: () => ({ activeKind: 'evm' }),
    usePetList: () => ({ pets: [{ id: '4', chain: 'evm', name: 'Spring', dna: 1n, level: 3, rarity: 1 }] }),
    useFees: () => ({ formatAmount: (v: bigint) => `${v} wei` }),
    useStudFeeFor: () => fee.current,
    useSetStudFee: () => ({
        setFee: async (_petId: string, next: bigint) => {
            fee.current = next;
        },
        isPending: false,
        error: null,
        reset: vi.fn(),
    }),
    useAllocateGenes: () => ({ allocate, isPending: false, error: null, reset: vi.fn() }),
}));
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: vi.fn() }));

import StudFeeSetter from '@components/pet/interactions/panels/breed/parts/stud-fee-setter';
import GenePoints from '@components/pet/interactions/panels/train/gene-points';
import { petGrowth } from '@shared/core';

beforeEach(() => {
    fee.current = parseEther('0.001');
});

describe('the stud fee dialog', () => {
    // Saving refreshes the fee read, and the dialog reset itself on every new fee: "Saved." went
    // away the moment the new fee arrived.
    it('keeps "Saved." once the saved fee comes back from the chain', async () => {
        const user = userEvent.setup();
        const { rerender } = render(<StudFeeSetter />);
        await user.click(screen.getByRole('button', { name: 'Stud fees' }));
        const field = screen.getByLabelText('New fee in ETH');
        await user.clear(field);
        await user.type(field, '0.002');
        await user.click(screen.getByRole('button', { name: 'Save fee' }));
        rerender(<StudFeeSetter />);

        expect(screen.getByRole('status')).toHaveTextContent('Saved.');
        expect(field).toHaveValue('0.002');
    });
});

describe('the gene spend confirmation', () => {
    it('takes focus on Back, the safe answer, since a spend is never refunded', async () => {
        const user = userEvent.setup();
        const pet = { id: '4', chain: 'evm', name: 'Spring', dna: 1n, level: 3, rarity: 1 } as never;
        render(<GenePoints pet={pet} growth={petGrowth({ dna: 1n, level: 3, rarity: 1 })} isOpen onClose={vi.fn()} />);
        await user.click(screen.getByRole('button', { name: 'One point more on ATK' }));
        await user.click(screen.getByRole('button', { name: 'Spend 1' }));

        const confirm = screen.getByRole('alertdialog', { name: 'Confirm spending gene points' });
        expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus();
        expect(confirm).toContainElement(document.activeElement as HTMLElement);
        await act(async () => {
            await user.click(screen.getByRole('button', { name: 'Back' }));
        });
        expect(screen.queryByRole('alertdialog')).toBeNull();
    });
});
