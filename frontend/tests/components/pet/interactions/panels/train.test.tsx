// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const mocks = vi.hoisted(() => ({
    errorAlert: vi.fn(),
    navigate: vi.fn(),
}));

// The pet a page was opened for, as a pet's sheet on the Shore hands it over.
const location = { state: null as { petId?: string } | null };
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate, useLocation: () => location }));
vi.mock('@constants/routes', () => ({ HOME_PATH: '/dashboard' }));
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: mocks.errorAlert }));
vi.mock('@components/ui/icon', () => ({
    default: () => null,
    CheckIcon: () => null,
    CoinsIcon: () => null,
    MuscleIcon: () => null,
}));
vi.mock('@constants/tones', () => ({ Tones: { Emerald: 'emerald' } }));
vi.mock('@components/common/transaction-status', () => ({ default: () => null }));
const train = {
    mutate: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
    lifecycle: { phase: 'idle' },
};
let capturedOnSuccess: (() => void) | undefined;
type TestPet = {
    id: string;
    name: string;
    chain?: 'evm' | 'solana';
    level: number;
    chainLevel?: number;
    readyAt?: number;
    trainReadyAt?: number;
};
const petList = {
    pets: [{ id: '1', name: 'Rex', level: 3 }] as TestPet[],
    refetch: vi.fn(),
};

vi.mock('@shared/core', async () => ({
    ...(await import('../../../../../../shared/src/utils/pets/actions')),
    ...(await import('../../../../../../shared/src/hooks/pets/usePetCooldowns')),
    useChainCapabilities: () => ({ isConnected: true }),
    getPetAvatar: () => '🐉',
    // No art service in these tests: PetArt renders the emoji alone.
    petArtUrl: () => null,
    petKindName: () => 'Warrior',
    getRarityColor: () => '#7dd6ff',
    getXpNumbers: () => ({ xpCurrent: 10, xpMax: 100 }),
    getXpPercent: () => 10,
    usePetList: () => petList,
    useFees: () => ({
        trainFee: 1000000000000000n,
        symbol: 'ETH',
        formatAmount: (v: bigint) => `${v} ETH`,
        formatAmountOnly: (v: bigint) => String(v),
    }),
    // Gene points come from the backend; these cases are about a training session.
    usePetGrowth: () => ({ growth: null, isLoading: false }),
    useTrainPet: (opts: { onSuccess?: () => void }) => {
        capturedOnSuccess = opts?.onSuccess;
        return train;
    },
}));

import TrainPanel from '@components/pet/interactions/panels/train';

beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(train, { isPending: false, error: null });
    petList.pets = [{ id: '1', name: 'Rex', level: 3, readyAt: 0 }];
    capturedOnSuccess = undefined;
    location.state = null;
});

/**
 * Picks a pet from `PetPicker`: every pet is a visible tile, so this is one click rather
 * than opening a menu first.
 */
async function choosePet(name: string) {
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(name) }));
}

