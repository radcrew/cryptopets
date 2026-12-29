import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    petNameProblem,
    useBreedPets,
    useBreedRelationCheck,
    useChainCapabilities,
    useFees,
    useMarriageStatuses,
    usePendingBreed,
    usePetCooldowns,
    usePetList,
    usePetNames,
    useStudFeeFor,
    shortHash,
    type Pet,
    type TxLifecycle,
} from '@shared/core';
import { usePetChoice } from '@hooks/usePetChoice';
import { useErrorAlert } from '@hooks/useErrorAlert';
import type { OwnPetsTabProps } from '@components/pet/interactions/panels/breed/parts/own-pets-tab';
import type { WithSpouseTabProps } from '@components/pet/interactions/panels/breed/parts/with-spouse-tab';
import type { BreedTab } from '@components/pet/interactions/panels/breed/types';

const BREED_FAIL_MESSAGE = 'Failed to breed pets. Please try again.';

/** How often the pet list is read again while a hatched egg's pet is not in it yet, and for how
 *  long. The settle's receipt can arrive before the endpoint's reads include the new pet, and
 *  the one read made on success then returned the list without it, so the reveal had no pet. */
const HATCH_POLL_MS = 2_000;
const HATCH_WAIT_MS = 30_000;

type Hatch = {
    /** The name it was given, or '' when a recovery notice settled it, which does not know it. */
    name: string;
    /** The parents it comes from: both for a breed from this page, one for a recovery. */
    parents: string[];
    /** The pets in the list before it hatched: the child is the one that is not among them. */
    knownIds: string[];
    /** The list did not show it within HATCH_WAIT_MS, so the reveal goes on without it. */
    gaveUp: boolean;
};

/** Whether every one of these is among the pet's parents. */
const bredFrom = (pet: Pet, parents: string[]) =>
    parents.length > 0 && parents.every((id) => id === pet.parent1Id || id === pet.parent2Id);

/** What a breed costs, as the wallet will be asked for it, and what it is made of. */
export type BreedFee = {
    /** The whole payment, formatted with its symbol. */
    total: string;
    /** The parts beyond the breed fee itself, in words, or null when there are none. */
    parts: string | null;
};

export interface UseBreedPanel {
    tab: BreedTab;
    onTabChange: (tab: BreedTab) => void;
    ownPetsTab: Omit<OwnPetsTabProps, 'breedAction'>;
    withSpouseTab: Omit<WithSpouseTabProps, 'breedAction'>;
    breedButtonLabel: string;
    breedDisabled: boolean;
    onBreed: () => void;
    /** Shows the "hang tight" hint while an async (VRF) breed hasn't minted yet. */
    isAwaitingFulfillment: boolean;
    /**
     * The pet that just hatched, for the egg-cracking celebration. `pet` is null until the
     * refreshed list contains it: the new pet bred from these parents, or by its name where the
     * list carries no parents. `ready` keeps the cracked egg shut until then, or until the
     * wait gives up, so the reveal opens on the pet rather than on a name alone.
     */
    hatchling: { name: string; pet: Pet | null; parentNames: string[]; ready: boolean } | null;
    onHatchlingSeen: () => void;
    hashHint: string | null;
    receipt: TxLifecycle;
}

/**
 * Headless controller for the breed panel — same convention as useBattlePanel:
 * owns all state/handlers, the component is a pure view over this hook.
 */
