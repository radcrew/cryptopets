import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import { useRoute } from '@react-navigation/native';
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

import SessionGate from '../components/SessionGate';
import ItemArt from '../components/ItemArt';
import PetPicker from '../components/PetPicker';
import { useNotifyError } from '../hooks/useNotifyError';
import { useTxErrorToast } from '../hooks/useTxErrorToast';
import type { RootStackParamList } from '../navigation/routes';
import { neon, neonGlow } from '../theme/neon';

const SLOTS = [
    { index: SLOT.weapon, label: 'Weapon' },
    { index: SLOT.armor, label: 'Armor' },
    { index: SLOT.trinket, label: 'Trinket' },
] as const;

/** How often the gear is read again while a confirmed change waits for the indexer. */
const INDEX_POLL_MS = 2_000;
/**
 * How long a confirmed change is shown over the indexed gear at most. Past it the index is
 * believed again, so a change made since on another device cannot hold a slot, and the
 * polling with it, for good.
 */
const LANDED_MAX_MS = 10 * 60_000;

/** A change sent to the wallet: the slot, and what it will hold (null once emptied). */
type Sent = { slot: number; item: ItemDefinition | null; kind: 'equip' | 'unequip' };

/**
 * Gear a pet (roadmap §4).
 *
 * Composes the shared hooks directly and keeps its state local. Per CLAUDE.md a
 * controller hook is for a multi-step state machine the player watches, and an equip has
 * none: one transaction whose only interim state is the wallet.
 *
 * **The player signs this, and no backend can.** `ItemCore.equip` requires `msg.sender`
 * to be the pet's owner, which is what makes gear in a battle snapshot checkable against
 * chain state by someone who does not trust the operator. The wallet prompt is the
 * feature, not friction to design away.
 *
 * All three slots are drawn whether filled or not. An empty slot is information; showing
 * only what is equipped would make a bare pet look like a pet with no slots.
 *
 * The lists refresh from the indexed projection rather than the chain, and the indexer can
 * lag the chain by minutes after a busy spell. So once a change's receipt is in, its slot
 * shows it at once (`landed`), and the gear is read again every couple of seconds until
 * the indexed projection agrees; a slot that still looked unchanged invited a second,
 * failing transaction.
 *
 * A pet may not wear two items with one effect (a battle would be refused as
 * `equipment-effect-conflict`), so an item whose effect another slot holds is offered
 * disabled, naming that item, as the web's Equipment tab does.
 */
