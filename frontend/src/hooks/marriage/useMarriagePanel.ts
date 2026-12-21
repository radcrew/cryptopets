import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
    getTimeUntilReady,
    MARRIAGE_STATUSES_QUERY_PREFIX,
    useAuth,
    useChainCapabilities,
    useMarriage,
    useMarriageStatuses,
    useAllPets,
    usePetList,
    useIncomingProposals,
    type IncomingProposal,
    type OpponentPet,
} from '@shared/core';
import { useErrorAlert } from '@hooks/useErrorAlert';
import type { ProposeTabProps } from '@components/pet/interactions/panels/marriage/parts/propose-tab';
import type { AcceptTabProps } from '@components/pet/interactions/panels/marriage/parts/accept-tab';
import type { SentProposalsProps } from '@components/pet/interactions/panels/marriage/parts/sent-proposals';
import type { ActiveMarriagesProps } from '@components/pet/interactions/panels/marriage/parts/active-marriages';
import type { MarriageTab, PendingAccept, PendingDivorce } from '@components/pet/interactions/panels/marriage/types';

export interface UseMarriagePanel {
    tab: MarriageTab;
    onTabChange: (tab: MarriageTab) => void;
    proposalCount: number;
    proposeTab: ProposeTabProps;
    acceptTab: AcceptTabProps;
    sentProposals: SentProposalsProps;
    activeMarriages: ActiveMarriagesProps;
    pendingAccept: PendingAccept | null;
    onCancelAccept: () => void;
    onConfirmAccept: () => void;
    pendingDivorce: PendingDivorce | null;
    onCancelDivorce: () => void;
    onConfirmDivorce: () => void;
    busy: boolean;
    isAccepting: boolean;
    isDivorcing: boolean;
    targetPetName: (id: string) => string;
    success: string | null;
}

const nowSec = () => Math.floor(Date.now() / 1000);

/**
 * Headless controller for the marriage panel — same convention as useBattlePanel
 * and useBreedPanel: owns all state/handlers, the component is a pure view.
 */
