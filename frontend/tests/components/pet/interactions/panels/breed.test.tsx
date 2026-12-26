import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
// The pet a page was opened for, as a pet's sheet on the Shore hands it over.
const location = { state: null as { petId?: string } | null };
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useLocation: () => location }));
vi.mock('@constants/routes', () => ({ HOME_PATH: '/dashboard', MARRIAGE_PATH: '/marriage' }));
const errorAlert = vi.hoisted(() => vi.fn());
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: errorAlert }));
const infoAlert = vi.hoisted(() => vi.fn());
vi.mock('@hooks/useNoticeAlert', () => ({ useInfoAlert: infoAlert }));

const breed = {
    mutate: vi.fn(),
    clearErrors: vi.fn(),
    reset: vi.fn(),
    error: null,
    isPending: false,
    isAwaitingFulfillment: false,
    hash: undefined as string | undefined,
    lifecycle: { phase: 'idle' },
};
let capturedOnSuccess: ((arg: { name: string }) => void) | undefined;

const DEFAULT_PETS = [
    { id: '1', name: 'Alpha', level: 2, readyAt: 0 },
    { id: '2', name: 'Beta', level: 5, readyAt: 0 },
];
const petList = {
    pets: [...DEFAULT_PETS] as Array<{
        id: string;
        name: string;
        level: number;
        readyAt?: number;
        breedReadyAt?: number;
        spouseId?: number;
        parent1Id?: string;
        parent2Id?: string;
        generation?: number;
    }>,
    refetch: vi.fn(),
};
const capabilities = { randomness: { provider: 'vrf' }, kind: 'solana', activeKind: 'solana', isConnected: true };
const fees = {
    breedFee: undefined as bigint | undefined,
    entropyFee: undefined as bigint | undefined,
    studFee: undefined as bigint | undefined,
};
const marriages = { isLoading: false, error: null as Error | null };
// The spouse pet's own stud fee, as `useStudFeeFor` reads it for the pet it is given.
const studFeeFor = vi.fn((petId?: string | null) => (petId ? fees.studFee : undefined));

vi.mock('@shared/core', async () => ({
    ...(await import('../../../../../../shared/src/utils/pets/actions')),
    ...(await import('../../../../../../shared/src/hooks/pets/usePetCooldowns')),
    shortHash: (await import('../../../../../../shared/src/utils/common/address')).shortHash,
    // DNA-derived helpers stubbed so the parent/DNA cards render without real DNA.
    getPetAvatar: () => '🐉',
    // No art service in these tests: PetArt renders the emoji alone.
    petArtUrl: () => null,
    petKindName: () => 'Warrior',
    getPetProperties: () => ({ life: 70, attack: 50, defense: 40, intelligence: 60 }),
    getRarityColor: () => '#8aa0ff',
    getRarityName: () => 'Common',
    getGeneration: () => 1,
    getXpNumbers: () => ({ xpCurrent: 10, xpMax: 100 }),
    getXpPercent: () => 10,
    useChainCapabilities: () => capabilities,
    usePetList: () => petList,
    useFees: () => ({
        ...fees,
        symbol: 'ETH',
        formatAmount: (v: bigint) => `${v} wei`,
        formatAmountOnly: (v: bigint) => String(v),
    }),
    useApiClient: () => ({ defaults: { baseURL: '' }, post: vi.fn() }),
    useStudFeeFor: (petId?: string | null) => studFeeFor(petId),
    useSetStudFee: () => ({ setFee: vi.fn(), isPending: false, error: null, reset: vi.fn() }),
    useSpousePet: () => ({ name: undefined, level: undefined }),
    // Parents outside the player's list are named from the roster; these tests breed their own.
    usePetNames: () => new Map(),
    // Married by the pet's own spouseId, as Solana reads it.
    useMarriageStatuses: (pets: { id: string; spouseId?: number }[]) => ({
        byPet: new Map(
            pets.map((p) => [p.id, { spouseId: p.spouseId ? String(p.spouseId) : null, cooldownUntil: 0, proposing: false }]),
        ),
        isLoading: marriages.isLoading,
        error: marriages.error,
        refetch: vi.fn(),
    }),
    usePendingBreed: () => ({ isPending: false }),
    useBreedRelationCheck: () => ({ areRelated: false }),
    useBreedPets: (opts: { onSuccess?: (arg: { name: string }) => void }) => {
        capturedOnSuccess = opts?.onSuccess;
        return breed;
    },
}));

