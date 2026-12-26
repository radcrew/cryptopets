import React, { useEffect, useState } from 'react';
import {
    describeItemEffect,
    getItemRarityColor,
    getItemRarityName,
    sameEffectWorn,
    SLOT_NAMES,
    useEquipItem,
    usePetEquipment,
    type ItemDefinition,
    type Pet,
    type PetChain,
} from '@shared/core';

import ItemArt from '@components/item/item-art';
import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import PetPicker from '@components/ui/pet-picker';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './index.module.css';

type EquipDialogProps = {
    onClose: () => void;
    item: ItemDefinition;
    pets: readonly Pet[];
    chain: PetChain | null;
};

/**
 * Equipping one item from the Bag: the item in its tier's frame, the player's pets to choose from
 * by picture and name, where it goes on the chosen pet and what stands in the way, and a Confirm
 * key, the only thing here that asks the wallet.
 *
 * Confirm sends the pet's whole loadout with this item in its slot (`ItemCore.setLoadout`), so
 * putting it on, or swapping it for what the pet wears there, is one signature. Once the
 * transaction confirms, the dialog believes the chain and says it is done, while the indexed
 * gear catches up in the background.
 */
const EquipDialog: React.FC<EquipDialogProps> = ({ onClose, item, pets, chain }) => {
    const [petId, setPetId] = useState<string>(pets[0] ? String(pets[0].id) : '');
    const pet = pets.find((p) => String(p.id) === petId) ?? null;
    const slot = item.slot ?? 0;
    const slotName = SLOT_NAMES[slot] ?? 'gear';

    const { bySlot, isLoading } = usePetEquipment({ chain, petId: petId || null });
    const { canEquip, setLoadout, loadoutLifecycle, isPending } = useEquipItem({ chain, petId: petId || null });
    useErrorAlert(loadoutLifecycle.error, 'equip', 'The gear could not be changed. Please try again.');

    // Sent, and then done on chain: the dialog says so once the receipt is in.
    const [sending, setSending] = useState(false);
    const [equipped, setEquipped] = useState(false);
    useEffect(() => {
        if (!sending) return;
        if (loadoutLifecycle.phase === 'success') {
            setEquipped(true);
            setSending(false);
        } else if (loadoutLifecycle.phase === 'error') {
            setSending(false);
        }
    }, [sending, loadoutLifecycle.phase]);

    const occupant = bySlot.get(slot)?.item ?? null;
    const alreadyWorn = occupant?.itemType === item.itemType;
    const worn = [...bySlot.entries()].filter(([s]) => s !== slot).map(([, e]) => e.item);
    const clash = sameEffectWorn(item, worn);
    const working = sending || isPending;

    const confirm = async () => {
        loadoutLifecycle.reset();
        setSending(true);
        // The pet's loadout as it is, with this item in its slot: one transaction, swap included.
        const loadout = [0, 1, 2].map((s) => (s === slot ? item.itemType : (bySlot.get(s)?.item.itemType ?? null))) as [
            string | null,
            string | null,
            string | null,
        ];
        try {
            await setLoadout(loadout);
        } catch (err) {
            setSending(false);
            console.error('[equip]', err);
        }
    };

    // What stands between this item and the chosen pet, said in words, or null when nothing does.
    const blocker = !pet
        ? 'Choose a pet to wear it.'
        : !canEquip
          ? 'Equipping is not available on this deployment yet.'
          : alreadyWorn
            ? `${pet.name} already wears it.`
            : clash
              ? `${pet.name} already wears ${clash.name}, which has the same effect. Take that off first.`
              : null;

    return (
        <NeonModal isOpen onRequestClose={onClose} title={`Equip ${item.name}`} className={styles.dialog} contentClassName={styles.body}>
            <div className={styles.item} style={{ '--rarity': getItemRarityColor(item.rarity) } as React.CSSProperties}>
                <span className={styles.art}>
                    <ItemArt item={item} />
                </span>
                <span className={styles.facts}>
                    <span className={styles.rarity}>
                        {getItemRarityName(item.rarity)} {slotName}
                    </span>
                    {describeItemEffect(item.effect) && <b className={styles.effect}>{describeItemEffect(item.effect)}</b>}
                    <span className={styles.description}>{item.description}</span>
                </span>
            </div>

            {equipped ? (
                <>
                    <p className={styles.done} role="status">
                        {pet?.name ?? 'Your pet'} wears {item.name} now. It shows on the pet in a moment.
                    </p>
                    <span className={styles.keys}>
                        <NeonButton tone="amber" size="sm" onClick={onClose}>
                            Done
                        </NeonButton>
                    </span>
                </>
            ) : (
                <>
                    <div className={styles.pets}>
                        <span className={styles.label}>Choose a pet</span>
                        <PetPicker
                            layout="strip"
                            label="Pet to equip"
                            pets={pets.map((p) => ({ id: String(p.id), pet: p }))}
                            value={petId}
                            onChange={setPetId}
                            disabled={working}
                            emptyHint="You have no pets yet."
                        />
                    </div>

                    <p className={styles.where} role="status">
                        {blocker ??
                            (isLoading
                                ? `Reading what ${pet?.name} wears…`
                                : occupant
                                  ? `Replaces ${occupant.name} in ${pet?.name}'s ${slotName} slot. ${occupant.name} goes back to your bag.`
                                  : `Goes in ${pet?.name}'s ${slotName} slot.`)}
                    </p>

                    {working && (
                        <p className={styles.where} role="status">
                            {loadoutLifecycle.phase === 'awaiting-wallet' ? 'Confirm in your wallet…' : 'Waiting for the chain…'}
                        </p>
                    )}

                    <span className={styles.keys}>
                        <NeonButton tone="ghost" size="sm" onClick={onClose} disabled={working}>
                            Cancel
                        </NeonButton>
                        <NeonButton tone="amber" size="sm" onClick={() => void confirm()} disabled={working || isLoading || blocker !== null}>
                            Confirm
                        </NeonButton>
                    </span>
                </>
            )}
        </NeonModal>
    );
};

export default EquipDialog;