export const useMarriagePanel = (): UseMarriagePanel => {
    const { kind, activeKind, walletAddress, isConnected } = useChainCapabilities();
    const { isAuthenticated } = useAuth();
    const { pets, refetch } = usePetList();
    const marriage = useMarriage();
    const queryClient = useQueryClient();

    const [tab, setTab] = useState<MarriageTab>('propose');
    const [pendingAccept, setPendingAccept] = useState<PendingAccept | null>(null);
    const [pendingDivorce, setPendingDivorce] = useState<PendingDivorce | null>(null);
    const [success, setSuccess] = useState<string | null>(null);
    const [failure, setFailure] = useState<unknown>(null);
    useErrorAlert(failure, 'marriage', 'The marriage action did not go through. Please try again.');

    const chainPets = useMemo(
        () => (kind === 'none' ? [] : pets.filter((p) => p.chain === (kind as 'evm' | 'solana'))),
        [pets, kind],
    );
    const chainPetIds = useMemo(() => chainPets.map((p) => p.id), [chainPets]);
    const statuses = useMarriageStatuses(chainPets);

    // All pets on this chain — the only place a counterpart's full record (dna, and so
    // its art) can be resolved from an id, for marriage cards and both proposal rows.
    const { pets: allRosterPets } = useAllPets(activeKind);
    const petById = useMemo<Map<string, OpponentPet>>(
        () => new Map(allRosterPets.map((p) => [p.id, p])),
        [allRosterPets],
    );

    const { proposals: incomingProposals, isLoading: incomingLoading } = useIncomingProposals(
        activeKind,
        chainPetIds,
    );

    const busy =
        marriage.propose.isPending ||
        marriage.accept.isPending ||
        marriage.cancel.isPending ||
        marriage.divorce.isPending;

    /** Run a marriage write, surface success/error, and refresh on-chain reads.
     *  Resolves true on success so callers can reset their own UI. */
    const run = async (fn: () => Promise<void>, message: string): Promise<boolean> => {
        setSuccess(null);
        setFailure(null);
        try {
            await fn();
            setSuccess(message);
            refetch();
            // Invalidate all wagmi contract read caches (useReadContract + useReadContracts
            // multicall), the Solana incoming-proposals query and the Solana proposal reads
            // behind each pet's status, so every marriage/proposal row reflects the new
            // on-chain state immediately after any write.
            void queryClient.invalidateQueries({ queryKey: ['readContract'] });
            void queryClient.invalidateQueries({ queryKey: ['readContracts'] });
            void queryClient.invalidateQueries({ queryKey: ['incomingProposals'] });
            void queryClient.invalidateQueries({ queryKey: [...MARRIAGE_STATUSES_QUERY_PREFIX] });
            return true;
        } catch (err) {
            // Said in plain words by the alert: a declined wallet request as news, a refusal
            // with the chain's own reason.
            setFailure(err);
            return false;
        }
    };

    const targetPetName = (id: string) => chainPets.find((p) => p.id === id)?.name ?? `#${id}`;

    // The pets a proposal would not revert for. A pet already married, resting after a
    // divorce, or with a proposal of its own still out is refused by both chains, so it is
    // not offered. A pet whose marriage could not be read is offered: the chain decides then.
    const proposable = useMemo(
        () =>
            chainPets.filter((pet) => {
                const status = statuses.byPet.get(pet.id);
                return !status || (!status.spouseId && status.cooldownUntil <= nowSec() && !status.proposing);
            }),
        [chainPets, statuses.byPet],
    );

    /** Why accepting would fail now, said on the proposal instead of after a wallet prompt. */
    const acceptBlock = (proposal: IncomingProposal): string | null => {
        const status = statuses.byPet.get(proposal.targetPetId);
        const name = targetPetName(proposal.targetPetId);
        if (status?.spouseId) return `Your ${name} has married since this proposal was sent.`;
        if (status && status.cooldownUntil > nowSec()) {
            return `Your ${name} can marry again in ${getTimeUntilReady(BigInt(status.cooldownUntil))}.`;
        }
        return null;
    };

    const married = useMemo(
        () =>
            chainPets.flatMap((pet) => {
                const spouseId = statuses.byPet.get(pet.id)?.spouseId;
                return spouseId ? [{ pet, spouseId }] : [];
            }),
        [chainPets, statuses.byPet],
    );

    const handlePropose = (petIdA: string, petIdB: string) =>
        run(() => marriage.propose.mutateAsync({ petIdA, petIdB }), 'Proposal sent!');

    const handleCancel = (id: string) =>
        void run(() => marriage.cancel.mutateAsync({ petIdA: id }), 'Proposal cancelled.');

    const onConfirmDivorce = () => {
        if (!pendingDivorce) return;
        void run(() => marriage.divorce.mutateAsync({ petId: pendingDivorce.petId }), 'Divorced.').then((ok) => {
            if (ok) setPendingDivorce(null);
        });
    };

    const onConfirmAccept = () => {
        if (!pendingAccept) return;
        const { proposal, myPetId } = pendingAccept;
        void run(
            () => marriage.accept.mutateAsync({ petIdA: proposal.proposerPetId, petIdB: myPetId }),
            'Marriage accepted!',
        ).then((ok) => {
            if (ok) setPendingAccept(null);
        });
    };

    const onOpenAccept = (proposal: IncomingProposal) =>
        setPendingAccept({ proposal, myPetId: proposal.targetPetId });

    // A line about the last action belongs to it: moving to another tab or starting on a new
    // proposal moves on from it.
    const onTabChange = (next: MarriageTab) => {
        setSuccess(null);
        setTab(next);
    };

    return {
        tab,
        onTabChange,
        proposalCount: incomingProposals.length,
        proposeTab: {
            chainPets: proposable,
            heldBack: chainPets.length - proposable.length,
            ownPetIds: chainPetIds,
            chain: activeKind,
            busy,
            isProposing: marriage.propose.isPending,
            canSearch: isAuthenticated,
            petById,
            onPropose: handlePropose,
            onEdit: () => setSuccess(null),
        },
        acceptTab: {
            proposals: incomingProposals,
            isLoading: incomingLoading,
            busy,
            isConnected,
            petById,
            targetPetName,
            acceptBlock,
            onAccept: onOpenAccept,
        },
        sentProposals: {
            chainPets,
            walletAddress,
            busy,
            isConnected,
            petById,
            onCancel: handleCancel,
        },
        activeMarriages: {
            married,
            chain: activeKind,
            petById,
            busy,
            isConnected,
            isLoading: statuses.isLoading,
            failed: statuses.error != null && married.length === 0,
            onRetry: statuses.refetch,
            onDivorce: (petId, spouseId) => setPendingDivorce({ petId, spouseId }),
        },
        pendingAccept,
        onCancelAccept: () => setPendingAccept(null),
        onConfirmAccept,
        pendingDivorce,
        onCancelDivorce: () => setPendingDivorce(null),
        onConfirmDivorce,
        busy,
        isAccepting: marriage.accept.isPending,
        isDivorcing: marriage.divorce.isPending,
        targetPetName,
        success,
    };
};