vi.mock('@tanstack/react-query', () => ({
    useQuery: () => ({ data: undefined, isLoading: false, error: null }),
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@components/pet/interactions/panels/breed/parts/pending-breed-notice', () => ({
    default: () => null,
}));
vi.mock('@components/pet/interactions/panels/breed/parts/stud-fee-balance', () => ({
    default: () => null,
}));

import BreedPanel from '@components/pet/interactions/panels/breed';

beforeEach(() => {
    vi.clearAllMocks();
    capabilities.randomness.provider = 'vrf';
    capabilities.activeKind = 'solana';
    capabilities.isConnected = true;
    fees.breedFee = undefined;
    fees.entropyFee = undefined;
    fees.studFee = undefined;
    marriages.isLoading = false;
    marriages.error = null;
    location.state = null;
    Object.assign(breed, { isPending: false, isAwaitingFulfillment: false, hash: undefined });
    petList.pets = [...DEFAULT_PETS];
});

describe('BreedPanel — My Pets tab (cycle selectors)', () => {
    it('auto-selects the first two pets and breeds them with a trimmed name', async () => {
        render(<BreedPanel />);

        // Both parents are pre-filled: Alpha is chosen in the first roster, Beta in the second.
        const first = screen.getByRole('radiogroup', { name: 'Choose the first parent' });
        const second = screen.getByRole('radiogroup', { name: 'Choose the second parent' });
        expect(within(first).getByRole('radio', { name: /Alpha/ })).toHaveAttribute('aria-checked', 'true');
        expect(within(second).getByRole('radio', { name: /Beta/ })).toHaveAttribute('aria-checked', 'true');
        // Neither roster offers the pet the other parent already is.
        expect(within(first).queryByRole('radio', { name: /Beta/ })).toBeNull();

        await userEvent.type(screen.getByRole('textbox', { name: 'Name the egg' }), '  Gamma  ');
        await userEvent.click(screen.getByRole('button', { name: 'Breed Pets' }));

        expect(breed.clearErrors).toHaveBeenCalled();
        expect(breed.mutate).toHaveBeenCalledWith({
            parentId1: '1',
            parentId2: '2',
            name: 'Gamma',
        });
    });

    it('cycles a parent to a different pet with the Next control', async () => {
        petList.pets = [
            { id: '1', name: 'Alpha', level: 2, readyAt: 0 },
            { id: '2', name: 'Beta', level: 5, readyAt: 0 },
            { id: '3', name: 'Gamma', level: 4, readyAt: 0 },
        ];
        render(<BreedPanel />);

        // Parent A defaults to pet 1; cycling Next (pool excludes parent B) lands on pet 3.
        await userEvent.click(screen.getAllByRole('button', { name: /Next/ })[0]);
        await userEvent.type(screen.getByRole('textbox', { name: 'Name the egg' }), 'Delta');
        await userEvent.click(screen.getByRole('button', { name: 'Breed Pets' }));

        expect(breed.mutate).toHaveBeenCalledWith({
            parentId1: '3',
            parentId2: '2',
            name: 'Delta',
        });
    });

    it('refreshes once the offspring is created, and does not put the parents straight back', () => {
        render(<BreedPanel />);

        act(() => {
            capturedOnSuccess?.({ name: 'Junior' });
        });

        expect(petList.refetch).toHaveBeenCalled();
        // The celebration says it; no line is left behind repeating it.
        expect(screen.queryByText('"Junior" created!')).toBeNull();
        // The two that just bred are resting now: the pedestals stay empty for the next choice.
        const first = screen.getByRole('radiogroup', { name: 'Choose the first parent' });
        expect(within(first).getByRole('radio', { name: /Alpha/ })).toHaveAttribute('aria-checked', 'false');
    });

    it('shows what the wallet will be asked for: the breed fee and the randomness fee on EVM', () => {
        capabilities.activeKind = 'evm';
        fees.breedFee = 100n;
        fees.entropyFee = 5n;
        render(<BreedPanel />);

        expect(screen.getByText('105 wei')).toBeInTheDocument();
        expect(screen.getByText(/Includes 5 wei for the randomness/)).toBeInTheDocument();
    });

    it('holds back a parent still resting from its last breed, and says when it can breed', async () => {
        const later = Math.floor(Date.now() / 1000) + 2 * 3600 + 5 * 60 + 30;
        petList.pets = [
            { id: '1', name: 'Alpha', level: 2, readyAt: 0 },
            { id: '2', name: 'Beta', level: 5, readyAt: 0, breedReadyAt: later },
            { id: '3', name: 'Gamma', level: 4, readyAt: 0 },
        ];
        render(<BreedPanel />);

        // The first two pets free to breed are put on the table, not the resting one.
        const second = screen.getByRole('radiogroup', { name: 'Choose the second parent' });
        expect(within(second).getByRole('radio', { name: /Gamma/ })).toHaveAttribute('aria-checked', 'true');

        await userEvent.click(within(second).getByRole('radio', { name: /Beta/ }));
        await userEvent.type(screen.getByRole('textbox', { name: 'Name the egg' }), 'Cub');
        expect(screen.getByRole('status')).toHaveTextContent('Beta can breed again in 2h 5m');
        expect(screen.getByRole('button', { name: 'Breed Pets' })).toBeDisabled();
    });

    it('refuses a name too long for the chain to keep', async () => {
        render(<BreedPanel />);
        await userEvent.type(screen.getByRole('textbox', { name: 'Name the egg' }), 'ルナルナルナルナルナルナ');
        expect(screen.getByRole('status')).toHaveTextContent(/too long/);
        expect(screen.getByRole('button', { name: 'Breed Pets' })).toBeDisabled();
    });

    it('raises a failed breed as a game alert', () => {
        render(<BreedPanel />);
        expect(errorAlert).toHaveBeenCalledWith(null, 'breed', expect.any(String));
    });

    it('hatches the offspring from an egg cracked in three taps, opening on the pet and its details', async () => {
        const { rerender } = render(<BreedPanel />);
        await userEvent.type(screen.getByRole('textbox', { name: 'Name the egg' }), 'Junior');
        await userEvent.click(screen.getByRole('button', { name: 'Breed Pets' }));
        act(() => {
            capturedOnSuccess?.({ name: 'Junior' });
        });

        for (let i = 0; i < 3; i++) {
            await userEvent.click(screen.getByRole('button', { name: /Tap the egg/ }));
        }
        // The list has not shown the child yet: the cracked egg stays shut rather than open on
        // a name alone, as it did when the one read made on success came back without it.
        expect(screen.getByText('Hatching…')).toBeInTheDocument();
        expect(screen.queryByText(/Meet Junior/)).toBeNull();

        // Found by its parents, so a pet of the same name elsewhere in the list cannot stand in.
        petList.pets = [
            ...DEFAULT_PETS,
            { id: '7', name: 'Junior', level: 3, readyAt: 0 },
            { id: '8', name: 'Junior', level: 1, readyAt: 0, parent1Id: '2', parent2Id: '1', generation: 1 },
        ];
        rerender(<BreedPanel />);

        expect(await screen.findByText('Meet Junior, a Common pet')).toBeInTheDocument();
        expect(screen.getByText('Warrior · Gen 1')).toBeInTheDocument();
        expect(screen.getByRole('list', { name: 'Stats' })).toBeInTheDocument();
        expect(screen.getByText('Child of Beta and Alpha')).toBeInTheDocument();
    });

    it('opens on the name alone when the list never shows the child, after reading it again', () => {
        vi.useFakeTimers();
        try {
            render(<BreedPanel />);
            act(() => {
                capturedOnSuccess?.({ name: 'Junior' });
            });
            for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: /Tap the egg/ }));
            expect(screen.getByText('Hatching…')).toBeInTheDocument();

            act(() => {
                vi.advanceTimersByTime(30_000);
            });
            // Read on success, then again every two seconds while it waited.
            expect(petList.refetch.mock.calls.length).toBeGreaterThan(10);
            act(() => {
                vi.advanceTimersByTime(700);
            });
            expect(screen.getByText('Meet Junior')).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it('shows the awaiting-fulfillment label and hint', () => {
        breed.isAwaitingFulfillment = true;
        render(<BreedPanel />);

        expect(screen.getByRole('button', { name: 'Creating…' })).toBeInTheDocument();
        // Raised as an alert over the nest, not a line under it.
        expect(infoAlert).toHaveBeenCalledWith('Your egg is warming in the nest. It hatches in a moment.', 'Hatching');
        // The egg rocks in the nest meanwhile, and its tag says so.
        expect(screen.getByText('Hatching…')).toHaveAttribute('role', 'status');
    });

    it('uses Switchboard VRF labels and shows a tx hash hint', () => {
        capabilities.randomness.provider = 'switchboard';
        breed.isPending = true;
        breed.hash = '0x1234567890';
        render(<BreedPanel />);

        expect(screen.getByRole('button', { name: 'Generating randomness…' })).toBeInTheDocument();
        expect(infoAlert).toHaveBeenCalledWith('Transaction: 0x123456…', 'Sent');
    });
});