export const useBreedPanel = (): UseBreedPanel => {
    const { randomness, activeKind, isConnected } = useChainCapabilities();
    const { pets, refetch } = usePetList();
    const fees = useFees();
    const { statusFor } = usePetCooldowns(pets);
    const marriages = useMarriageStatuses(pets);

    const [tab, setTab] = useState<BreedTab>('own');
    const [hatch, setHatch] = useState<Hatch | null>(null);
    // What the breed on its way was laid from, taken when it was asked for: by the time it
    // settles, a read of the list may already hold the child, which would then count as known.
    const laying = useRef<Pick<Hatch, 'parents' | 'knownIds'>>({ parents: [], knownIds: [] });
    const autoSwitched = useRef(false);
    // Each tab fills itself in once, when the page opens. Never again after a breed: the two
    // pets it would pick are the two that just bred, now resting, and putting them straight
    // back on the pedestals offered a breed bound to fail.
    const ownPicked = useRef(false);
    const spousePicked = useRef(false);

    // ── My Pets tab state ──────────────────────────────────────────────────────
    const [ownPet2, setOwnPet2] = useState('');
    const [ownChildName, setOwnChildName] = useState('');

    // ── With Spouse tab state ──────────────────────────────────────────────────
    const [spousePetId, setSpousePetId] = useState('');
    const [spouseChildName, setSpouseChildName] = useState('');

    const allPets = useMemo(() => pets.map((pet) => ({ id: pet.id, pet })), [pets]);
    // The first parent can arrive chosen, from a pet's sheet on the Shore.
    const [ownPet1, setOwnPet1] = usePetChoice(useMemo(() => allPets.map(({ id }) => id), [allPets]));

    // Read on every render rather than memoised: `usePetCooldowns` re-renders each second while
    // a pet rests, and that is what keeps these countdowns moving.
    /** Why this pet cannot breed yet, with when it can, or null when it can now. */
    const restingReason = (petId: string): string | null => {
        const pet = pets.find((p) => p.id === petId);
        if (!pet) return null;
        const status = statusFor(pet);
        return status.breedOnCooldown ? `${pet.name} can breed again in ${status.breedLabel}.` : null;
    };
    /** Each resting pet's countdown, for the plaque under it on its pedestal. */
    const breedRest: Record<string, string> = {};
    for (const pet of pets) {
        const status = statusFor(pet);
        if (status.breedOnCooldown) breedRest[pet.id] = `Breeds again in ${status.breedLabel}`;
    }

    // Auto-switch to "With Spouse" tab when user has fewer than 2 own pets —
    // they can't use the "My Pets" tab anyway, and they likely have a married pet.
    useEffect(() => {
        if (!autoSwitched.current && pets.length > 0 && pets.length < 2) {
            autoSwitched.current = true;
            setTab('spouse');
        }
    }, [pets.length]);

    // A matchup on the table at once, as the mockup has two parents always standing: the first
    // two pets free to breed, when nothing was handed over.
    useEffect(() => {
        if (ownPicked.current || pets.length < 2) return;
        ownPicked.current = true;
        if (ownPet1 || ownPet2) return;
        const ready = pets.filter((pet) => !statusFor(pet).breedOnCooldown);
        if (ready.length >= 2) {
            setOwnPet1(ready[0].id);
            setOwnPet2(ready[1].id);
        }
    }, [pets, ownPet1, ownPet2, setOwnPet1, statusFor]);

    // The pets the spouse tab can breed: those married, by the marriage reads for the whole list.
    const marriedPets = useMemo(
        () => allPets.filter(({ id }) => Boolean(marriages.byPet.get(id)?.spouseId)),
        [allPets, marriages.byPet],
    );

    // The spouse tab opens on the first married pet, once.
    useEffect(() => {
        if (tab !== 'spouse' || spousePicked.current || spousePetId || marriages.isLoading) return;
        spousePicked.current = true;
        if (marriedPets.length > 0) setSpousePetId(marriedPets[0].id);
    }, [tab, spousePetId, marriedPets, marriages.isLoading]);

    const spouseId = (spousePetId && marriages.byPet.get(spousePetId)?.spouseId) || undefined;

    // Relative/lineage check — EVM-only, inert (never related) on other chains.
    const relPetA = tab === 'own' ? ownPet1 : spousePetId;
    const relPetB = tab === 'own' ? ownPet2 : spouseId ?? '';
    const { areRelated } = useBreedRelationCheck(relPetA, relPetB);

    // Pending breed state is tab-specific — only check the relevant pets.
    // For cross-owner: we check both pets (contract rejects new requests when either
    // has a pending one), but only show the recovery UI for the user's OWN pet —
    // the spouse's pet notice would show settle/cancel buttons the user can't use.
    const pendingOwn1 = usePendingBreed(tab === 'own' ? ownPet1 || undefined : undefined);
    const pendingOwn2 = usePendingBreed(tab === 'own' ? ownPet2 || undefined : undefined);
    const pendingMarried = usePendingBreed(tab === 'spouse' ? spousePetId || undefined : undefined);
    const pendingSpouse = usePendingBreed(tab === 'spouse' ? spouseId : undefined);
    const hasPendingBreed =
        tab === 'own'
            ? pendingOwn1.isPending || pendingOwn2.isPending
            : pendingMarried.isPending || pendingSpouse.isPending;

    const handleSuccess = useCallback(
        ({ name }: { name: string }) => {
            setHatch({ name, ...laying.current, gaveUp: false });
            setOwnPet1('');
            setOwnPet2('');
            setOwnChildName('');
            setSpousePetId('');
            setSpouseChildName('');
            void refetch();
        },
        [refetch, setOwnPet1],
    );

    // A recovery notice settled an interrupted breed: its egg hatches the same way, found by the
    // one parent the notice knows.
    const onPendingSettled = useCallback(
        (petId: string) => {
            setHatch({ name: '', parents: [petId], knownIds: pets.map((p) => p.id), gaveUp: false });
            void refetch();
        },
        [pets, refetch],
    );

    const hatchedPet = useMemo(() => {
        if (!hatch) return null;
        const born = pets.filter((p) => !hatch.knownIds.includes(p.id));
        return born.find((p) => bredFrom(p, hatch.parents)) ?? (hatch.name ? born.find((p) => p.name === hatch.name) : undefined) ?? null;
    }, [hatch, pets]);

    // Read the list again until the child is in it, or the wait gives up.
    const refetchRef = useRef(refetch);
    refetchRef.current = refetch;
    const awaitingChild = Boolean(hatch && !hatch.gaveUp && !hatchedPet);
    useEffect(() => {
        if (!awaitingChild) return undefined;
        const poll = setInterval(() => refetchRef.current(), HATCH_POLL_MS);
        const stop = setTimeout(() => setHatch((h) => h && { ...h, gaveUp: true }), HATCH_WAIT_MS);
        return () => {
            clearInterval(poll);
            clearTimeout(stop);
        };
    }, [awaitingChild]);

    // Its parents' names: the player's own from the list, a spouse's pet from the roster.
    const parentIds = useMemo(() => {
        if (hatchedPet?.parent1Id && hatchedPet.parent2Id) return [hatchedPet.parent1Id, hatchedPet.parent2Id];
        return hatch?.parents ?? [];
    }, [hatch, hatchedPet]);
    const otherParents = useMemo(() => parentIds.filter((id) => !pets.some((p) => p.id === id)), [parentIds, pets]);
    const otherNames = usePetNames(activeKind, otherParents);

    const hatchling = useMemo(() => {
        if (!hatch) return null;
        const parentNames = parentIds
            .map((id) => pets.find((p) => p.id === id)?.name ?? otherNames.get(id))
            .filter((name): name is string => Boolean(name));
        return { name: hatchedPet?.name ?? hatch.name, pet: hatchedPet, parentNames, ready: Boolean(hatchedPet) || hatch.gaveUp };
    }, [hatch, hatchedPet, parentIds, pets, otherNames]);
    const onHatchlingSeen = useCallback(() => setHatch(null), []);

    const breed = useBreedPets({ onSuccess: handleSuccess });

    useErrorAlert(breed.error, 'breed', BREED_FAIL_MESSAGE);

    // The spouse pet's stud fee, which its owner sets on EVM.
    const studFee = useStudFeeFor(tab === 'spouse' ? spouseId : null);

    // What the wallet will be asked for: the breed fee, Pyth Entropy's fee on EVM (sent in the
    // same transaction), and the spouse pet's stud fee when breeding with a spouse. Null until
    // every part has loaded, rather than a total that is short.
    const fee = useMemo<BreedFee | null>(() => {
        const isEvm = activeKind === 'evm';
        const withSpouse = tab === 'spouse';
        if (fees.breedFee == null || (isEvm && fees.entropyFee == null) || (withSpouse && studFee == null)) return null;
        const entropy = isEvm ? (fees.entropyFee ?? 0n) : 0n;
        const stud = withSpouse ? (studFee ?? 0n) : 0n;
        const parts = [
            entropy > 0n ? `${fees.formatAmount(entropy)} for the randomness` : null,
            stud > 0n ? `a ${fees.formatAmount(stud)} stud fee, held for the partner's owner to collect` : null,
        ].filter(Boolean);
        return {
            total: fees.formatAmount(fees.breedFee + entropy + stud),
            parts: parts.length ? `Includes ${parts.join(' and ')}.` : null,
        };
    }, [activeKind, tab, fees, studFee]);

    const usesSwitchboardVrf = randomness.provider === 'switchboard';
    const hashHint = usesSwitchboardVrf ? shortHash(breed.hash) : null;

    const pendingLabel = usesSwitchboardVrf ? 'Generating randomness…' : 'Submitting…';
    const breedButtonLabel = breed.isPending
        ? pendingLabel
        : breed.isAwaitingFulfillment
        ? 'Creating…'
        : tab === 'own'
        ? 'Breed Pets'
        : 'Breed with Spouse';

    const ownRest = (ownPet1 && restingReason(ownPet1)) || (ownPet2 && restingReason(ownPet2)) || null;
    const spouseRest = (spousePetId && restingReason(spousePetId)) || null;
    const ownNameProblem = ownChildName.trim() ? petNameProblem(ownChildName) : null;
    const spouseNameProblem = spouseChildName.trim() ? petNameProblem(spouseChildName) : null;

    const canSubmit =
        isConnected &&
        (tab === 'own'
            ? Boolean(ownPet1 && ownPet2 && ownChildName.trim() && !ownNameProblem && !ownRest && !areRelated)
            : Boolean(spousePetId && spouseId && spouseChildName.trim() && !spouseNameProblem && !spouseRest && !areRelated));

    const onBreed = () => {
        breed.clearErrors();
        if (!canSubmit) return;

        laying.current = {
            parents: tab === 'own' ? [ownPet1, ownPet2] : [spousePetId, spouseId ?? ''],
            knownIds: pets.map((p) => p.id),
        };
        if (tab === 'own') {
            void breed.mutate({
                parentId1: ownPet1,
                parentId2: ownPet2,
                name: ownChildName.trim(),
            });
        } else if (spouseId) {
            void breed.mutate({
                parentId1: spousePetId,
                parentId2: spouseId,
                name: spouseChildName.trim(),
                crossOwner: true,
            });
        }
    };

    const busy = breed.isPending || breed.isAwaitingFulfillment;
    const breedDisabled = busy || hasPendingBreed || !canSubmit;
    const showPendingNotices = !breed.isAwaitingFulfillment;

    return {
        tab,
        onTabChange: setTab,
        ownPetsTab: {
            petCount: pets.length,
            allPets,
            pet1: ownPet1,
            pet2: ownPet2,
            childName: ownChildName,
            onPet1Change: setOwnPet1,
            onPet2Change: setOwnPet2,
            onChildNameChange: setOwnChildName,
            areRelated,
            resting: breedRest,
            blockReason: ownRest ?? ownNameProblem,
            fee,
            busy,
            hatching: breed.isAwaitingFulfillment,
            showPendingNotices,
            onPendingSettled,
        },
        withSpouseTab: {
            marriedPets,
            chain: activeKind,
            spousePetId,
            onSpousePetChange: setSpousePetId,
            childName: spouseChildName,
            onChildNameChange: setSpouseChildName,
            marriageLoading: marriages.isLoading,
            marriageError: marriages.error != null && marriedPets.length === 0,
            onRetryMarriages: marriages.refetch,
            spouseId,
            resting: breedRest,
            blockReason: spouseRest ?? spouseNameProblem,
            fee,
            busy,
            areRelated,
            hatching: breed.isAwaitingFulfillment,
            showPendingNotices,
            onPendingSettled,
        },
        breedButtonLabel,
        breedDisabled,
        onBreed,
        isAwaitingFulfillment: breed.isAwaitingFulfillment,
        hatchling,
        onHatchlingSeen,
        hashHint,
        receipt: breed.lifecycle,
    };
};
