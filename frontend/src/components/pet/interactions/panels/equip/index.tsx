import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
    describeItemEffect,
    getItemRarityColor,
    sameEffectWorn,
    SLOT,
    useChainCapabilities,
    useEquipItem,
    useInventory,
    usePetEquipment,
    usePetList,
    type ItemDefinition,
} from '@shared/core';

import TransactionStatus from '@components/common/transaction-status';
import NeonButton from '@components/ui/neon-button';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import PetStage from '@components/game/pet-stage';
import ItemArt from '@components/item/item-art';
import ItemChooser, { type ItemOption } from '@components/item/item-chooser';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './index.module.css';

/**
 * Gear a pet (roadmap §4).
 *
 * Composes the shared hooks directly and keeps its state local, rather than sitting on a
 * controller hook. Per CLAUDE.md the test for a controller is a multi-step state machine
 * the player watches — request, reveal, settle — and this has none: an equip is one
 * transaction whose only intermediate state is the wallet, which `TransactionStatus`
 * already renders.
 *
 * Three slots are always drawn, filled or not. An empty slot is information ("you could
 * put something here"), and rendering only what is equipped would make a bare pet look
 * like a pet with no slots.
 *
 * An empty slot's item is chosen from tiles (`ItemChooser`: picture, name and tier's frame,
 * since a dropdown of 123 names told nothing apart) and staged in the slot, and only its
 * Confirm key asks the wallet, so every signature is one the player chose to make.
 */

const SLOTS = [
    { index: SLOT.weapon, label: 'Weapon', area: 'weapon' },
    { index: SLOT.armor, label: 'Armor', area: 'armor' },
    { index: SLOT.trinket, label: 'Trinket', area: 'trinket' },
] as const;

/** How often the pet's gear is read again while a confirmed change waits to be indexed. */
const INDEX_POLL_MS = 2_000;

/** An equip or unequip sent to the wallet: its slot, and the item going in (null when one comes off). */
type Change = { slot: number; item: ItemDefinition | null };

export type EquipPanelProps = {
    /**
     * Pet to open on, e.g. when the bag sends someone here to strip a specific one.
     *
     * A starting value, not a controlled prop: the picker inside stays usable, so arriving
     * with a pet chosen does not trap you on it. Changing it later re-selects, which is what
     * makes a second click from the bag land on the second pet.
     */
    initialPetId?: string | null;
};

