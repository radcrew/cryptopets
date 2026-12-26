import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: vi.fn() }));
// A pet whose species has a pose sheet (every 3.0 pet) is drawn from it; the art service's
// address is null here, as it is with no service configured.
vi.mock('@components/pet/pet-art', () => ({
    default: ({ pet }: { pet: { name: string } }) => <span>{`${pet.name} from its pose sheet`}</span>,
    petSpecies: (pet: { speciesId?: number }) => (pet.speciesId != null ? 'manatee' : null),
    petImageUrl: () => null,
}));

const createPet = {
    mutate: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
    reset: vi.fn(),
    lifecycle: { phase: 'idle' },
};
let capturedOnSuccess: (() => void) | undefined;
const petList = { pets: [] as { id: string; name: string; chain: string; dna: bigint; assetKey?: string; speciesId?: number }[], refetch: vi.fn() };
const capabilities = { isConnected: true, kind: 'solana' };
const fees = {
    nextMintFee: 10n as bigint | undefined,
    entropyFee: undefined as bigint | undefined,
};
/** The EVM async-mint flags, mutable so a test can leave one stuck on. */
const asyncFlags = { isAwaitingFulfillment: false, isSettling: false };

vi.mock('@shared/core', async () => ({
    ...(await import('../../../../../shared/src/utils/pets/actions')),
    useAuth: () => ({
        isAuthenticated: true,
        isSigning: false,
        isVerifying: false,
        isNonceLoading: false,
        signAndLogin: vi.fn(),
    }),
    useChainCapabilities: () => capabilities,
    usePetList: () => petList,
    // The starter pack is offered only to a wallet that may still buy it; these cases are about
    // summoning one pet, so the pack stays out of the way.
    useStarterPack: () => ({ status: 'unavailable', cost: undefined, packFee: undefined, entropyFee: undefined, request: vi.fn(), settle: vi.fn(), cancel: vi.fn(), cancelAt: null, knowsRequest: false, busy: null, error: null, reset: vi.fn() }),
    useFees: () => ({
        ...fees,
        symbol: capabilities.kind === 'evm' ? 'ETH' : 'SOL',
        formatAmount: (v: bigint) => `${v} ${capabilities.kind === 'evm' ? 'wei' : 'lamports'}`,
        formatAmountOnly: (v: bigint) => String(v),
    }),
    useCreatePet: (opts: { onSuccess?: () => void }) => {
        capturedOnSuccess = opts?.onSuccess;
        return { ...createPet, ...asyncFlags };
    },
}));

import CreatePetModal from '@components/pet/creation/create-pet-modal';

const renderModal = (isOpen = true, onClose = vi.fn()) => {
    render(<CreatePetModal isOpen={isOpen} onClose={onClose} />);
    return onClose;
};

beforeEach(() => {
    vi.clearAllMocks();
    capabilities.isConnected = true;
    capabilities.kind = 'solana';
    fees.nextMintFee = 10n;
    fees.entropyFee = undefined;
    petList.pets = [];
    createPet.isPending = false;
    asyncFlags.isAwaitingFulfillment = false;
    asyncFlags.isSettling = false;
});

