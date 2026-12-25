import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: vi.fn() }));

const isValid = vi.fn();
const capabilities = {
    activeKind: 'evm',
    address: { placeholder: '0x… address', label: 'Recipient address', isValid: (a: string) => isValid(a) },
    chainLabel: 'Ethereum',
    walletAddress: '0xself',
};
/** Defaults to "answered, no gear", which is the case every pre-existing test assumes. */
const petEquipment = { equipped: [] as { slot: number; item: unknown }[], isSuccess: true, isLoading: false };
const auth = { isAuthenticated: true };
const marriageInfo = { isMarried: false };
const transferPet = {
    mutate: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
    reset: vi.fn(),
    lifecycle: { phase: 'idle' },
};
let capturedOnSuccess: (() => void) | undefined;
const petList = { pets: [{ id: '7', name: 'Sparky' }], refetch: vi.fn() };

vi.mock('@shared/core', () => ({
    useAuth: () => auth,
    useMarriageInfo: () => marriageInfo,
    useChainCapabilities: () => capabilities,
    usePetList: () => petList,
    usePetEquipment: () => petEquipment,
    getRarityColor: () => '#7dd6ff',
    getRarityName: () => 'Rare',
    getItemRarityColor: () => '#7dd6ff',
    SLOT: { weapon: 0, armor: 1, trinket: 2 },
    useTransferPet: (opts: { onSuccess?: () => void }) => {
        capturedOnSuccess = opts?.onSuccess;
        return transferPet;
    },
}));

import SendPetModal from '@components/pet/transfer/send-pet-modal';

const pet = { name: 'Sparky', dna: 123n, level: 4, rarity: 2 };
const renderModal = (isOpen = true, onClose = vi.fn()) => {
    render(<SendPetModal isOpen={isOpen} onClose={onClose} pet={pet} petId={7n} />);
    return onClose;
};

beforeEach(() => {
    vi.clearAllMocks();
    isValid.mockReturnValue(true);
    transferPet.isPending = false;
    petEquipment.equipped = [];
    petEquipment.isSuccess = true;
    petEquipment.isLoading = false;
    auth.isAuthenticated = true;
    marriageInfo.isMarried = false;
});

