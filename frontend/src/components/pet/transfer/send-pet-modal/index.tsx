import React, { useState } from 'react';
import {
    getItemRarityColor,
    getRarityName,
    SLOT,
    useAuth,
    useChainCapabilities,
    useMarriageInfo,
    usePetEquipment,
    usePetList,
    useTransferPet,
    type PetChain,
} from '@shared/core';
import TransactionStatus from '@components/common/transaction-status';
import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './index.module.css';

const SLOT_LABEL: Record<number, string> = {
    [SLOT.weapon]: 'Weapon',
    [SLOT.armor]: 'Armor',
    [SLOT.trinket]: 'Trinket',
};

interface SendPetModalProps {
    isOpen: boolean;
    onClose: () => void;
    pet: {
        name: string;
        dna: bigint;
        level: number;
        rarity: number;
        /** Names the tier on the pet's own scale: Solana keeps five tiers, EVM has seven. */
        chain?: PetChain;
    };
    petId: bigint;
}

const SendPetModal: React.FC<SendPetModalProps> = ({ isOpen, onClose, pet, petId }) => {
    const { activeKind: chain, address: addrCaps, chainLabel, walletAddress } = useChainCapabilities();
    const { isAuthenticated } = useAuth();
    const { pets, refetch } = usePetList();

    // Pets and items are separate assets, and PetCore enforces it: a transfer reverts with
    // "Unequip items before transferring" while any slot is filled. So this is not advice,
    // it is the reason the send would fail, and it is worth saying before the wallet opens
    // rather than after a rejected transaction.
    const { equipped, isSuccess: gearKnown, isLoading: gearLoading } = usePetEquipment({ chain, petId: petId.toString() });
    // Only when we actually know. An unanswered read must not disable the button, or a
    // backend outage would make every pet look untransferable; the chain decides then.
    const blockedByGear = gearKnown && equipped.length > 0;

    // A marriage is with the owner who accepted it, on both chains: once the pet changes hands
    // it lapses, so the player is told before sending rather than finding it gone.
    const marriage = useMarriageInfo(pets.find((p) => p.id === petId.toString()));

    const [recipientAddress, setRecipientAddress] = useState('');
    const [invalidReason, setInvalidReason] = useState<string | null>(null);

    // Settlement is lifecycle-driven (EVM: receipt confirmed; Solana: resolve).
    const handleTransferComplete = () => {
        refetch();
        setRecipientAddress('');
        setInvalidReason(null);
        onClose();
    };

    const {
        mutate,
        isPending,
        error: hookError,
        reset,
        lifecycle,
    } = useTransferPet({
        onSuccess: handleTransferComplete,
    });

    useErrorAlert(hookError, 'send-pet', 'The pet could not be sent. Please try again.');

    const addressPlaceholder = addrCaps.placeholder;
    const addressLabel = addrCaps.label;

    const validateRecipient = (raw: string): string | null => {
        const trimmed = raw.trim();
        if (!trimmed) return 'Please enter a recipient address';
        if (!addrCaps.isValid(trimmed)) return `Please enter a valid ${chainLabel} address`;
        if (trimmed.toLowerCase() === (walletAddress ?? '').toLowerCase()) {
            return 'You cannot send a pet to yourself';
        }
        return null;
    };

    const handleSend = async () => {
        // Said under the field it is about, rather than as an alert across the screen.
        const validationMessage = validateRecipient(recipientAddress);
        if (validationMessage) {
            setInvalidReason(validationMessage);
            return;
        }

        setInvalidReason(null);

        try {
            await mutate({ to: recipientAddress.trim(), petId: petId.toString() });
        } catch (err) {
            console.error('[send-pet]', err);
        }
    };

    const handleClose = () => {
        if (!isPending) {
            setRecipientAddress('');
            setInvalidReason(null);
            reset();
            onClose();
        }
    };

    return (
        <NeonModal
            isOpen={isOpen}
            onRequestClose={handleClose}
            title="Send Pet"
            contentClassName={styles.sendPetBody}
        >
            <div className={styles.preview}>
                <h3>{pet.name}</h3>
                <div className={styles.details}>
                    <p>
                        <strong>Level:</strong> {pet.level}
                    </p>
                    <p>
                        <strong>DNA:</strong> {pet.dna.toString()}
                    </p>
                    <p>
                        <strong>Rarity:</strong> {getRarityName(pet.rarity, pet.chain)}
                    </p>
                </div>
            </div>

            {marriage.isMarried && (
                <div className={styles.gearNotice} role="status">
                    <strong>Sending ends its marriage</strong>
                    <p>
                        {pet.name}&apos;s marriage was made with you as its owner, so it lapses when
                        the pet changes hands, and with it breeding with its spouse.
                    </p>
                </div>
            )}

            {/* Not two states but several. An unanswered read returns an empty list exactly like
                a bare pet does, and the query is disabled until the caller is authenticated, so
                falling through to silence would drop the warning in precisely the cases where
                nobody can see what is about to leave. */}
            {blockedByGear && (
                <div className={styles.gearNotice} role="status">
                    <strong>Unequip before sending</strong>
                    <p>
                        Pets and items are separate assets, so this send will be rejected while
                        the pet is wearing gear. Unequip these in the Equipment panel first —
                        they stay in your bag.
                    </p>
                    <ul>
                        {equipped.map(({ slot, item }) => (
                            <li
                                key={slot}
                                style={{ '--rarity': getItemRarityColor(item.rarity) } as React.CSSProperties}
                            >
                                <span className={styles.gearSlot}>{SLOT_LABEL[slot] ?? `Slot ${slot}`}</span>
                                <span className={styles.gearName}>{item.name}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {!gearKnown && (
                <p className={styles.gearUnknown} role="status">
                    {!isAuthenticated
                        ? 'Sign in to see whether this pet is wearing gear. If it is, the send will be rejected until you unequip it.'
                        : gearLoading
                          ? 'Checking gear…'
                          : 'Could not check this pet’s equipment. If it is wearing any, the send will be rejected until you unequip it.'}
                </p>
            )}

            <div className={styles.recipient}>
                <label htmlFor="recipient">{addressLabel}</label>
                <input
                    id="recipient"
                    type="text"
                    value={recipientAddress}
                    onChange={(e) => {
                        setRecipientAddress(e.target.value);
                        setInvalidReason(null);
                    }}
                    placeholder={addressPlaceholder}
                    disabled={isPending}
                    className={invalidReason ? styles.invalid : undefined}
                    aria-invalid={Boolean(invalidReason)}
                    aria-describedby={invalidReason ? 'recipient-problem' : undefined}
                />
                {invalidReason && (
                    <p id="recipient-problem" className={styles.problem} role="alert">
                        {invalidReason}
                    </p>
                )}
            </div>

            <div className={styles.actions}>
                <NeonButton tone="ghost" onClick={handleClose} disabled={isPending}>
                    Cancel
                </NeonButton>
                <NeonButton
                    tone="amber"
                    onClick={handleSend}
                    disabled={!recipientAddress || isPending || blockedByGear}
                >
                    {isPending ? 'Sending...' : 'Send Pet'}
                </NeonButton>
            </div>

            <TransactionStatus lifecycle={lifecycle} />
        </NeonModal>
    );
};

export default SendPetModal;