export default function EquipScreen() {
    const route = useRoute<RouteProp<RootStackParamList, 'Equip'>>();
    const { activeKind: chain, isConnected } = useChainCapabilities();
    const { pets } = usePetList();
    const notifyError = useNotifyError();

    const [selected, setSelected] = useState(route.params?.petId ?? '');

    /**
     * Follow the caller when it sends a different pet, for the same reason the battle
     * panel does: a `useState` initializer reads its argument once, and navigating to a
     * screen already on the stack reuses the mounted instance rather than remounting it.
     * Arriving from a second pet's card would otherwise leave this on the first.
     */
    const petIdParam = route.params?.petId;
    useEffect(() => {
        if (petIdParam) setSelected(petIdParam);
    }, [petIdParam]);
    /** Which item is chosen per slot, before the player commits it. */
    const [choice, setChoice] = useState<Record<number, string>>({});

    const petId = selected || null;
    const { entries, refetch: refetchInventory } = useInventory({ chain });
    const { bySlot, isLoading: slotsLoading, refetch: refetchGear } = usePetEquipment({ chain, petId });
    const { canEquip, equip, unequip, equipLifecycle, unequipLifecycle, isPending } = useEquipItem({
        chain,
        petId,
    });

    useTxErrorToast((equipLifecycle.error ?? unequipLifecycle.error) as Error | null);

    // A change from the wallet to its receipt, then shown at once until the indexer agrees.
    const [sent, setSent] = useState<Sent | null>(null);
    const [landed, setLanded] = useState<Partial<Record<number, ItemDefinition | null>>>({});
    const reads = useRef({ refetchGear, refetchInventory });
    reads.current = { refetchGear, refetchInventory };
    const sentPhase = sent ? (sent.kind === 'equip' ? equipLifecycle : unequipLifecycle).phase : null;

    useEffect(() => {
        if (!sent) return;
        if (sentPhase === 'success') {
            setLanded((current) => ({ ...current, [sent.slot]: sent.item }));
            setChoice((current) => {
                const next = { ...current };
                delete next[sent.slot];
                return next;
            });
            setSent(null);
            reads.current.refetchGear();
            reads.current.refetchInventory();
        } else if (sentPhase === 'error') {
            setSent(null);
        }
    }, [sent, sentPhase]);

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
    }, [landed, bySlot]);
    const waiting = Object.keys(landed).length > 0;
    useEffect(() => {
        if (!waiting) return undefined;
        const poll = setInterval(() => reads.current.refetchGear(), INDEX_POLL_MS);
        return () => clearInterval(poll);
    }, [waiting]);
    useEffect(() => {
        if (!waiting) return undefined;
        const giveUp = setTimeout(() => setLanded({}), LANDED_MAX_MS);
        return () => clearTimeout(giveUp);
    }, [landed, waiting]);

    // Another pet's slots: what the last one had chosen or waiting goes.
    useEffect(() => {
        setChoice({});
        setSent(null);
        setLanded({});
    }, [petId]);

    /** What a slot holds as far as the player is concerned: a confirmed change, or the indexed gear. */
    const wornAt = (slot: number): ItemDefinition | null =>
        slot in landed ? (landed[slot] ?? null) : (bySlot.get(slot)?.item ?? null);
    /** An item in another slot with `item`'s effect, which a battle would refuse beside it. */
    const clashFor = (slot: number, item: ItemDefinition) =>
        sameEffectWorn(
            item,
            SLOTS.filter((s) => s.index !== slot)
                .map((s) => wornAt(s.index))
                .filter((worn): worn is ItemDefinition => worn !== null),
        );
    const busy = isPending || sent !== null;

    /**
     * Held equipment bucketed by slot, filtered from the bag rather than fetched again:
     * the inventory read is already on screen and an item's slot is part of its
     * definition, so a second query would ask the server what the client already knows.
     */
    const choicesBySlot = useMemo(() => {
        const buckets = new Map<number, ItemDefinition[]>();
        for (const entry of entries) {
            if (entry.item.category !== 'equipment' || entry.item.slot == null) continue;
            if (entry.quantity === '0') continue;
            const bucket = buckets.get(entry.item.slot);
            if (bucket) bucket.push(entry.item);
            else buckets.set(entry.item.slot, [entry.item]);
        }
        return buckets;
    }, [entries]);

    const run = async (change: Sent, action: () => Promise<void>, label: string) => {
        if (!isConnected) {
            notifyError('Connect your wallet first', undefined, 'equip-validation');
            return;
        }
        // A receipt from an earlier change must not read as this one's.
        (change.kind === 'equip' ? equipLifecycle : unequipLifecycle).reset();
        setSent(change);
        try {
            await action();
        } catch (err) {
            setSent(null);
            notifyError(label, err as Error, 'equip');
        }
    };

    return (
        <SessionGate
            title="Equip"
            connectPrompt="Connect your wallet to gear a pet."
            signInPrompt="Sign in to see your gear. Both the bag and a pet’s slots are read from your session."
        >
        <ScrollView style={styles.root} contentContainerStyle={styles.content}>
            <Text style={styles.title}>Equip</Text>
            <Text style={styles.subtitle}>
                Equipping escrows the item into the contract until you take it off. You sign
                it yourself, which is what makes a geared pet verifiable.
            </Text>

            <PetPicker
                pets={pets.map((pet) => ({ id: pet.id, pet }))}
                selectedId={selected}
                onSelect={setSelected}
                disabled={busy}
                emptyHint="No pets in this wallet yet."
            />

            {!canEquip ? (
                <Text style={styles.note}>
                    This chain has no item contract, so nothing can be equipped here.
                    Inventory is EVM-only for now.
                </Text>
            ) : null}

            {!petId ? (
                <Text style={styles.note}>Pick a pet to see its slots.</Text>
            ) : slotsLoading ? (
                <View style={styles.loading}>
                    <ActivityIndicator size="large" color={neon.cyan} />
                </View>
            ) : (
                SLOTS.map(({ index, label }) => {
                    const worn = wornAt(index);
                    const options = choicesBySlot.get(index) ?? [];
                    const picked = choice[index];
                    const pickedItem = options.find((item) => item.itemType === picked);
                    const pickedClash = pickedItem ? clashFor(index, pickedItem) : null;

                    return (
                        <View key={index} style={styles.slot}>
                            <Text style={styles.slotLabel}>{label}</Text>

                            {worn ? (
                                <View style={styles.worn}>
                                    <ItemArt item={worn} size={36} />
                                    <View style={styles.wornBody}>
                                        <Text
                                            style={[
                                                styles.wornName,
                                                { color: getItemRarityColor(worn.rarity) },
                                            ]}
                                        >
                                            {worn.name}
                                        </Text>
                                        {describeItemEffect(worn.effect) ? (
                                            <Text style={styles.wornEffect}>
                                                {describeItemEffect(worn.effect)}
                                            </Text>
                                        ) : null}
                                    </View>
                                    <TouchableOpacity
                                        style={[styles.remove, busy && styles.disabled]}
                                        onPress={() => {
                                            run(
                                                { slot: index, item: null, kind: 'unequip' },
                                                () => unequip(index),
                                                'Could not unequip that item',
                                            );
                                        }}
                                        disabled={busy || !canEquip}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Unequip ${label}`}
                                        activeOpacity={0.85}
                                    >
                                        <Text style={styles.removeText}>Remove</Text>
                                    </TouchableOpacity>
                                </View>
                            ) : options.length === 0 ? (
                                <Text style={styles.slotEmpty}>
                                    Empty, and nothing in the bag fits this slot.
                                </Text>
                            ) : (
                                <>
                                    <ScrollView
                                        horizontal
                                        showsHorizontalScrollIndicator={false}
                                        style={styles.optionRow}
                                    >
                                        {options.map((item) => {
                                            const active = picked === item.itemType;
                                            const clash = clashFor(index, item);
                                            return (
                                                <TouchableOpacity
                                                    key={item.itemType}
                                                    style={[
                                                        styles.chip,
                                                        { borderColor: getItemRarityColor(item.rarity) },
                                                        active && styles.chipOn,
                                                        clash && styles.disabled,
                                                    ]}
                                                    onPress={() =>
                                                        setChoice((prev) => ({
                                                            ...prev,
                                                            [index]: item.itemType,
                                                        }))
                                                    }
                                                    disabled={busy || clash !== null}
                                                    accessibilityRole="button"
                                                    accessibilityLabel={`Choose ${item.name}`}
                                                    activeOpacity={0.85}
                                                >
                                                    <ItemArt item={item} size={28} />
                                                    <Text
                                                        style={[
                                                            styles.chipName,
                                                            active && styles.chipNameOn,
                                                        ]}
                                                    >
                                                        {item.name}
                                                    </Text>
                                                    {describeItemEffect(item.effect) ? (
                                                        <Text style={styles.chipEffect}>
                                                            {describeItemEffect(item.effect)}
                                                        </Text>
                                                    ) : null}
                                                    {clash ? (
                                                        <Text style={styles.chipBlocked}>
                                                            Same effect as {clash.name}
                                                        </Text>
                                                    ) : null}
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>

                                    <TouchableOpacity
                                        style={[
                                            styles.action,
                                            (!pickedItem || pickedClash || busy || !canEquip) && styles.disabled,
                                        ]}
                                        onPress={() => {
                                            if (!pickedItem) return;
                                            run(
                                                { slot: index, item: pickedItem, kind: 'equip' },
                                                () => equip(index, pickedItem.itemType),
                                                'Could not equip that item',
                                            );
                                        }}
                                        disabled={!pickedItem || pickedClash !== null || busy || !canEquip}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Equip ${label}`}
                                        activeOpacity={0.85}
                                    >
                                        <Text style={styles.actionText}>
                                            {!busy
                                                ? `Equip ${label}`
                                                : sentPhase === 'confirming'
                                                  ? 'Waiting for the chain…'
                                                  : 'Confirm in your wallet…'}
                                        </Text>
                                    </TouchableOpacity>
                                </>
                            )}
                        </View>
                    );
                })
            )}
        </ScrollView>
        </SessionGate>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: neon.bgDeep },
    content: { padding: 16, paddingBottom: 32 },
    title: {
        fontSize: 22,
        fontWeight: '800',
        color: neon.text,
        letterSpacing: 0.5,
        textShadowColor: neon.cyan,
        textShadowOffset: { width: 0, height: 0 },
        textShadowRadius: 10,
    },
    subtitle: {
        fontSize: 13,
        color: neon.textMuted,
        marginTop: 6,
        marginBottom: 18,
        lineHeight: 19,
    },
    note: { fontSize: 13, color: neon.textMuted, marginTop: 8, lineHeight: 19 },
    loading: { paddingVertical: 40, alignItems: 'center' },
    slot: {
        marginTop: 16,
        backgroundColor: neon.bgPanel,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: neon.border,
        padding: 12,
    },
    slotLabel: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 1,
        textTransform: 'uppercase',
        color: neon.textDim,
        marginBottom: 8,
    },
    slotEmpty: { fontSize: 13, color: neon.textMuted },
    worn: { flexDirection: 'row', alignItems: 'center' },
    wornBody: { flex: 1, minWidth: 0, marginLeft: 10 },
    wornName: { fontSize: 15, fontWeight: '800' },
    wornEffect: { fontSize: 12, color: neon.textMuted, marginTop: 2 },
    remove: {
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: neon.borderMagenta,
        backgroundColor: neon.bgCard,
    },
    removeText: { color: neon.magenta, fontSize: 14, fontWeight: '700' },
    optionRow: { marginBottom: 10 },
    chip: {
        borderWidth: 1,
        borderColor: neon.border,
        backgroundColor: neon.bgCard,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 9,
        marginRight: 8,
        minWidth: 96,
    },
    // Framed in its tier's colour (set inline), as the web's tiles are; chosen, a heavier frame.
    chipOn: { borderWidth: 2, backgroundColor: neon.bgInput },
    chipName: { fontSize: 14, fontWeight: '700', color: neon.text },
    chipNameOn: { color: neon.cyan },
    chipEffect: { fontSize: 11, color: neon.textMuted, marginTop: 2 },
    chipBlocked: { fontSize: 11, color: neon.magenta, marginTop: 2, maxWidth: 160 },
    action: {
        backgroundColor: neon.bgCard,
        borderRadius: 12,
        paddingVertical: 12,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: neon.cyan,
        ...neonGlow(neon.cyan, 8, 0.35),
    },
    actionText: { color: neon.cyan, fontSize: 15, fontWeight: '800' },
    disabled: { opacity: 0.5 },
});