const EquipPanel: React.FC<EquipPanelProps> = ({ initialPetId = null }) => {
    const { activeKind: chain, isConnected } = useChainCapabilities();
    const { pets } = usePetList();

    const [selectedPet, setSelectedPet] = useState<string>(initialPetId ?? '');
    // Follows the caller when it changes, so clicking a second pet in the bag moves the
    // selection rather than leaving the panel on the first.
    useEffect(() => {
        if (initialPetId) setSelectedPet(initialPetId);
    }, [initialPetId]);
    /** Which item is staged per slot, before the player confirms it. */
    const [choice, setChoice] = useState<Record<number, string>>({});
    /** The slot whose chooser is open. */
    const [choosing, setChoosing] = useState<number | null>(null);

    const petId = selectedPet || null;
    const { entries, refetch: refetchInventory } = useInventory({ chain });
    const { bySlot, isLoading: slotsLoading, refetch: refetchGear } = usePetEquipment({ chain, petId });
    const { canEquip, equip, unequip, equipLifecycle, unequipLifecycle, isPending } = useEquipItem({
        chain,
        petId,
    });

    useErrorAlert(equipLifecycle.error ?? unequipLifecycle.error, 'equip', 'The gear could not be changed. Please try again.');

    // The change sent, followed from the wallet to its receipt. `equip` and `unequip` resolve
    // when the wallet hands the transaction over, not when it is mined. Once the receipt is in,
    // the change is done on chain, so the slot shows it at once (`landed`) and the panel is
    // free again; the indexed gear, which can lag the chain by minutes after a busy spell, is
    // read again every couple of seconds until it agrees, and then the overlay goes.
    const [change, setChange] = useState<Change | null>(null);
    const [landed, setLanded] = useState<ReadonlyMap<number, ItemDefinition | null>>(new Map());
    const changeLifecycle = change ? (change.item ? equipLifecycle : unequipLifecycle) : null;
    const reads = useRef({ refetchGear, refetchInventory });
    reads.current = { refetchGear, refetchInventory };

    useEffect(() => {
        if (!change || !changeLifecycle) return;
        if (changeLifecycle.phase === 'success') {
            setLanded((current) => new Map(current).set(change.slot, change.item));
            setChoice((current) => ({ ...current, [change.slot]: '' }));
            setChange(null);
            reads.current.refetchGear();
            reads.current.refetchInventory();
        } else if (changeLifecycle.phase === 'error') {
            setChange(null);
        }
    }, [change, changeLifecycle]);

    // Each landed change goes once the indexed gear shows it.
    useEffect(() => {
        if (landed.size === 0) return;
        const caughtUp = [...landed].filter(([slot, item]) => (item ? bySlot.get(slot)?.item.itemType === item.itemType : !bySlot.has(slot)));
        if (caughtUp.length > 0) {
            setLanded((current) => {
                const next = new Map(current);
                for (const [slot] of caughtUp) next.delete(slot);
                return next;
            });
            reads.current.refetchInventory();
        }
    }, [landed, bySlot]);
    useEffect(() => {
        if (landed.size === 0) return undefined;
        const poll = setInterval(() => reads.current.refetchGear(), INDEX_POLL_MS);
        return () => clearInterval(poll);
    }, [landed.size]);

    // Another pet's slots are another story: what the last pet had pending stops being shown.
    useEffect(() => {
        setChange(null);
        setLanded(new Map());
        setChoice({});
    }, [petId]);

    /** What a slot holds as far as the player is concerned: a confirmed change, or the indexed gear. */
    const wornAt = (slot: number): ItemDefinition | null =>
        landed.has(slot) ? (landed.get(slot) ?? null) : (bySlot.get(slot)?.item ?? null);

    /**
     * Held equipment, bucketed by the slot it goes in, with how many are held.
     *
     * Filtered from the bag rather than fetched separately: the inventory read is already
     * on screen, and an item's slot is part of its definition, so a second query would ask
     * the server for something the client can answer.
     */
    const bySlotChoices = useMemo(() => {
        const buckets = new Map<number, { item: ItemDefinition; quantity: string }[]>();
        for (const entry of entries) {
            if (entry.item.category !== 'equipment' || entry.item.slot == null) continue;
            const bucket = buckets.get(entry.item.slot);
            const held = { item: entry.item, quantity: entry.quantity };
            if (bucket) bucket.push(held);
            else buckets.set(entry.item.slot, [held]);
        }
        return buckets;
    }, [entries]);

    const selectedPetObj = pets.find((pet) => String(pet.id) === selectedPet) ?? null;

    const busy = isPending || change != null;

    const send = async (slot: number, item: ItemDefinition | null) => {
        // The keys are disabled for each of these; this only stops a double tap racing a re-render.
        if (busy || !selectedPet) return;
        // A lifecycle still showing the last change's success would read as this one mined.
        (item ? equipLifecycle : unequipLifecycle).reset();
        setChange({ slot, item });
        try {
            if (item) await equip(slot, item.itemType);
            else await unequip(slot);
        } catch (err) {
            setChange(null);
            console.error('[equip]', err);
        }
    };

    /** An item already worn in another slot with `item`'s effect, which a battle would refuse. */
    const clashFor = (slot: number, item: ItemDefinition) =>
        sameEffectWorn(
            item,
            SLOTS.filter((s) => s.index !== slot)
                .map((s) => wornAt(s.index))
                .filter((worn): worn is ItemDefinition => worn !== null),
        );

    const chooserSlot = SLOTS.find((s) => s.index === choosing);
    const chooserOptions: ItemOption[] =
        choosing === null
            ? []
            : (bySlotChoices.get(choosing) ?? []).map(({ item, quantity }) => {
                  const clash = clashFor(choosing, item);
                  return { item, quantity, blockedBy: clash ? `Same effect as ${clash.name}` : null };
              });

    return (
        <>
            {/* No heading of its own: it is the Bag's Equipment tab, which names it. */}
            <div className="interface">
                {/* As the Equipment mockup sets it, like a character screen: the weapon's board on
                    the left, the pet on its stone pedestal in the middle with its armour under it,
                    and the trinket's board on the right. The pet is always drawn, with a "?"
                    before one is chosen, so nothing moves. */}
                <div className={styles.screen}>
                    {/* No name plate: the roster's chosen key names it, and the room under the
                        pet is its armour's. */}
                    <PetStage
                        className={styles.pet}
                        pet={selectedPetObj}
                        tone="amber"
                        ground="lab"
                        plate={false}
                        emptyHint="Pick a pet from your roster below."
                    />
                    {!canEquip && (
                        // Said out loud rather than shown as a dead control: on Solana there is
                        // no item contract yet, and on EVM the address may simply be unset.
                        <p className={styles.note}>Equipping is not available on this deployment yet.</p>
                    )}
                    {canEquip && !selectedPet && <p className={styles.note}>Choose a pet to see what it wears.</p>}
                    {selectedPet && canEquip && (
                        <ul className={styles.slots}>
                            {SLOTS.map(({ index, label, area }) => {
                                const worn = wornAt(index);
                                const options = bySlotChoices.get(index) ?? [];
                                const staged = options.find((held) => held.item.itemType === choice[index])?.item ?? null;
                                const stagedClash = staged ? clashFor(index, staged) : null;
                                const changing = change?.slot === index ? change : null;
                                // The well shows what is worn, or, faded, the item staged for it.
                                const pictured = worn ?? staged;
                                return (
                                    <li
                                        key={index}
                                        className={clsx(styles.slot, styles[area])}
                                        style={
                                            pictured
                                                ? ({ '--rarity': getItemRarityColor(pictured.rarity) } as React.CSSProperties)
                                                : undefined
                                        }
                                    >
                                        <span className={styles.slotLabel}>{label}</span>

                                        {/* The slot itself: what is worn there, its effect on a tag,
                                            what is staged for it, or an empty well. */}
                                        <span className={clsx(styles.well, worn && styles.filled, !worn && staged && styles.staged)} aria-hidden>
                                            {pictured ? (
                                                <>
                                                    <ItemArt item={pictured} />
                                                    {describeItemEffect(pictured.effect) && (
                                                        <span className={styles.tag}>{describeItemEffect(pictured.effect)}</span>
                                                    )}
                                                </>
                                            ) : null}
                                        </span>

                                        {changing ? (
                                            // Sent and not yet confirmed: said in the slot it is for,
                                            // with nothing offered that would race it.
                                            <span className={styles.equipped} role="status">
                                                <span className={styles.equippedName}>
                                                    {changing.item ? `Equipping ${changing.item.name}…` : `Taking off ${worn?.name ?? 'the item'}…`}
                                                </span>
                                                <span className={styles.equippedEffect}>Waiting for the wallet and the chain.</span>
                                            </span>
                                        ) : worn ? (
                                            <>
                                                <span className={styles.equipped}>
                                                    <span className={styles.equippedName}>{worn.name}</span>
                                                    <span className={styles.equippedEffect}>{describeItemEffect(worn.effect)}</span>
                                                </span>
                                                <NeonButton tone="ghost" size="sm" onClick={() => void send(index, null)} disabled={busy || !isConnected}>
                                                    Unequip
                                                </NeonButton>
                                            </>
                                        ) : staged ? (
                                            <>
                                                <span className={styles.equipped}>
                                                    <span className={styles.equippedName}>{staged.name}</span>
                                                    <span className={styles.equippedEffect}>
                                                        {stagedClash ? `Same effect as ${stagedClash.name}` : 'Confirm to put it on.'}
                                                    </span>
                                                </span>
                                                <span className={styles.keys}>
                                                    <NeonButton
                                                        tone="ghost"
                                                        size="sm"
                                                        onClick={() => setChoice((current) => ({ ...current, [index]: '' }))}
                                                        disabled={busy}
                                                    >
                                                        Cancel
                                                    </NeonButton>
                                                    <NeonButton
                                                        tone="amber"
                                                        size="sm"
                                                        onClick={() => void send(index, staged)}
                                                        disabled={busy || !isConnected || stagedClash !== null}
                                                    >
                                                        Confirm
                                                    </NeonButton>
                                                </span>
                                            </>
                                        ) : (
                                            <NeonButton size="sm" onClick={() => setChoosing(index)} disabled={options.length === 0 || busy}>
                                                {options.length === 0 ? 'Nothing for this slot' : `Choose a ${label.toLowerCase()}`}
                                            </NeonButton>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>

                {/* In the pets tray, above the dock: the same place on every screen. */}
                <PetTray label="Your roster">
                    <TrayList title="Your roster">
                        <PetPicker
                            pets={pets.map((pet) => ({ id: String(pet.id), pet }))}
                            value={selectedPet}
                            onChange={setSelectedPet}
                            disabled={isPending}
                            label="Pet to equip"
                            emptyHint="You have no pets yet."
                            layout="strip"
                        />
                    </TrayList>
                </PetTray>

                {selectedPet && canEquip && slotsLoading && (
                    <p className={styles.status} role="status">
                        Reading this pet’s gear…
                    </p>
                )}

                {/* Done on chain and shown in its slot; the indexed list it is read back from can
                    lag the chain after a busy spell, so the lag is named rather than waited on. */}
                {landed.size > 0 && (
                    <p className={styles.status} role="status">
                        Done. Your gear list catches up with the chain in a moment.
                    </p>
                )}
            </div>

            <ItemChooser
                isOpen={choosing !== null}
                onClose={() => setChoosing(null)}
                title={`Choose a ${chooserSlot?.label.toLowerCase() ?? 'item'}`}
                options={chooserOptions}
                selected={choosing === null ? null : choice[choosing] || null}
                onPick={(item) => {
                    if (choosing !== null) setChoice((current) => ({ ...current, [choosing]: item.itemType }));
                }}
            />

            <TransactionStatus lifecycle={equipLifecycle.phase !== 'idle' ? equipLifecycle : unequipLifecycle} />
        </>
    );
};

export default EquipPanel;
