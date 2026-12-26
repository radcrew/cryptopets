import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
    PET_NAME_MAX_CHARS,
    petNameProblem,
    useChainCapabilities,
    useCreatePet,
    useFees,
    usePetList,
    useStarterPack,
} from '@shared/core';
import { Tones } from '@constants/tones';
import Icon, { CheckIcon, PawIcon } from '@components/ui/icon';
import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import TransactionStatus from '@components/common/transaction-status';
import FeeCoins from '@components/game/fee-coins';
import PetArt, { petSpecies } from '@components/pet/pet-art';
import { useToastIfAny } from '@components/ui/toast';
import { useErrorAlert } from '@hooks/useErrorAlert';
import TabSwitch from '@components/ui/tab-switch';
import MintedPetArt from './parts/minted-pet-art';
import StarterPack from './parts/starter-pack';
import styles from './index.module.css';

/** One pet, or the starter pack's three for a new wallet. */
export type SummonMode = 'one' | 'pack';

interface CreatePetModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** Which view to open on; the starter pack shows only to a wallet that may still buy it. */
    mode?: SummonMode;
}

const PACK_VIEWS = ['eligible', 'requesting', 'pending', 'settled'];

const CreatePetModal: React.FC<CreatePetModalProps> = ({ isOpen, onClose, mode }) => {
    const { isConnected, kind } = useChainCapabilities();
    const queryClient = useQueryClient();
    const { pets, refetch } = usePetList();
    const toast = useToastIfAny();
    const isEvm = kind === 'evm';

    // Mint cost escalates per wallet: EVM baseMintFee×(1 + settled and pending mints), read from
    // GameLogic.mintFeeFor; Solana baseMintFee<<min(count,7).
    // On EVM the wallet is also asked for Pyth Entropy's fee, sent in the same transaction, so the
    // cost shown is the sum of the two: what the wallet will actually ask for.
    const fees = useFees();
    const feesLoading = fees.nextMintFee == null || (isEvm && fees.entropyFee == null);
    const mintCost = feesLoading ? null : fees.formatAmount((fees.nextMintFee ?? 0n) + (isEvm ? (fees.entropyFee ?? 0n) : 0n));

    // The starter pack: offered to a wallet that has never minted, and followed here until its
    // three pets hatch.
    const pack = useStarterPack({ onSettled: () => refetch() });
    const packOffered = PACK_VIEWS.includes(pack.status);
    const [view, setView] = useState<SummonMode>('one');
    useEffect(() => {
        if (isOpen) setView(mode ?? (pack.status === 'pending' ? 'pack' : 'one'));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, mode]);
    const showPack = packOffered && view === 'pack';

    const [petName, setPetName] = useState('');
    const [success, setSuccess] = useState<string | null>(null);
    /** The name sent and the pets that existed then, so the new one can be found once it lands. */
    const [sent, setSent] = useState<{ name: string; knownIds: string[] } | null>(null);
    const openRef = useRef(isOpen);
    openRef.current = isOpen;

    // Settlement is lifecycle-driven (EVM: receipt confirmed; Solana: resolve).
    //
    // The dialog deliberately stays open. The pet's art is generated on first
    // request, so closing here would drop the player back to a gallery card that
    // shows an emoji for the next several seconds — they would never see what
    // they minted. This is the one place worth waiting.
    const handleCreateComplete = () => {
        const name = sent?.name ?? petName.trim();
        // Bust the entire contract-read cache so the Shore and the party pick up the new pet
        // immediately — avoids stale reads when the wallet's chain differs from
        // the contract's chain (useReadContracts overwrites chainId with the wallet's).
        void queryClient.invalidateQueries({ queryKey: ['readContract'] });
        void queryClient.invalidateQueries({ queryKey: ['readContracts'] });
        refetch();
        // Closed while the mint was on its way: the pet arrived anyway, so say so where the
        // player is, and leave the dialog fresh for the next summon.
        if (!openRef.current) {
            toast?.success(`${name} has arrived. Find it in your party.`, 'Pet summoned');
            clearForm();
            return;
        }
        setSuccess(`Pet "${name}" created successfully!`);
    };

    const {
        mutate,
        isPending,
        isAwaitingFulfillment,
        isSettling,
        mintedPetId,
        error: hookError,
        reset,
        lifecycle,
    } = useCreatePet({
        onSuccess: handleCreateComplete,
    });

    useErrorAlert(hookError, 'create-pet', 'The pet could not be summoned. Please try again.');

    const isInProgress = isPending || isAwaitingFulfillment || isSettling;
    const nameProblem = petName.trim() ? petNameProblem(petName) : null;

    // The new pet as the refreshed list has it: by id where the chain names it (EVM's
    // MintSettled), and otherwise as the pet with the name sent that was not there before
    // (Solana's mint surfaces no id).
    const newPet =
        (mintedPetId ? pets.find((p) => p.id === mintedPetId) : undefined) ??
        (success && sent ? pets.find((p) => p.name === sent.name && !sent.knownIds.includes(p.id)) : undefined) ??
        null;
    const portraitId = mintedPetId ?? newPet?.id ?? null;

    const buttonLabel = isPending
        ? 'Submitting...'
        : isAwaitingFulfillment
        ? 'Awaiting randomness...'
        : isSettling
        ? 'Settling mint...'
        : feesLoading
        ? 'Loading fees...'
        : 'Create Pet';

    const handleCreatePet = async () => {
        const trimmed = petName.trim();
        // The key is disabled for both; this only stops a double tap racing a re-render.
        if (!isConnected || petNameProblem(trimmed)) return;

        setSuccess(null);
        setSent({ name: trimmed, knownIds: pets.map((p) => p.id) });

        try {
            await mutate({ name: trimmed });
        } catch (err) {
            console.error('[create-pet]', err);
        }
    };

    function clearForm() {
        setPetName('');
        setSuccess(null);
        setSent(null);
        reset();
    }

    const handleClose = () => {
        // A mint in flight has its fee spent, and the hook that watches it here (the EVM
        // settle, the randomness wait) keeps running while the dialog is hidden, because the
        // dialog stays mounted. So closing only hides it, and the pet still arrives; nothing is
        // reset until it has. Once one has settled there is nothing left to protect.
        if (!success && isInProgress) {
            onClose();
            return;
        }
        clearForm();
        onClose();
    };

    return (
        <NeonModal
            isOpen={isOpen}
            onRequestClose={handleClose}
            title={
                <>
                    <Icon as={PawIcon} tone={Tones.Cyan} />
                    Summon a Pet
                </>
            }
            contentClassName={styles.createPetBody}
        >
            {packOffered && !isInProgress && !success && (
                <TabSwitch
                    className={styles.modes}
                    label="What to summon"
                    tone="amber"
                    value={view}
                    onChange={setView}
                    options={[
                        { id: 'one', label: 'One pet' },
                        { id: 'pack', label: 'Starter pack (3)' },
                    ]}
                />
            )}

            {showPack ? (
                <StarterPack pack={pack} onDone={handleClose} />
            ) : (
            <>
            <p>
                Name your new pet and summon it. Each pet you summon costs a little more than the
                last; breeding is the other way to grow your party.
            </p>

            <div className={styles.form}>
                {/* `?` until the mint settles, and it is not a placeholder for
                    missing data: commit-reveal fixes the DNA at the entropy
                    reveal, so until then nobody — not even the contract — knows
                    what this pet looks like. */}
                {newPet && petSpecies(newPet) ? (
                    // Its species has a pose sheet, as every 3.0 pet's does: shown from it at once,
                    // exactly as the islands and its sheet show it. The art service's picture is the
                    // NFT image, framed and composed, or for an older pet a painting whose animal
                    // came from the DNA rather than the species, so it was not the pet the player met.
                    // Centred in its round portal, with no ground to stand on (grounded={false}).
                    <div className={styles.portrait}>
                        <PetArt pet={newPet} fill whole grounded={false} pose="happy" emojiClassName={styles.portraitMark} />
                    </div>
                ) : (
                    <MintedPetArt
                        petId={portraitId}
                        chain={kind === 'solana' ? 'solana' : 'evm'}
                        assetKey={newPet?.assetKey}
                        fallback={newPet ? <PetArt pet={newPet} fill whole grounded={false} pose="happy" emojiClassName={styles.portraitMark} /> : undefined}
                    />
                )}

                <div className={styles.field}>
                    <label htmlFor="petName">Pet Name</label>
                    <input
                        id="petName"
                        type="text"
                        value={petName}
                        onChange={(e) => setPetName(e.target.value)}
                        placeholder="Enter pet name..."
                        maxLength={PET_NAME_MAX_CHARS}
                        disabled={isInProgress || Boolean(success)}
                        aria-invalid={Boolean(nameProblem)}
                    />
                    {nameProblem && (
                        <span className={styles.nameProblem} role="alert">
                            {nameProblem}
                        </span>
                    )}
                </div>

                {!success && mintCost && <FeeCoins amount={mintCost} spending={isInProgress} className={styles.fee} />}
                {!success && isEvm && mintCost && fees.nextMintFee != null && fees.entropyFee != null && (
                    <p className={styles.feeParts}>
                        {fees.formatAmount(fees.nextMintFee)} to summon, plus {fees.formatAmount(fees.entropyFee)} for
                        the randomness that decides its looks.
                    </p>
                )}

                {success ? (
                    <NeonButton tone="ghost" onClick={handleClose}>
                        Done
                    </NeonButton>
                ) : (
                    /* Creating a pet is fully on-chain (Switchboard VRF + program) and
                       needs no backend session — gate on wallet connection only, not SIWS auth. */
                    <NeonButton
                        tone="amber"
                        onClick={handleCreatePet}
                        disabled={isInProgress || feesLoading || !petName.trim() || Boolean(nameProblem) || !isConnected}
                    >
                        {buttonLabel}
                    </NeonButton>
                )}

                {isInProgress && (
                    <p className="pending-hint">
                        {isAwaitingFulfillment
                            ? 'Hang tight: your pet will appear once randomness is revealed.'
                            : 'Your pet is on its way.'}{' '}
                        You can close this; the pet will still arrive in your party.
                    </p>
                )}
            </div>

            {success && (
                <div className="success-message">
                    <Icon as={CheckIcon} tone={Tones.Emerald} />
                    {success}
                </div>
            )}
            </>
            )}

            <TransactionStatus lifecycle={lifecycle} />
        </NeonModal>
    );
};

export default CreatePetModal;