describe('SendPetModal', () => {
    it('renders nothing when closed', () => {
        const { container } = render(
            <SendPetModal isOpen={false} onClose={vi.fn()} pet={pet} petId={7n} />,
        );
        expect(container).toBeEmptyDOMElement();
    });

    it('shows the pet preview and recipient label when open', () => {
        renderModal();
        expect(screen.getByRole('heading', { name: 'Send Pet' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Sparky' })).toBeInTheDocument();
        expect(screen.getByText('123')).toBeInTheDocument();
        expect(screen.getByText('Recipient address')).toBeInTheDocument();
    });

    it('rejects an empty recipient', async () => {
        renderModal();
        await userEvent.type(screen.getByRole('textbox'), '   ');
        await userEvent.click(screen.getByRole('button', { name: 'Send Pet' }));

        expect(screen.getByRole('alert')).toHaveTextContent('Please enter a recipient address');
        expect(transferPet.mutate).not.toHaveBeenCalled();
    });

    it('rejects an address that fails chain validation', async () => {
        isValid.mockReturnValue(false);
        renderModal();
        await userEvent.type(screen.getByRole('textbox'), 'not-an-address');
        await userEvent.click(screen.getByRole('button', { name: 'Send Pet' }));

        expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid Ethereum address');
    });

    it('rejects sending a pet to yourself', async () => {
        renderModal();
        await userEvent.type(screen.getByRole('textbox'), '0xSELF');
        await userEvent.click(screen.getByRole('button', { name: 'Send Pet' }));

        expect(screen.getByRole('alert')).toHaveTextContent('You cannot send a pet to yourself');
    });

    it('transfers to a valid recipient', async () => {
        renderModal();
        await userEvent.type(screen.getByRole('textbox'), '0xrecipient');
        await userEvent.click(screen.getByRole('button', { name: 'Send Pet' }));

        expect(transferPet.mutate).toHaveBeenCalledWith({ to: '0xrecipient', petId: '7' });
    });

    it('refetches and closes once the transfer settles', () => {
        const onClose = renderModal();

        act(() => {
            capturedOnSuccess?.();
        });

        expect(petList.refetch).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    });

    it('says before sending that a married pet leaves its marriage behind', () => {
        marriageInfo.isMarried = true;
        renderModal();
        expect(screen.getByText('Sending ends its marriage')).toBeInTheDocument();
    });

    it('is named by its title', () => {
        renderModal();
        expect(screen.getByRole('dialog', { name: 'Send Pet' })).toBeInTheDocument();
    });

    it('closes via the cancel button', async () => {
        const onClose = renderModal();
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onClose).toHaveBeenCalledOnce();
    });
});

// PetCore refuses to move a pet with a filled slot ("Unequip items before transferring"),
// so these are not advice — they are the reason the send would fail, surfaced before the
// wallet opens instead of after a rejected transaction.
describe('SendPetModal equipment warning', () => {
    const blade = { itemType: '1', name: 'Iron Fang', rarity: 1 };
    const vest = { itemType: '10', name: 'Hide Vest', rarity: 3 };

    it('names every item standing in the way', () => {
        petEquipment.equipped = [
            { slot: 0, item: blade },
            { slot: 1, item: vest },
        ];
        renderModal();

        expect(screen.getByText('Unequip before sending')).toBeInTheDocument();
        expect(screen.getByText('Iron Fang')).toBeInTheDocument();
        expect(screen.getByText('Hide Vest')).toBeInTheDocument();
        expect(screen.getByText('Weapon')).toBeInTheDocument();
        expect(screen.getByText('Armor')).toBeInTheDocument();
    });

    // The chain rejects this send, so letting it through only spends gas to reach the same
    // answer with a worse message.
    it('disables the send while gear is on', async () => {
        petEquipment.equipped = [{ slot: 0, item: blade }];
        renderModal();

        await userEvent.type(screen.getByRole('textbox'), '0xrecipient');
        expect(screen.getByRole('button', { name: 'Send Pet' })).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: 'Send Pet' }));
        expect(transferPet.mutate).not.toHaveBeenCalled();
    });

    it('stays quiet for a pet with nothing equipped', () => {
        renderModal();
        expect(screen.queryByText('Unequip before sending')).not.toBeInTheDocument();
        expect(screen.queryByText(/Could not check/)).not.toBeInTheDocument();
    });

    // An unanswered read returns an empty list exactly like a bare pet. It must warn, but it
    // must NOT disable: a backend outage would otherwise make every pet look untransferable,
    // and the chain is the thing that actually decides.
    it('warns but still allows the send when the equipment read has not answered', async () => {
        petEquipment.isSuccess = false;
        renderModal();

        expect(screen.getByText(/Could not check this pet’s equipment/)).toBeInTheDocument();
        expect(screen.queryByText('Unequip before sending')).not.toBeInTheDocument();

        await userEvent.type(screen.getByRole('textbox'), '0xrecipient');
        await userEvent.click(screen.getByRole('button', { name: 'Send Pet' }));
        expect(transferPet.mutate).toHaveBeenCalledWith({ to: '0xrecipient', petId: '7' });
    });

    it('says the gear is being checked while the read is on its way, not that it failed', () => {
        petEquipment.isSuccess = false;
        petEquipment.isLoading = true;
        renderModal();
        expect(screen.getByText('Checking gear…')).toBeInTheDocument();
        expect(screen.queryByText(/Could not check/)).toBeNull();
    });

    it('asks a signed-out player to sign in to see the gear, rather than calling it a failure', () => {
        auth.isAuthenticated = false;
        petEquipment.isSuccess = false;
        renderModal();
        expect(screen.getByText(/Sign in to see whether this pet is wearing gear/)).toBeInTheDocument();
        expect(screen.queryByText(/Could not check/)).toBeNull();
    });
});
