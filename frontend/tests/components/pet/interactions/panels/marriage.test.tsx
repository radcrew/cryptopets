// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const mocks = vi.hoisted(() => ({
    navigate: vi.fn(),
    errorAlert: vi.fn(),
    successAlert: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
    useQuery: () => ({ data: undefined, isLoading: false, error: null }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('@constants/routes', () => ({ HOME_PATH: '/dashboard' }));
vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: mocks.errorAlert }));
vi.mock('@hooks/useNoticeAlert', () => ({ useSuccessAlert: mocks.successAlert }));
vi.mock('@components/ui/icon', () => ({
    default: () => null,
    CheckIcon: () => null,
    EggIcon: () => null,
    HeartIcon: () => null,
    LetterIcon: () => null,
    LockIcon: () => null,
    RingIcon: () => null,
    WalletIcon: () => null,
}));
vi.mock('@constants/tones', () => ({ Tones: { Emerald: 'emerald' } }));
// PetSearchDropdown uses useSearchPets (not tested here) — stub it as a plain text input.
vi.mock('@components/ui/pet-search-dropdown', () => ({
    default: ({
        value,
        onChange,
        placeholder,
        disabled,
        excludeIds,
    }: {
        value: string;
        onChange: (v: string) => void;
        placeholder?: string;
        disabled?: boolean;
        excludeIds?: string[];
    }) => (
        <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder ?? 'Search'}
            disabled={disabled}
            data-exclude={excludeIds?.join(',')}
        />
    ),
}));

const capabilities = {
    kind: 'evm' as string,
    activeKind: 'evm' as string | null,
    walletAddress: '0xwallet' as string | null,
    isConnected: true,
};
const auth = { isAuthenticated: true };
type Status = { spouseId: string | null; cooldownUntil: number; proposing: boolean };
/** Each pet's marriage, as the batch reads report it; a pet absent here reads as single. */
let statuses: Record<string, Status> = {};
const statusReads = { isLoading: false, error: null as Error | null };
const marriage = {
    propose: { mutateAsync: vi.fn(), isPending: false },
    accept: { mutateAsync: vi.fn(), isPending: false },
    cancel: { mutateAsync: vi.fn(), isPending: false },
    divorce: { mutateAsync: vi.fn(), isPending: false },
};
const petList = {
    pets: [{ id: '1', name: 'Rex', chain: 'evm' }, { id: '2', name: 'Blaze', chain: 'evm' }] as { id: string; name: string; chain: string }[],
    refetch: vi.fn(),
};
/** The chain roster behind `useAllPets`: every pet on chain, counterparts included. */
let rosterPets: { id: string; name: string; chain: string; dna?: bigint }[] = [];

const marriageInfo = { isMarried: false, hasProposal: false, spouseId: undefined as string | undefined, proposer: undefined as string | undefined, proposalPetIdB: undefined as string | undefined, proposalExpiry: undefined as bigint | undefined };
let incomingProposals: { proposerPetId: string; proposerPetName: string; proposerOwner: string; targetPetId: string; expiry: number }[] = [];

