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
 * ItemCore only equips into an empty slot, so a slot the pet already fills offers its item's
 * removal first, as its own signature, rather than chaining two wallet prompts behind one key.
 * Once a transaction confirms, the dialog believes the chain: the slot it emptied reads as empty
 * at once, and an equip reads as done, while the indexed gear catches up in the background.
 */
const EquipDialog: React.FC<EquipDialogProps> = ({ onClose, item, pets, chain }) => {
    const [petId, setPetId] = useState<string>(pets[0] ? String(pets[0].id) : '');
    const pet = pets.find((p) => String(p.id) === petId) ?? null;
    const slot = item.slot ?? 0;
    const slotName = SLOT_NAMES[slot] ?? 'gear';

    const { bySlot, isLoading } = usePetEquipment({ chain, petId: petId || null });
    const { canEquip, equip, unequip, equipLifecycle, unequipLifecycle, isPending } = useEquipItem({ chain, petId: petId || null });
    useErrorAlert(equipLifecycle.error ?? unequipLifecycle.error, 'equip', 'The gear could not be changed. Please try again.');

    // What the chain has done that the indexed gear may not show yet: the slot emptied for this
    // pet, and the equip itself.
    const [cleared, setCleared] = useState<string | null>(null);
    const [equipped, setEquipped] = useState(false);
    const [step, setStep] = useState<'idle' | 'clearing' | 'equipping'>('idle');
    useEffect(() => {
        if (step === 'clearing' && unequipLifecycle.phase === 'success') {
            setCleared(petId);
            setStep('idle');
        } else if (step === 'equipping' && equipLifecycle.phase === 'success') {
            setEquipped(true);
            setStep('idle');
        } else if ((step === 'clearing' && unequipLifecycle.phase === 'error') || (step === 'equipping' && equipLifecycle.phase === 'error')) {
            setStep('idle');
        }
    }, [step, petId, equipLifecycle.phase, unequipLifecycle.phase]);
    // Another pet starts afresh.
    useEffect(() => setCleared(null), [petId]);

    const occupant = cleared === petId ? null : (bySlot.get(slot)?.item ?? null);
    const worn = [...bySlot.entries()].filter(([s]) => s !== slot).map(([, e]) => e.item);
    const clash = sameEffectWorn(item, worn);
    const working = step !== 'idle' || isPending;
    const phase = step === 'clearing' ? unequipLifecycle.phase : equipLifecycle.phase;

    const run = async (which: 'clearing' | 'equipping') => {
        (which === 'clearing' ? unequipLifecycle : equipLifecycle).reset();
        setStep(which);
        try {
            if (which === 'clearing') await unequip(slot);
            else await equip(slot, item.itemType);
        } catch (err) {
            setStep('idle');
            console.error('[equip]', err);
        }
    };

    // What stands between this item and the chosen pet, said in words, or null when nothing does.
    const blocker = !pet
        ? 'Choose a pet to wear it.'
        : !canEquip
          ? 'Equipping is not available on this deployment yet.'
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
                                  ? `${pet?.name} wears ${occupant.name} in its ${slotName} slot. Take it off first, then confirm.`
                                  : `Goes in ${pet?.name}'s ${slotName} slot.`)}
                    </p>

                    {working && (
                        <p className={styles.where} role="status">
                            {phase === 'awaiting-wallet' ? 'Confirm in your wallet…' : 'Waiting for the chain…'}
                        </p>
                    )}

                    <span className={styles.keys}>
                        <NeonButton tone="ghost" size="sm" onClick={onClose} disabled={working}>
                            Cancel
                        </NeonButton>
                        {occupant && !blocker ? (
                            <NeonButton tone="amber" size="sm" onClick={() => void run('clearing')} disabled={working || isLoading}>
                                Take off {occupant.name}
                            </NeonButton>
                        ) : (
                            <NeonButton
                                tone="amber"
                                size="sm"
                                onClick={() => void run('equipping')}
                                disabled={working || isLoading || blocker !== null}
                            >
                                Confirm
                            </NeonButton>
                        )}
                    </span>
                </>
            )}
        </NeonModal>
    );
};

export default EquipDialog;