describe('TrainPanel', () => {
    it('renders the pet selector', async () => {
        render(<TrainPanel />);
        expect(screen.getByRole('radio', { name: /Rex/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Lv 3/ })).toBeInTheDocument();
        expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('arrives with the pet it was opened for already chosen', () => {
        location.state = { petId: '1' };
        render(<TrainPanel />);
        expect(screen.getByRole('radio', { name: /Rex/ })).toBeChecked();
        expect(screen.getByRole('button', { name: /Train/ })).toBeEnabled();
    });

    it('arrives with nothing chosen when the pet it was opened for is not among the player pets', () => {
        location.state = { petId: '9' };
        render(<TrainPanel />);
        expect(screen.getByRole('radio', { name: /Rex/ })).not.toBeChecked();
        expect(screen.getByRole('button', { name: 'Train' })).toBeDisabled();
    });

    it('keeps a pet that is still resting from training, and says when it can train again', () => {
        const now = Math.floor(Date.now() / 1000);
        petList.pets = [{ id: '1', name: 'Rex', level: 3, readyAt: 0, trainReadyAt: now + 3 * 3600 + 10 * 60 + 30 }];
        location.state = { petId: '1' };
        render(<TrainPanel />);

        expect(screen.getByRole('radio', { name: /Rex/ })).toBeChecked();
        expect(screen.getByRole('status')).toHaveTextContent('Can train again in 3h 10m');
        expect(screen.getByRole('button', { name: 'Train' })).toBeDisabled();
    });

    it('does not offer a session to a pet at the level cap on chain, which would pay for no XP', () => {
        // Its battle level does not matter: the chain's `addXp` reads the chain level.
        petList.pets = [{ id: '1', name: 'Rex', chain: 'evm', level: 100, chainLevel: 100, readyAt: 0 }];
        location.state = { petId: '1' };
        render(<TrainPanel />);

        expect(screen.getByRole('status')).toHaveTextContent('Rex is level 100 on chain');
        expect(screen.getByRole('button', { name: 'Train' })).toBeDisabled();
    });

    it('still trains a pet one level below the cap', () => {
        petList.pets = [{ id: '1', name: 'Rex', chain: 'evm', level: 99, chainLevel: 99, readyAt: 0 }];
        location.state = { petId: '1' };
        render(<TrainPanel />);
        expect(screen.getByRole('button', { name: 'Train' })).toBeEnabled();
    });

    it('does not hold back a pet resting from a battle, which training does not wait for', async () => {
        const now = Math.floor(Date.now() / 1000);
        petList.pets = [{ id: '1', name: 'Rex', level: 3, readyAt: now + 3600 }];
        render(<TrainPanel />);
        await choosePet('Rex');
        expect(screen.getByRole('button', { name: 'Train' })).toBeEnabled();
    });

    it('disables the Train button when no pet is selected', () => {
        render(<TrainPanel />);
        expect(screen.getByRole('button', { name: 'Train' })).toBeDisabled();
    });

    it('calls mutate with the selected pet', async () => {
        render(<TrainPanel />);
        await choosePet('Rex');
        await userEvent.click(screen.getByRole('button', { name: /Train/ }));
        expect(train.mutate).toHaveBeenCalledWith({ petId: '1' });
    });

    it('refreshes the pets once training settles, with no success line left behind', async () => {
        render(<TrainPanel />);
        await choosePet('Rex');
        await userEvent.click(screen.getByRole('button', { name: 'Train' }));
        act(() => { capturedOnSuccess?.(); });
        expect(screen.queryByText('Pet trained successfully!')).toBeNull();
        expect(petList.refetch).toHaveBeenCalled();
    });

    it('celebrates the trained pet, and waits for the refreshed list before claiming any XP', async () => {
        render(<TrainPanel />);
        await choosePet('Rex');
        await userEvent.click(screen.getByRole('button', { name: 'Train' }));
        act(() => { capturedOnSuccess?.(); });

        const card = screen.getByRole('dialog', { name: 'Trained!' });
        expect(card).toHaveTextContent('Rex worked hard and earned XP');
        expect(card).toHaveTextContent('Counting the XP…');
    });

    it('shows Training… while pending, and holds the roster', () => {
        train.isPending = true;
        render(<TrainPanel />);
        expect(screen.getByRole('button', { name: 'Training…' })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Rex/ })).toBeDisabled();
    });

    it('shows one flat cost on EVM, in the coins, whatever the level', async () => {
        petList.pets = [{ id: '1', name: 'Rex', chain: 'evm', level: 9, chainLevel: 3, readyAt: 0 }];
        render(<TrainPanel />);
        await choosePet('Rex');
        expect(screen.getByText(/Cost:/)).toBeInTheDocument();
        expect(screen.getByText('1000000000000000 ETH')).toBeInTheDocument();
        expect(screen.getByText(/The fee is the same at every level/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Train' })).toBeInTheDocument();
    });

    it('scales the cost by the level on chain for a Solana pet', async () => {
        petList.pets = [{ id: '1', name: 'Rex', chain: 'solana', level: 9, chainLevel: 3, readyAt: 0 }];
        render(<TrainPanel />);
        await choosePet('Rex');
        // level 3: 10¹⁵ × (100 + 6) / 100
        expect(screen.getByText('1060000000000000 ETH')).toBeInTheDocument();
        expect(screen.getByText(/The fee rises with level/)).toBeInTheDocument();
    });
});
