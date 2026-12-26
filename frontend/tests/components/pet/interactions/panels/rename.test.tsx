import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
// The pet a page was opened for, as a pet's sheet on the Shore hands it over.
const location = { state: null as { petId?: string } | null };
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useLocation: () => location }));
vi.mock('@constants/routes', () => ({ HOME_PATH: '/dashboard' }));

vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: vi.fn() }));
const successAlert = vi.fn();
vi.mock('@hooks/useNoticeAlert', () => ({ useSuccessAlert: (...args: unknown[]) => successAlert(...args) }));

const renamePet = {
    mutate: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
    reset: vi.fn(),
    lifecycle: { phase: 'idle' },
};
let capturedOnSuccess: (() => void) | undefined;

/** Unix seconds, well past any test run: marks a pet as still cooling down. */
const FAR_FUTURE = 4_000_000_000;

const defaultPets = () => [
    { id: '1', name: 'Alpha', level: 2 },
    { id: '2', name: 'Beta', level: 5 },
];
const petList = {
    pets: defaultPets() as { id: string; name: string; level: number; chainLevel?: number; readyAt?: number }[],
    refetch: vi.fn(),
};
const capabilities = { renameMinLevel: 1, isConnected: true };

vi.mock('@shared/core', async () => ({
    ...(await import('../../../../../../shared/src/utils/pets/actions')),
    getPetAvatar: () => '🐉',
    // No art service in these tests: PetArt renders the emoji alone.
    petArtUrl: () => null,
    petKindName: () => 'Warrior',
    getRarityColor: () => '#7dd6ff',
    getXpNumbers: () => ({ xpCurrent: 10, xpMax: 100 }),
    getXpPercent: () => 10,
    useChainCapabilities: () => capabilities,
    usePetList: () => petList,
    useRenamePet: (opts: { onSuccess?: () => void }) => {
        capturedOnSuccess = opts?.onSuccess;
        return renamePet;
    },
}));

import RenamePanel from '@components/pet/interactions/panels/rename';

/**
 * Picks a pet from `PetPicker`: every pet is a visible portrait, so this is one click.
 */
async function choosePet(name: string) {
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(name) }));
}

beforeEach(() => {
    vi.clearAllMocks();
    capabilities.renameMinLevel = 1;
    renamePet.isPending = false;
    petList.pets = defaultPets();
});

describe('RenamePanel', () => {
    it('shows the ready pets as portraits to pick from', () => {
        render(<RenamePanel />);
        expect(screen.getByRole('radio', { name: /Alpha/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Beta/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Lv 5/ })).toBeInTheDocument();
    });

    it('keeps a pet below the rename level in the roster, and says why on the stage', async () => {
        capabilities.renameMinLevel = 3;
        render(<RenamePanel />);

        expect(screen.getByRole('radio', { name: /Alpha/ })).toBeInTheDocument();
        await choosePet('Alpha');
        expect(screen.getByRole('status')).toHaveTextContent('Renaming needs a level 3 pet. Train Alpha up first.');
        expect(screen.getByRole('button', { name: 'Change Name' })).toBeDisabled();
    });

    it('checks the level on chain, which the transaction does, not the battle level', async () => {
        capabilities.renameMinLevel = 2;
        petList.pets = [{ id: '3', name: 'Yasu', level: 6, chainLevel: 1 }];
        render(<RenamePanel />);
        await choosePet('Yasu');

        expect(screen.getByRole('status')).toHaveTextContent('level 1 on chain');
        expect(screen.getByRole('button', { name: 'Change Name' })).toBeDisabled();
    });

    it('does not hold back a pet resting from a battle, which renaming does not wait for', async () => {
        petList.pets = [{ id: '1', name: 'Alpha', level: 2, readyAt: FAR_FUTURE }];
        render(<RenamePanel />);
        await choosePet('Alpha');
        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), 'Gamma');
        expect(screen.getByRole('button', { name: 'Change Name' })).toBeEnabled();
    });

    it('says on the empty stage when no pet is high enough yet', () => {
        capabilities.renameMinLevel = 9;
        render(<RenamePanel />);
        expect(screen.getByText('Renaming needs a pet at level 9 on chain. Train one up first.')).toBeInTheDocument();
    });

    // The slot has to be occupied before a pet is chosen, or picking one grows the
    // panel and everything under it jumps.
    it('holds the pet slot with a placeholder before a pet is chosen', async () => {
        const { container } = render(<RenamePanel />);
        const slot = () => container.querySelector('.interaction-visual');
        expect(slot()).not.toBeNull();
        expect(within(slot() as HTMLElement).getByText('?')).toBeInTheDocument();

        await choosePet('Alpha');
        // Same slot, real pet in it: the name also shows on the dropdown trigger, so
        // this asks the slot specifically.
        expect(within(slot() as HTMLElement).queryByText('?')).toBeNull();
        expect(within(slot() as HTMLElement).getByText('Alpha')).toBeInTheDocument();
    });

    it('keeps the submit button disabled until a pet and a long enough name are provided', async () => {
        render(<RenamePanel />);
        const submit = screen.getByRole('button', { name: 'Change Name' });
        expect(submit).toBeDisabled();

        await choosePet('Alpha');
        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), 'G');
        // One letter: the rule beside the field is not met, so the key waits for it.
        expect(submit).toBeDisabled();

        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), 'amma');
        expect(submit).toBeEnabled();
    });

    it('counts bytes as the chains do, so a name too long to store is refused before the wallet', async () => {
        render(<RenamePanel />);
        await choosePet('Alpha');
        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), 'ルナルナルナルナルナルナ');

        expect(screen.getByText('Too long to keep on chain')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Change Name' })).toBeDisabled();
    });

    it('holds the roster and the name while a rename confirms', async () => {
        renamePet.isPending = true;
        render(<RenamePanel />);
        expect(screen.getByRole('radio', { name: /Alpha/ })).toBeDisabled();
        expect(screen.getByRole('textbox', { name: 'New name' })).toBeDisabled();
    });

    it('submits the rename mutation with the trimmed name', async () => {
        render(<RenamePanel />);

        await choosePet('Alpha');
        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), '  Gamma  ');
        await userEvent.click(screen.getByRole('button', { name: 'Change Name' }));

        expect(renamePet.reset).toHaveBeenCalled();
        expect(renamePet.mutate).toHaveBeenCalledWith({ petId: '1', name: 'Gamma' });
    });

    it('names the pet and the name that were sent once the rename settles, until the player moves on', async () => {
        render(<RenamePanel />);
        await choosePet('Alpha');
        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), 'Gamma');
        await userEvent.click(screen.getByRole('button', { name: 'Change Name' }));
        // Whatever is typed after sending is not what was carved.
        await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), 'Delta');

        act(() => {
            capturedOnSuccess?.();
        });

        // Raised as an alert over the page, not a ribbon in it.
        expect(successAlert).toHaveBeenLastCalledWith('Alpha is now called "Gamma".', 'Renamed');
        expect(petList.refetch).toHaveBeenCalled();

        await choosePet('Beta');
        expect(successAlert).toHaveBeenLastCalledWith(null, 'Renamed');
    });
});
