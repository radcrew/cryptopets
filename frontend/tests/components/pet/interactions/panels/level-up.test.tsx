import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
// The pet a page was opened for, as a pet's sheet on the Shore hands it over.
const location = { state: null as { petId?: string } | null };
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useLocation: () => location }));
vi.mock('@constants/routes', () => ({ HOME_PATH: '/dashboard' }));

const errorAlert = vi.hoisted(() => vi.fn());
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: errorAlert }));

const levelUpPet = {
    mutate: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
    reset: vi.fn(),
    lifecycle: { phase: 'idle' },
};
let capturedOnSuccess: (() => void) | undefined;

type TestPet = { id: string; name: string; level: number; chain: 'evm' | 'solana'; chainLevel?: number };
const petList = {
    pets: [] as TestPet[],
    refetch: vi.fn(),
};
const capabilities = { isConnected: true };
const fees = { levelUpFee: 1000n as bigint | undefined };

vi.mock('@shared/core', async () => ({
    ...(await import('../../../../../../shared/src/utils/ethereum/fees')),
    ...(await import('../../../../../../shared/src/utils/pets/actions')),
    getPetAvatar: () => '🐉',
    // No art service in these tests: PetArt renders the emoji alone.
    petArtUrl: () => null,
    petKindName: () => 'Warrior',
    getRarityColor: () => '#7dd6ff',
    getXpNumbers: () => ({ xpCurrent: 10, xpMax: 100 }),
    getXpPercent: () => 10,
    useChainCapabilities: () => capabilities,
    useFees: () => ({
        levelUpFee: fees.levelUpFee,
        symbol: 'ETH',
        formatAmount: (v: bigint) => `${v} wei`,
        formatAmountOnly: (v: bigint) => String(v),
    }),
    usePetList: () => petList,
    useLevelUpPet: (opts: { onSuccess?: () => void }) => {
        capturedOnSuccess = opts?.onSuccess;
        return levelUpPet;
    },
    useSyncMetadata: () => ({ sync: vi.fn(), isPending: false, error: null }),
}));

import LevelUpPanel from '@components/pet/interactions/panels/level-up';

beforeEach(() => {
    vi.clearAllMocks();
    location.state = null;
    capabilities.isConnected = true;
    fees.levelUpFee = 1000n;
    levelUpPet.isPending = false;
    petList.pets = [
        { id: '1', name: 'Alpha', level: 2, chain: 'evm' },
        { id: '2', name: 'Beta', level: 5, chain: 'evm' },
    ];
});

/**
 * Picks a pet from `PetPicker`: every pet is a visible tile, so this is one click on the
 * tile rather than opening anything.
 */
async function choosePet(name: string) {
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(name) }));
}