describe('BreedPanel — With Spouse tab', () => {
    it('shows the married pet and its partner id after switching tabs', async () => {
        petList.pets = [
            { id: '1', name: 'Alpha', level: 2, readyAt: 0, spouseId: 5 },
            { id: '2', name: 'Beta', level: 3, readyAt: 0 },
        ];
        render(<BreedPanel />);

        await userEvent.click(screen.getByRole('tab', { name: /With Spouse/ }));

        // The tab is chosen, the married pet stands on the pedestal, and the partner id resolves.
        expect(screen.getByRole('tab', { name: /With Spouse/ })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getAllByText(/Alpha/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/#5/).length).toBeGreaterThan(0);
        // Only the married pets are in the tray.
        const tray = screen.getByRole('radiogroup', { name: 'Choose a married pet' });
        expect(within(tray).getByRole('radio', { name: /Alpha/ })).toBeChecked();
        expect(within(tray).queryByRole('radio', { name: /Beta/ })).toBeNull();
    });

    it('sends a player with no married pet to the Marriage page', async () => {
        // A single unmarried pet auto-switches to the spouse tab.
        petList.pets = [{ id: '1', name: 'Alpha', level: 2, readyAt: 0 }];
        render(<BreedPanel />);

        expect(screen.getByText('None of your pets is married yet.')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Go to Marriage' }));
        expect(navigate).toHaveBeenCalledWith('/marriage');
    });

    it('says the marriages are being checked rather than that there are none', () => {
        marriages.isLoading = true;
        petList.pets = [{ id: '1', name: 'Alpha', level: 2, readyAt: 0 }];
        render(<BreedPanel />);
        expect(screen.getByText('Checking your marriages…')).toBeInTheDocument();
        expect(screen.queryByText('None of your pets is married yet.')).toBeNull();
    });

    it('adds the stud fee to the cost, held for the partner\u2019s owner to collect', () => {
        fees.breedFee = 100n;
        fees.studFee = 20n;
        petList.pets = [{ id: '1', name: 'Alpha', level: 2, readyAt: 0, spouseId: 9 }];
        render(<BreedPanel />);

        expect(screen.getByText('120 wei')).toBeInTheDocument();
        expect(screen.getByText(/held for the partner's owner to collect/)).toBeInTheDocument();
        // The fee is the spouse pet's own, not the player's pet's.
        expect(studFeeFor).toHaveBeenLastCalledWith('9');
    });

    it('submits a cross-owner breed with the spouse as the second parent', async () => {
        petList.pets = [{ id: '1', name: 'Alpha', level: 2, readyAt: 0, spouseId: 9 }];
        render(<BreedPanel />);

        await userEvent.type(screen.getByRole('textbox', { name: 'Name the egg' }), 'Cub');
        await userEvent.click(screen.getByRole('button', { name: 'Breed with Spouse' }));

        expect(breed.mutate).toHaveBeenCalledWith({
            parentId1: '1',
            parentId2: '9',
            name: 'Cub',
            crossOwner: true,
        });
    });
});