vi.mock('@shared/core', async () => ({
    ...(await import('../../../../../../shared/src/utils/ethereum/petReadyTime')),
    MARRIAGE_STATUSES_QUERY_PREFIX: ['cryptopets', 'marriage-statuses'],
    useMarriageStatuses: (pets: { id: string }[]) => ({
        byPet: new Map(pets.map((p) => [p.id, statuses[p.id] ?? { spouseId: null, cooldownUntil: 0, proposing: false }])),
        isLoading: statusReads.isLoading,
        error: statusReads.error,
        refetch: vi.fn(),
    }),
    formatExpiry: (expirySec: number) => {
        const diff = expirySec - Math.floor(Date.now() / 1000);
        if (diff <= 0) return 'Expired';
        if (diff < 3600) return `${Math.ceil(diff / 60)}m`;
        if (diff < 86400) return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
        return `${Math.floor(diff / 86400)}d`;
    },
    useAuth: () => ({ isAuthenticated: auth.isAuthenticated, isSigning: false, isVerifying: false, isNonceLoading: false, signAndLogin: vi.fn() }),
    useChainCapabilities: () => capabilities,
    usePetList: () => petList,
    useAllPets: () => ({ pets: rosterPets }),
    useIncomingProposals: () => ({ proposals: incomingProposals, isLoading: false }),
    useMarriage: () => marriage,
    useMarriageInfo: () => marriageInfo,
    useApiClient: () => ({ defaults: { baseURL: '' }, post: vi.fn() }),
    useSpousePet: () => ({ name: undefined, level: undefined }),
    useSearchPets: () => ({ results: [], isLoading: false, error: null, refetch: vi.fn() }),
    getPetAvatar: () => '🐉',
    petKindName: () => 'Warrior',
    getRarityColor: () => '#ff7bcb',
    // No art service in these tests: PetArt renders the emoji alone.
    petArtUrl: () => null,
}));

import MarriagePanel from '@components/pet/interactions/panels/marriage';

/** Picks one of the player's pets from the tray of portraits under the altar. */
async function choosePet(name: string) {
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(name) }));
}

beforeEach(() => {
    vi.clearAllMocks();
    capabilities.kind = 'evm';
    capabilities.activeKind = 'evm';
    capabilities.walletAddress = '0xwallet';
    capabilities.isConnected = true;
    auth.isAuthenticated = true;
    statuses = {};
    statusReads.isLoading = false;
    statusReads.error = null;
    Object.assign(marriage.propose, { isPending: false });
    Object.assign(marriage.accept, { isPending: false });
    Object.assign(marriage.cancel, { isPending: false });
    Object.assign(marriage.divorce, { isPending: false });
    petList.pets = [{ id: '1', name: 'Rex', chain: 'evm' }, { id: '2', name: 'Blaze', chain: 'evm' }];
    Object.assign(marriageInfo, { isMarried: false, hasProposal: false, spouseId: undefined, proposer: undefined, proposalPetIdB: undefined, proposalExpiry: undefined });
    incomingProposals = [];
    rosterPets = [
        ...petList.pets,
        { id: '3', name: 'Tiger', chain: 'evm', dna: 3n },
    ];
});