describe('LevelUpPanel', () => {
    it('shows every pet as a tile, with no menu to open', () => {
        render(<LevelUpPanel />);

        expect(screen.getByRole('radio', { name: /Alpha/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Beta/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Lv 2/ })).toBeInTheDocument();
        expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('marks only the chosen pet as selected', async () => {
        render(<LevelUpPanel />);
        await choosePet('Beta');

        expect(screen.getByRole('radio', { name: /Beta/ })).toBeChecked();
        expect(screen.getByRole('radio', { name: /Alpha/ })).not.toBeChecked();
    });

    it('says just "Level up" before a pet is chosen, with no fee guessed', () => {
        render(<LevelUpPanel />);
        expect(screen.getByRole('button', { name: 'Level up' })).toBeDisabled();
        expect(screen.queryByText(/wei/)).toBeNull();
    });

    it('shows the fee once, in the coins, scaled by the level on EVM', async () => {
        render(<LevelUpPanel />);
        await choosePet('Beta');

        // level 5: 1000 × (100 + 4²) / 100
        expect(screen.getByText('1160 wei')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Level up' })).toBeEnabled();
        expect(screen.getByText(/The fee rises with level/)).toBeInTheDocument();
    });

    it('charges the flat fee on Solana, and does not say it rises', async () => {
        petList.pets = [{ id: '9', name: 'Sol', level: 5, chain: 'solana' }];
        render(<LevelUpPanel />);
        await choosePet('Sol');

        expect(screen.getByText('1000 wei')).toBeInTheDocument();
        expect(screen.queryByText(/rises with level/)).toBeNull();
    });

    it('prices from the level on chain, which the transaction uses', async () => {
        petList.pets = [{ id: '3', name: 'Yasu', level: 4, chainLevel: 5, chain: 'evm' }];
        render(<LevelUpPanel />);
        await choosePet('Yasu');

        expect(screen.getByText('1160 wei')).toBeInTheDocument();
    });

    it('refuses a pet whose battles took it above its level on chain, and says why', async () => {
        petList.pets = [{ id: '3', name: 'Yasu', level: 6, chainLevel: 1, chain: 'evm' }];
        render(<LevelUpPanel />);
        await choosePet('Yasu');

        expect(screen.getByRole('status')).toHaveTextContent('Yasu is level 6 from battles');
        expect(screen.getByRole('button', { name: 'Level up' })).toBeDisabled();
        expect(screen.queryByText(/wei/)).toBeNull();
    });

    it('stops at the highest level', async () => {
        petList.pets = [{ id: '4', name: 'Max', level: 100, chain: 'evm' }];
        render(<LevelUpPanel />);
        await choosePet('Max');

        expect(screen.getByRole('status')).toHaveTextContent('highest level');
        expect(screen.getByRole('button', { name: 'Level up' })).toBeDisabled();
    });

    it('keeps a pet handed over from its sheet chosen, even one that cannot level up', () => {
        petList.pets = [{ id: '4', name: 'Max', level: 100, chain: 'evm' }];
        location.state = { petId: '4' };
        render(<LevelUpPanel />);

        expect(screen.getByRole('radio', { name: /Max/ })).toBeChecked();
        expect(screen.getByRole('status')).toHaveTextContent('highest level');
    });

    it('submits the level-up mutation for the chosen pet', async () => {
        render(<LevelUpPanel />);
        await choosePet('Beta');
        await userEvent.click(screen.getByRole('button', { name: 'Level up' }));

        expect(levelUpPet.reset).toHaveBeenCalled();
        expect(levelUpPet.mutate).toHaveBeenCalledWith({ petId: '2' });
    });

    it('holds the roster while a level-up confirms', () => {
        levelUpPet.isPending = true;
        render(<LevelUpPanel />);
        expect(screen.getByRole('radio', { name: /Alpha/ })).toBeDisabled();
    });

    it('celebrates the pet the level-up was sent for, at the level the refreshed chain reports', async () => {
        const { rerender } = render(<LevelUpPanel />);
        await choosePet('Beta');
        await userEvent.click(screen.getByRole('button', { name: 'Level up' }));
        // Another pet chosen while it confirms is not the one celebrated.
        levelUpPet.isPending = false;

        act(() => {
            capturedOnSuccess?.();
        });
        expect(petList.refetch).toHaveBeenCalled();
        expect(screen.getByRole('dialog', { name: 'Level up!' })).toHaveTextContent('Counting its new level');

        petList.pets = [
            { id: '1', name: 'Alpha', level: 2, chain: 'evm' },
            { id: '2', name: 'Beta', level: 6, chain: 'evm' },
        ];
        rerender(<LevelUpPanel />);
        expect(screen.getByRole('dialog', { name: 'Level up!' })).toHaveTextContent('Beta reached level 6');
        // No success line repeating it, left behind after the card closes.
        expect(screen.queryByText('Pet leveled up successfully!')).toBeNull();

        await userEvent.click(screen.getByRole('button', { name: 'Nice!' }));
        expect(screen.queryByRole('dialog', { name: 'Level up!' })).toBeNull();
    });

    it('raises a failed level-up as a game alert', () => {
        render(<LevelUpPanel />);
        expect(errorAlert).toHaveBeenCalledWith(null, 'level-up', expect.any(String));
    });
});
