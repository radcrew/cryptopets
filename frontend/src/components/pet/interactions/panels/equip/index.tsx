import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
 * the player watches — request, reveal, settle — and this has none: a change of gear is one
 * transaction whose only intermediate state is the wallet, which `TransactionStatus`
 * already renders.
 *
 * Three slots are always drawn, filled or not. An empty slot is information ("you could
 * put something here"), and rendering only what is equipped would make a bare pet look
 * like a pet with no slots.
 *
 * The player plans the whole loadout first: an item for any slot from tiles (`ItemChooser`:
 * picture, name and tier's frame), a worn item taken off, a slot changed back. One Confirm then
 * sends it all as `ItemCore.setLoadout`, so a whole change of gear, swaps included, is one
 * signature rather than one a slot.
 */

const SLOTS = [
    { index: SLOT.weapon, label: 'Weapon', area: 'weapon' },
    { index: SLOT.armor, label: 'Armor', area: 'armor' },
    { index: SLOT.trinket, label: 'Trinket', area: 'trinket' },
] as const;

/** How often the pet's gear is read again while a confirmed change waits to be indexed. */
const INDEX_POLL_MS = 2_000;
/**
 * How long a confirmed change is shown over the indexed gear at most. Past it the index is
 * believed again, so a change made since on another device cannot hold a slot here, and the
 * polling with it, for good. Well past the few minutes the indexer has been seen to lag.
 */
const LANDED_MAX_MS = 10 * 60_000;

/** By slot, what the player plans: an item to wear, or null to take one off. A slot not listed keeps what it has. */
type Plan = Partial<Record<number, ItemDefinition | null>>;
const NO_PLAN: Plan = {};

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
    const [plan, setPlan] = useState<Plan>({});
    /** The slot whose chooser is open. */
    const [choosing, setChoosing] = useState<number | null>(null);

    const petId = selectedPet || null;
    const { entries, refetch: refetchInventory } = useInventory({ chain });
    const { bySlot, isLoading: slotsLoading, refetch: refetchGear } = usePetEquipment({ chain, petId });
    const { canEquip, setLoadout, loadoutLifecycle, isPending } = useEquipItem({ chain, petId });

    useErrorAlert(loadoutLifecycle.error, 'equip', 'The gear could not be changed. Please try again.');

    // The loadout sent, followed from the wallet to its receipt. `setLoadout` resolves when the
    // wallet hands the transaction over, not when it is mined. Once the receipt is in, the change
    // is done on chain, so the slots show it at once (`landed`) and the panel is free again; the
    // indexed gear, which can lag the chain by minutes after a busy spell, is read again every
    // couple of seconds until it agrees, and then the overlay goes.
    const [sent, setSent] = useState<Plan | null>(null);
    // Kept by pet, so switching to another pet and back still shows a change the indexer has
    // not caught up with. The pet picker is locked while a change is in flight, so what is
    // sent is always the selected pet's.
    const [landedByPet, setLandedByPet] = useState<Record<string, Plan>>({});
    const landed = (petId ? landedByPet[petId] : undefined) ?? NO_PLAN;
    const setLanded = useCallback(
        (update: (current: Plan) => Plan) => {
            if (!petId) return;
            setLandedByPet((all) => ({ ...all, [petId]: update(all[petId] ?? NO_PLAN) }));
        },
        [petId],
    );
    const reads = useRef({ refetchGear, refetchInventory });
    reads.current = { refetchGear, refetchInventory };

    useEffect(() => {
        if (!sent) return;
        if (loadoutLifecycle.phase === 'success') {
            setLanded((current) => ({ ...current, ...sent }));
            setPlan({});
            setSent(null);
            reads.current.refetchGear();
            reads.current.refetchInventory();
        } else if (loadoutLifecycle.phase === 'error') {
            setSent(null);
        }
    }, [sent, loadoutLifecycle.phase, setLanded]);

    // Each landed slot goes once the indexed gear shows it.
    useEffect(() => {
        const caughtUp = Object.entries(landed).filter(([slot, item]) =>
            item ? bySlot.get(Number(slot))?.item.itemType === item.itemType : !bySlot.has(Number(slot)),
        );
        if (caughtUp.length === 0) return;
        setLanded((current) => {
            const next = { ...current };
            for (const [slot] of caughtUp) delete next[Number(slot)];
            return next;
        });
        reads.current.refetchInventory();
    }, [landed, bySlot, setLanded]);
    const waiting = Object.keys(landed).length > 0;
    useEffect(() => {
        if (!waiting) return undefined;
        const poll = setInterval(() => reads.current.refetchGear(), INDEX_POLL_MS);
        return () => clearInterval(poll);
    }, [waiting]);
    useEffect(() => {
        if (!waiting) return undefined;
        const giveUp = setTimeout(() => setLanded(() => NO_PLAN), LANDED_MAX_MS);
        return () => clearTimeout(giveUp);
    }, [landed, waiting, setLanded]);

    // Another pet's slots are another story: what the last pet had planned or pending goes.
    useEffect(() => {
        setPlan({});
        setSent(null);
    }, [petId]);

    /** What a slot holds now as far as the player is concerned: a confirmed change, or the indexed gear. */
    const wornAt = (slot: number): ItemDefinition | null =>
        slot in landed ? (landed[slot] ?? null) : (bySlot.get(slot)?.item ?? null);
    /** What a slot will hold once the plan is confirmed. */
    const plannedAt = (slot: number): ItemDefinition | null => (slot in plan ? (plan[slot] ?? null) : wornAt(slot));
    /** The slots whose planned item differs from the one worn. */
    const changes = SLOTS.filter(({ index }) => plannedAt(index)?.itemType !== wornAt(index)?.itemType);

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

    const busy = isPending || sent !== null;

    /** An item planned for another slot with `item`'s effect, which a battle would refuse. */
    const clashFor = (slot: number, item: ItemDefinition) =>
        sameEffectWorn(
            item,
            SLOTS.filter((s) => s.index !== slot)
                .map((s) => plannedAt(s.index))
                .filter((planned): planned is ItemDefinition => planned !== null),
        );
    const clashes = SLOTS.map(({ index }) => {
        const planned = plannedAt(index);
        return planned ? clashFor(index, planned) : null;
    }).filter((clash): clash is ItemDefinition => clash !== null);

    const confirm = async () => {
        // The key is disabled for this; this only stops a double tap racing a re-render.
        if (busy || !selectedPet || changes.length === 0 || clashes.length > 0) return;
        loadoutLifecycle.reset();
        // Only the slots changed: the others are sent as the chain has them, read at sending, so a
        // slot shown from a lagging index cannot undo a change made a moment ago.
        const loadout = Object.fromEntries(changes.map(({ index }) => [index, plannedAt(index)?.itemType ?? null]));
        setSent(Object.fromEntries(changes.map(({ index }) => [index, plannedAt(index)])));
        try {
            await setLoadout(loadout);
        } catch (err) {
            setSent(null);
            console.error('[equip]', err);
        }
    };

    const chooserSlot = SLOTS.find((s) => s.index === choosing);
    const chooserOptions: ItemOption[] =
        choosing === null
            ? []
            : (bySlotChoices.get(choosing) ?? []).map(({ item, quantity }) => {
                  const clash = clashFor(choosing, item);
                  return { item, quantity, blockedBy: clash ? `Same effect as ${clash.name}` : null };
              });

    /** The plan in words, for the bar and for screen readers: "Wear Chainspark Rod. Take off Oracle Lens." */
    const summary = changes
        .map(({ index }) => {
            const planned = plannedAt(index);
            const worn = wornAt(index);
            if (!planned) return `Take off ${worn?.name ?? 'the item'}`;
            return worn ? `Swap ${worn.name} for ${planned.name}` : `Wear ${planned.name}`;
        })
        .join('. ');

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
                                const planned = plannedAt(index);
                                const changed = planned?.itemType !== worn?.itemType;
                                const options = bySlotChoices.get(index) ?? [];
                                // The well shows what the slot will hold, faded while it is only
                                // planned, or, for an item coming off, the worn one faded.
                                const pictured = planned ?? (changed ? worn : null);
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
                                            what is planned for it, or an empty well. */}
                                        <span className={clsx(styles.well, !changed && worn && styles.filled, changed && pictured && styles.staged)} aria-hidden>
                                            {pictured ? (
                                                <>
                                                    <ItemArt item={pictured} />
                                                    <span className={styles.tag}>
                                                        {changed && !planned ? 'Coming off' : describeItemEffect(pictured.effect) ?? pictured.name}
                                                    </span>
                                                </>
                                            ) : null}
                                        </span>

                                        <span className={styles.equipped}>
                                            <span className={styles.equippedName}>{planned?.name ?? (changed ? `Taking off ${worn?.name}` : 'Empty')}</span>
                                            <span className={styles.equippedEffect}>
                                                {changed ? 'Planned. Confirm below.' : planned ? describeItemEffect(planned.effect) : options.length === 0 ? 'Nothing in your bag for this slot.' : ''}
                                            </span>
                                        </span>

                                        <span className={styles.keys}>
                                            {changed ? (
                                                <NeonButton
                                                    tone="ghost"
                                                    size="sm"
                                                    onClick={() =>
                                                        setPlan((current) => {
                                                            const next = { ...current };
                                                            delete next[index];
                                                            return next;
                                                        })
                                                    }
                                                    disabled={busy}
                                                >
                                                    Undo
                                                </NeonButton>
                                            ) : planned ? (
                                                <NeonButton tone="ghost" size="sm" onClick={() => setPlan((current) => ({ ...current, [index]: null }))} disabled={busy}>
                                                    Take off
                                                </NeonButton>
                                            ) : null}
                                            <NeonButton size="sm" onClick={() => setChoosing(index)} disabled={options.length === 0 || busy}>
                                                {planned ? 'Change' : `Choose a ${label.toLowerCase()}`}
                                            </NeonButton>
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>

                {/* One Confirm for the whole plan: every slot's change in one transaction, so the
                    wallet asks once however many slots change. */}
                {selectedPet && canEquip && changes.length > 0 && (
                    <div className={styles.confirmBar}>
                        <p className={styles.plan} role="status">
                            {busy
                                ? 'Waiting for the wallet and the chain…'
                                : clashes.length > 0
                                  ? `${clashes[0]!.name} has the same effect as another planned item. A pet can wear only one of each effect.`
                                  : `${summary}.`}
                        </p>
                        <span className={styles.keys}>
                            <NeonButton tone="ghost" size="sm" onClick={() => setPlan({})} disabled={busy}>
                                Cancel
                            </NeonButton>
                            <NeonButton tone="amber" size="sm" onClick={() => void confirm()} disabled={busy || !isConnected || clashes.length > 0}>
                                {changes.length === 1 ? 'Confirm change' : `Confirm ${changes.length} changes`}
                            </NeonButton>
                        </span>
                    </div>
                )}

                {/* In the pets tray, above the dock: the same place on every screen. */}
                <PetTray label="Your roster">
                    <TrayList title="Your roster">
                        <PetPicker
                            pets={pets.map((pet) => ({ id: String(pet.id), pet }))}
                            value={selectedPet}
                            onChange={setSelectedPet}
                            disabled={busy}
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

                {/* Done on chain and shown in its slots; the indexed list it is read back from can
                    lag the chain after a busy spell, so the lag is named rather than waited on. */}
                {waiting && (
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
                selected={choosing === null ? null : (plannedAt(choosing)?.itemType ?? null)}
                onPick={(item) => {
                    if (choosing !== null) setPlan((current) => ({ ...current, [choosing]: item }));
                }}
            />

            <TransactionStatus lifecycle={loadoutLifecycle} />
        </>
    );
};

export default EquipPanel;