describe('CreatePetModal', () => {
    it('renders nothing when closed', () => {
        const { container } = render(<CreatePetModal isOpen={false} onClose={vi.fn()} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('shows the form when open', () => {
        renderModal();
        expect(screen.getByRole('heading', { name: /Summon a Pet/ })).toBeInTheDocument();
        expect(screen.getByPlaceholderText('Enter pet name...')).toBeInTheDocument();
    });

    it('keeps submit disabled without a name', () => {
        renderModal();
        expect(screen.getByRole('button', { name: /Create Pet/ })).toBeDisabled();
    });

    it('keeps submit disabled when the wallet is not connected', async () => {
        capabilities.isConnected = false;
        renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), 'Sparky');
        expect(screen.getByRole('button', { name: /Create Pet/ })).toBeDisabled();
    });

    it('creates a pet with the trimmed name', async () => {
        renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), '  Sparky  ');
        await userEvent.click(screen.getByRole('button', { name: /Create Pet/ }));

        expect(createPet.mutate).toHaveBeenCalledWith({ name: 'Sparky' });
    });

    // Art is generated on first request, so closing on settlement would drop the
    // player back to a card showing an emoji for the next several seconds. The
    // dialog waits instead, and the player dismisses it.
    it('shows success and stays open once settled, so the pet can be seen', async () => {
        const onClose = renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), 'Sparky');

        act(() => {
            capturedOnSuccess?.();
        });

        expect(screen.getByText('Pet "Sparky" created successfully!')).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('closes on Done once the pet has settled', async () => {
        const onClose = renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), 'Sparky');

        act(() => {
            capturedOnSuccess?.();
        });
        await userEvent.click(screen.getByRole('button', { name: 'Done' }));

        expect(createPet.reset).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    });

    // The art service's picture of a 3.0 pet is its NFT image, framed and composed, and an older
    // painting took its animal from the DNA rather than the species: neither was the pet the
    // player then met on the islands.
    it('shows the new pet as the game draws it, from its species pose sheet', async () => {
        capabilities.kind = 'evm';
        fees.entropyFee = 5n;
        renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), 'Spring');
        await userEvent.click(screen.getByRole('button', { name: /Create Pet/ }));

        petList.pets = [{ id: '7', name: 'Spring', chain: 'evm', dna: 1n, speciesId: 82 }];
        act(() => {
            capturedOnSuccess?.();
        });

        expect(screen.getByText('Spring from its pose sheet')).toBeInTheDocument();
        expect(screen.queryByText('?')).toBeNull();
    });

    it('shows a placeholder until the pet exists, since its DNA is not fixed yet', () => {
        renderModal();
        expect(screen.getByText('?')).toBeInTheDocument();
    });

    // The in-progress guard exists to stop a mid-flight mint being discarded
    // with its fee spent. Once the pet has settled it protects nothing, and a
    // flag still set at that point trapped the dialog: neither Done nor the
    // close button did anything and the pet could not be dismissed.
    it('still closes after settling when an in-progress flag is stuck on', async () => {
        const onClose = renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), 'Sparky');

        asyncFlags.isSettling = true;
        act(() => {
            capturedOnSuccess?.();
        });

        await userEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onClose).toHaveBeenCalledOnce();
    });

    // The dialog stays mounted while hidden, so the hook watching the mint keeps running:
    // closing hides it and leaves the mint alone, and the pet still arrives.
    it('hides without resetting while a mint is in flight, and says the pet will still arrive', async () => {
        asyncFlags.isAwaitingFulfillment = true;
        const onClose = renderModal();
        expect(screen.getByText(/the pet will still arrive/)).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Close modal' }));

        expect(onClose).toHaveBeenCalledOnce();
        expect(createPet.reset).not.toHaveBeenCalled();
    });

    it('asks for the mint fee and the randomness fee together on EVM, as the wallet will', () => {
        capabilities.kind = 'evm';
        fees.entropyFee = 5n;
        renderModal();

        expect(screen.getByText('15 wei')).toBeInTheDocument();
        expect(screen.getByText(/10 wei to summon, plus 5 wei/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Create Pet' })).toBeInTheDocument();
    });

    it('refuses a name longer than the chain can keep in 32 bytes', async () => {
        renderModal();
        await userEvent.type(screen.getByPlaceholderText('Enter pet name...'), 'ルナルナルナルナルナルナ');

        expect(screen.getByRole('alert')).toHaveTextContent(/too long/);
        expect(screen.getByRole('button', { name: /Create Pet/ })).toBeDisabled();
    });

    it('names the dialog by its title', () => {
        renderModal();
        expect(screen.getByRole('dialog', { name: /Summon a Pet/ })).toBeInTheDocument();
    });

    it('closes and resets via the close button', async () => {
        const onClose = renderModal();
        await userEvent.click(screen.getByRole('button', { name: 'Close modal' }));

        expect(createPet.reset).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledOnce();
    });
});