describe('MarriagePanel', () => {
    it('renders the altar: a tray of your pets, the partner search and the proposal key', async () => {
        render(<MarriagePanel />);
        expect(screen.getByPlaceholderText('Search by name or ID…')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Send Proposal/ })).toBeInTheDocument();

        // Each pet is shown, not just named: the art is how a player recognises which
        // one they are marrying.
        expect(screen.getByRole('radio', { name: /Rex/ })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Blaze/ })).toBeInTheDocument();

        // The chosen pet takes its place at the altar: of the two empty spots under the arch,
        // only the partner's is left waiting.
        expect(screen.getAllByText('?')).toHaveLength(2);
        await choosePet('Rex');
        expect(screen.getAllByText('?')).toHaveLength(1);
    });

    it('disables Send Proposal when no pet or partner is selected', () => {
        render(<MarriagePanel />);
        expect(screen.getByRole('button', { name: /Send Proposal/ })).toBeDisabled();
    });

    it('calls propose.mutateAsync and shows success when proposal is submitted', async () => {
        marriage.propose.mutateAsync.mockResolvedValue(undefined);
        render(<MarriagePanel />);
        await choosePet('Rex');
        await userEvent.type(screen.getByPlaceholderText('Search by name or ID…'), '5');
        await userEvent.click(screen.getByRole('button', { name: /Send Proposal/ }));
        expect(marriage.propose.mutateAsync).toHaveBeenCalledWith({ petIdA: '1', petIdB: '5' });
        // Raised as an alert over the page, not a ribbon in it.
        await vi.waitFor(() => expect(mocks.successAlert).toHaveBeenLastCalledWith('Proposal sent!'));
    });

    it('raises a failed write as a game alert, with the error itself, so it is said in plain words', async () => {
        const refused = new Error('execution reverted: petIdB already married');
        marriage.propose.mutateAsync.mockRejectedValue(refused);
        render(<MarriagePanel />);
        await choosePet('Rex');
        await userEvent.type(screen.getByPlaceholderText('Search by name or ID…'), '5');
        await userEvent.click(screen.getByRole('button', { name: /Send Proposal/ }));
        await vi.waitFor(() => expect(mocks.errorAlert).toHaveBeenCalledWith(refused, 'marriage', expect.any(String)));
        expect(mocks.successAlert).not.toHaveBeenCalledWith('Proposal sent!');
    });

    it('offers only pets a proposal would not revert for', () => {
        petList.pets = [
            { id: '1', name: 'Rex', chain: 'evm' },
            { id: '2', name: 'Blaze', chain: 'evm' },
            { id: '4', name: 'Moss', chain: 'evm' },
            { id: '6', name: 'Fern', chain: 'evm' },
        ];
        statuses = {
            '2': { spouseId: '8', cooldownUntil: 0, proposing: false },
            '4': { spouseId: null, cooldownUntil: Math.floor(Date.now() / 1000) + 3600, proposing: false },
            '6': { spouseId: null, cooldownUntil: 0, proposing: true },
        };
        render(<MarriagePanel />);

        expect(screen.getByRole('radio', { name: /Rex/ })).toBeInTheDocument();
        for (const name of ['Blaze', 'Moss', 'Fern']) expect(screen.queryByRole('radio', { name: new RegExp(name) })).toBeNull();
        expect(screen.getByText(/are not listed/)).toBeInTheDocument();
    });

    it('never offers one of the player\u2019s own pets as the partner', () => {
        render(<MarriagePanel />);
        expect(screen.getByPlaceholderText('Search by name or ID…')).toHaveAttribute('data-exclude', '1,2');
    });

    it('asks a signed-out player to sign in before searching, rather than looking broken', () => {
        auth.isAuthenticated = false;
        render(<MarriagePanel />);
        expect(screen.getByPlaceholderText('Sign in to search for a partner')).toBeDisabled();
    });

    // The proposal rows identify pets the reader may not own, so the art comes from the
    // chain roster rather than from the proposal itself.
    it('shows both pets in an incoming proposal, art included', async () => {
        incomingProposals = [{
            proposerPetId: '3',
            proposerPetName: 'Tiger',
            proposerOwner: '0xother',
            targetPetId: '1',
            expiry: Math.floor(Date.now() / 1000) + 3600,
        }];
        const { container } = render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Proposals/ }));

        expect(screen.getByText(/Tiger/)).toBeInTheDocument();
        expect(screen.getByText(/your Rex/)).toBeInTheDocument();
        // One frame per side, both resolved through the roster.
        expect(container.querySelectorAll('.proposalArt')).toHaveLength(2);
    });

    it('leaves out the art for a counterpart the roster has not resolved', async () => {
        incomingProposals = [{
            proposerPetId: '99',
            proposerPetName: 'Ghost',
            proposerOwner: '0xother',
            targetPetId: '1',
            expiry: Math.floor(Date.now() / 1000) + 3600,
        }];
        const { container } = render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Proposals/ }));

        // Still named and numbered — the row degrades to what it rendered before.
        expect(screen.getByText(/Ghost/)).toBeInTheDocument();
        expect(screen.getByText('#99')).toBeInTheDocument();
        expect(container.querySelectorAll('.proposalArt')).toHaveLength(1);
    });

    it('shows Divorce button for each married pet, on the Married tab', async () => {
        statuses = {
            '1': { spouseId: '9', cooldownUntil: 0, proposing: false },
            '2': { spouseId: '10', cooldownUntil: 0, proposing: false },
        };
        render(<MarriagePanel />);
        expect(screen.queryByRole('button', { name: 'Divorce' })).toBeNull();
        await userEvent.click(screen.getByRole('tab', { name: /Married/ }));
        expect(screen.getByRole('tab', { name: /Married/ })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getAllByRole('button', { name: 'Divorce' })).toHaveLength(2);
    });

    it('asks before a divorce, saying what it costs, and only then sends it', async () => {
        marriage.divorce.mutateAsync.mockResolvedValue(undefined);
        statuses = { '1': { spouseId: '9', cooldownUntil: 0, proposing: false } };
        render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Married/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Divorce' }));

        const dialog = screen.getByRole('dialog', { name: 'Divorce?' });
        expect(dialog).toHaveTextContent('marriage cooldown');
        expect(dialog).toHaveTextContent('breeding between them across the two wallets ends');
        expect(marriage.divorce.mutateAsync).not.toHaveBeenCalled();

        await userEvent.click(within(dialog).getByRole('button', { name: 'Divorce' }));
        expect(marriage.divorce.mutateAsync).toHaveBeenCalledWith({ petId: '1' });
    });

    it('says the marriages are being read, or could not be, rather than that there are none', async () => {
        statusReads.isLoading = true;
        const { rerender } = render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Married/ }));
        expect(screen.getByText('Reading your marriages…')).toBeInTheDocument();

        statusReads.isLoading = false;
        statusReads.error = new Error('rpc');
        rerender(<MarriagePanel />);
        expect(screen.getByRole('alert')).toHaveTextContent('Your marriages could not be read.');

        statusReads.error = null;
        rerender(<MarriagePanel />);
        expect(screen.getByText('No married pets yet. Send a proposal to find a match.')).toBeInTheDocument();
    });

    it('shows Cancel button for own outgoing proposals, on the Proposals tab', async () => {
        Object.assign(marriageInfo, { hasProposal: true, proposer: '0xwallet', proposalPetIdB: '7' });
        render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Proposals/ }));
        expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(2);
    });

    it('shows Proposing... label while propose is pending', () => {
        marriage.propose.isPending = true;
        render(<MarriagePanel />);
        expect(screen.getByRole('button', { name: 'Proposing...' })).toBeInTheDocument();
    });

    it('holds Accept back, and says why, once the pet proposed to has married since', async () => {
        statuses = { '1': { spouseId: '12', cooldownUntil: 0, proposing: false } };
        incomingProposals = [{
            proposerPetId: '3',
            proposerPetName: 'Tiger',
            proposerOwner: '0xother',
            targetPetId: '1',
            expiry: Math.floor(Date.now() / 1000) + 3600,
        }];
        render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Proposals/ }));

        expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
        expect(screen.getByText('Your Rex has married since this proposal was sent.')).toBeInTheDocument();
    });

    it('needs only the wallet for an on-chain Accept, not a game session', async () => {
        auth.isAuthenticated = false;
        incomingProposals = [{
            proposerPetId: '3',
            proposerPetName: 'Tiger',
            proposerOwner: '0xother',
            targetPetId: '1',
            expiry: Math.floor(Date.now() / 1000) + 3600,
        }];
        render(<MarriagePanel />);
        await userEvent.click(screen.getByRole('tab', { name: /Proposals/ }));
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('shows incoming proposals in the Accept tab and allows acceptance', async () => {
        marriage.accept.mutateAsync.mockResolvedValue(undefined);
        incomingProposals = [{
            proposerPetId: '3',
            proposerPetName: 'Tiger',
            proposerOwner: '0xother',
            targetPetId: '1',
            expiry: Math.floor(Date.now() / 1000) + 3600,
        }];
        render(<MarriagePanel />);
        // Switch to Accept tab (the tab button has emoji prefix)
        await userEvent.click(screen.getByRole('tab', { name: /Proposals/ }));
        // Click Accept on the proposal row
        await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
        // Confirm dialog appears
        expect(screen.getByText(/Accept Proposal/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Confirm/ }));
        expect(marriage.accept.mutateAsync).toHaveBeenCalledWith({ petIdA: '3', petIdB: '1' });
        await vi.waitFor(() => expect(mocks.successAlert).toHaveBeenLastCalledWith('Marriage accepted!'));
    });
});
