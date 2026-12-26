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
 */

const SLOTS = [
    { index: SLOT.weapon, label: 'Weapon', area: 'weapon' },
    { index: SLOT.armor, label: 'Armor', area: 'armor' },
    { index: SLOT.trinket, label: 'Trinket', area: 'trinket' },
] as const;

/** How often the pet's gear is read again while a mined change waits to be indexed. */
const INDEX_POLL_MS = 2_000;

/**
 * An equip or unequip that has been sent: its slot, the item going in (null when one comes off),
 * and whether its transaction is mined yet. It stays until the indexed gear shows the change.
 */
type Change = { slot: number; itemType: string | null; mined: boolean };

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
    /** Which item is chosen per slot, before the player commits it. */
    const [choice, setChoice] = useState<Record<number, string>>({});

    const petId = selectedPet || null;
    const { entries, refetch: refetchInventory } = useInventory({ chain });
    const { bySlot, isLoading: slotsLoading, refetch: refetchGear } = usePetEquipment({ chain, petId });
    const { canEquip, equip, unequip, equipLifecycle, unequipLifecycle, isPending } = useEquipItem({
        chain,
        petId,
    });

    useErrorAlert(equipLifecycle.error ?? unequipLifecycle.error, 'equip', 'The gear could not be changed. Please try again.');

    // The change sent, followed from the wallet to the indexed gear. `equip` and `unequip`
    // resolve when the wallet hands the transaction over, not when it is mined, so the gear
    // read straight after them is the old one. The panel waits for the receipt, then reads the
    // pet's gear again every couple of seconds until the indexer has written the change; until
    // then the slot says what is happening and offers nothing that would revert.
    const [change, setChange] = useState<Change | null>(null);
    const changeLifecycle = change ? (change.itemType ? equipLifecycle : unequipLifecycle) : null;
    const reads = useRef({ refetchGear, refetchInventory });
    reads.current = { refetchGear, refetchInventory };

    useEffect(() => {
        if (!change || change.mined || !changeLifecycle) return;
        if (changeLifecycle.phase === 'success') {
            setChange({ ...change, mined: true });
            reads.current.refetchGear();
        } else if (changeLifecycle.phase === 'error') {
            setChange(null);
        }
    }, [change, changeLifecycle]);

    const indexed =
        change?.mined === true &&
        (change.itemType ? bySlot.get(change.slot)?.item.itemType === change.itemType : !bySlot.has(change.slot));

    useEffect(() => {
        if (!change?.mined) return undefined;
        if (indexed) {
            // The item has left the bag (or come back to it): its count is read again too.
            reads.current.refetchInventory();
            setChoice((current) => ({ ...current, [change.slot]: '' }));
            setChange(null);
            return undefined;
        }
        const poll = setInterval(() => reads.current.refetchGear(), INDEX_POLL_MS);
        return () => clearInterval(poll);
    }, [change, indexed]);

    // Another pet's slots are another story: a change still waiting on the last pet's gear
    // stops being followed here once the player moves on.
    useEffect(() => setChange(null), [petId]);

    /**
     * Held equipment, bucketed by the slot it goes in.
     *
     * Filtered from the bag rather than fetched separately: the inventory read is already
     * on screen, and an item's slot is part of its definition, so a second query would ask
     * the server for something the client can answer.
     */
    const bySlotChoices = useMemo(() => {
        const buckets = new Map<number, ItemDefinition[]>();
        for (const entry of entries) {
            if (entry.item.category !== 'equipment' || entry.item.slot == null) continue;
            const bucket = buckets.get(entry.item.slot);
            if (bucket) bucket.push(entry.item);
            else buckets.set(entry.item.slot, [entry.item]);
        }
        return buckets;
    }, [entries]);

    const selectedPetObj = pets.find((pet) => String(pet.id) === selectedPet) ?? null;

    const busy = isPending || change != null;

    const send = async (slot: number, itemType: string | null) => {
        // The keys are disabled for each of these; this only stops a double tap racing a re-render.
        if (busy || !selectedPet) return;
        // A lifecycle still showing the last change's success would read as this one mined.
        (itemType ? equipLifecycle : unequipLifecycle).reset();
        setChange({ slot, itemType, mined: false });
        try {
            if (itemType) await equip(slot, itemType);
            else await unequip(slot);
        } catch (err) {
            setChange(null);
            console.error('[equip]', err);
        }
    };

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
                                const equipped = bySlot.get(index);
                                const options = bySlotChoices.get(index) ?? [];
                                // What the other slots hold: a second item of one Pulse Armory effect
                                // is offered disabled, since a battle would refuse the pet.
                                const wornElsewhere = [...bySlot.entries()].filter(([slot]) => slot !== index).map(([, worn]) => worn.item);
                                const clashOf = (item: ItemDefinition) => sameEffectWorn(item, wornElsewhere);
                                const chosen = options.find((item) => item.itemType === choice[index]);
                                const changing = change?.slot === index ? change : null;
                                const incoming = changing?.itemType
                                    ? options.find((item) => item.itemType === changing.itemType)
                                    : undefined;
                                return (
                                    <li
                                        key={index}
                                        className={clsx(styles.slot, styles[area])}
                                        style={
                                            equipped
                                                ? ({ '--rarity': getItemRarityColor(equipped.item.rarity) } as React.CSSProperties)
                                                : undefined
                                        }
                                    >
                                        <span className={styles.slotLabel}>{label}</span>

                                        {/* The slot itself: what is worn there, its effect on a tag,
                                            or an empty well. */}
                                        <span className={clsx(styles.well, equipped && styles.filled)} aria-hidden>
                                            {equipped ? (
                                                <>
                                                    <ItemArt item={equipped.item} />
                                                    {describeItemEffect(equipped.item.effect) && (
                                                        <span className={styles.tag}>
                                                            {describeItemEffect(equipped.item.effect)}
                                                        </span>
                                                    )}
                                                </>
                                            ) : null}
                                        </span>

                                        {changing ? (
                                            // Sent and not yet in the indexed gear: said in the slot it
                                            // is for, with nothing offered that would revert meanwhile.
                                            <span className={styles.equipped} role="status">
                                                <span className={styles.equippedName}>
                                                    {changing.itemType
                                                        ? `Equipping ${incoming?.name ?? 'the item'}…`
                                                        : `Taking off ${equipped?.item.name ?? 'the item'}…`}
                                                </span>
                                                <span className={styles.equippedEffect}>
                                                    {changing.mined ? 'Confirmed. Waiting for it to be indexed.' : 'Waiting for the wallet and the chain.'}
                                                </span>
                                            </span>
                                        ) : equipped ? (
                                            <>
                                                <span className={styles.equipped}>
                                                    <span className={styles.equippedName}>
                                                        {equipped.item.name}
                                                    </span>
                                                    <span className={styles.equippedEffect}>
                                                        {describeItemEffect(equipped.item.effect)}
                                                    </span>
                                                </span>
                                                <NeonButton
                                                    tone="ghost"
                                                    size="sm"
                                                    onClick={() => void send(index, null)}
                                                    disabled={busy || !isConnected}
                                                >
                                                    Unequip
                                                </NeonButton>
                                            </>
                                        ) : (
                                            <>
                                                <select
                                                    className={styles.select}
                                                    aria-label={`${label} to equip`}
                                                    value={choice[index] ?? ''}
                                                    onChange={(event) =>
                                                        setChoice((current) => ({
                                                            ...current,
                                                            [index]: event.target.value,
                                                        }))
                                                    }
                                                    disabled={options.length === 0 || busy}
                                                >
                                                    <option value="">
                                                        {options.length === 0
                                                            ? 'Nothing for this slot'
                                                            : 'Choose an item…'}
                                                    </option>
                                                    {options.map((item) => {
                                                        const clash = clashOf(item);
                                                        return (
                                                            <option key={item.itemType} value={item.itemType} disabled={clash !== null}>
                                                                {item.name}
                                                                {describeItemEffect(item.effect)
                                                                    ? ` — ${describeItemEffect(item.effect)}`
                                                                    : ''}
                                                                {clash ? ` (same effect as ${clash.name})` : ''}
                                                            </option>
                                                        );
                                                    })}
                                                </select>
                                                <NeonButton
                                                    tone="amber"
                                                    size="sm"
                                                    onClick={() => void send(index, choice[index] || null)}
                                                    disabled={busy || !choice[index] || !isConnected || (chosen !== undefined && clashOf(chosen) !== null)}
                                                >
                                                    Equip
                                                </NeonButton>
                                            </>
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

                {/* The lag is real and worth naming: these rows come from the indexed
                    projection, so a confirmed transaction shows up once the indexer has
                    seen it rather than the instant the wallet returns. Said from the receipt
                    until the change is read back, and not while the wallet is still open. */}
                {change?.mined && (
                    <p className={styles.status} role="status">
                        Waiting for the change to be indexed. This can take a moment after the
                        transaction confirms.
                    </p>
                )}
            </div>

            <TransactionStatus lifecycle={equipLifecycle.phase !== 'idle' ? equipLifecycle : unequipLifecycle} />
        </>
    );
};

export default EquipPanel;
