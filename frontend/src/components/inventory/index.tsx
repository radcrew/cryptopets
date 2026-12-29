import React, { useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
    explainItem,
    ITEM_CATEGORIES,
    getItemRarityColor,
    getItemRarityName,
    useChainCapabilities,
    useInventory,
    usePendingItems,
    usePetEquipmentForPets,
    useSpendItem,
    usePetList,
    type InventoryEntry,
    type ItemDefinition,
    type PendingItem,
} from '@shared/core';

import DashboardPanel from '@components/common/dashboard-panel';
import SessionGate from '@components/common/session-gate';
import ItemArt, { hasItemArt } from '@components/item/item-art';
import Celebration from '@components/game/celebration';
import EquipPanel from '@components/pet/interactions/panels/equip';
import EquipDialog from './equip-dialog';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import Icon, { MuscleIcon } from '@components/ui/icon';
import RoundKey from '@components/ui/round-key';
import InfoTooltip from '@components/ui/info-tooltip';
import NeonButton from '@components/ui/neon-button';
import Pager from '@components/ui/pager';
import TabSwitch from '@components/ui/tab-switch';
import ItemDetailModal from './item-detail-modal';
import { HOME_PATH, MARKET_PATH } from '@constants/routes';
import { usePageFit } from '@hooks/usePageFit';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { friendlyError } from '@components/ui/toast/friendly-error';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { useParty } from '@contexts/party';

/**
 * The bag (roadmap §4).
 *
 * Grouped by category rather than shown as one flat grid, because the categories are not
 * a taxonomy imposed on the items — they are what a player can *do* with one. A consumable
 * has a button, a piece of equipment goes on a pet somewhere else, and a collectible does
 * nothing at all. Sorting those together would make the screen's only question ("what can
 * I use?") the hardest one to answer.
 *
 * Rarity colour comes from `getItemRarityColor`, the pet cards' colours on the catalog's five-step
 * scale, so the five item tiers mean one thing across the app rather than two.
 */

/** The selected pet's name, for the action button's accessible label. Falls back to the id
 *  rather than going silent, since the label's whole job is saying which pet. */
function petName(pets: { id: unknown; name: string }[], petId: string): string {
    return pets.find((pet) => String(pet.id) === petId)?.name ?? `pet ${petId}`;
}

const INVENTORY_TABS = [
    { id: 'bag', label: 'Bag' },
    { id: 'equipment', label: 'Equipment' },
] as const;

/**
 * Display order: what you can act on first, what merely accumulates last.
 *
 * Derived from the shared vocabulary rather than restated, so a category added to
 * `ITEM_CATEGORIES` cannot pass backend validation, be stored, be returned by the API, and
 * then silently fail to render here because this list never heard about it.
 */
const CATEGORY_RANK: Record<string, number> = {
    consumable: 0,
    equipment: 1,
    collectible: 2,
    material: 3,
};
const CATEGORY_ORDER = [...ITEM_CATEGORIES].sort(
    (a, b) => (CATEGORY_RANK[a] ?? Number.MAX_SAFE_INTEGER) - (CATEGORY_RANK[b] ?? Number.MAX_SAFE_INTEGER),
);

/** Pouch names. Gear rather than "Equipment", which is the tab that fits it on a pet. */
const CATEGORY_LABELS: Record<string, string> = {
    consumable: 'Consumables',
    equipment: 'Gear',
    collectible: 'Collectibles',
    material: 'Materials',
};

/**
 * One inventory slot: art, with the four things worth knowing in its corners.
 *
 *   top-left      rarity           bottom-left   how many
 *   top-right     what it does     bottom-right  what you can do with it
 *
 * The whole slot opens the detail modal, but it is deliberately NOT a button. Two of those
 * corners are themselves controls, and a button inside a button is invalid and loses keyboard
 * behaviour. Instead a transparent button is stretched across the slot and the corner
 * controls are layered above it — siblings, not descendants, so each is reachable on its own
 * and the large easy target survives for everything else.
 */
const ItemTile: React.FC<{
    item: ItemDefinition;
    quantity: string;
    action?: React.ReactNode;
    onOpen: () => void;
}> = ({ item, quantity, action, onOpen }) => (
    <div
        className={styles.tile}
        style={{ '--rarity': getItemRarityColor(item.rarity) } as React.CSSProperties}
    >
        <div className={styles.slot}>
            <ItemArt item={item} />

            {/* Beneath the corner controls, above everything else: a click anywhere on the
                art opens the detail modal, and the two real buttons sit on top of it. */}
            <button
                type="button"
                className={styles.open}
                onClick={onOpen}
                aria-label={`${item.name}, ${quantity} held — open details`}
            />

            <span className={styles.badge}>{getItemRarityName(item.rarity)}</span>
            <span className={styles.count}>×{quantity}</span>

            <span className={styles.help}>
                <InfoTooltip subject={item.name}>
                    <p>{explainItem(item)}</p>
                </InfoTooltip>
            </span>

            {action ? <span className={styles.slotAction}>{action}</span> : null}
        </div>

        <span className={styles.tileTitle}>{item.name}</span>
    </div>
);

const Inventory: React.FC = () => {
    const navigate = useIsleNavigate();
    const back = () => navigate(HOME_PATH);
    // `activeKind` is the PetChain value (null when disconnected); `kind` is the adapter's
    // own discriminator and is not what these queries take.
    const { activeKind: chain } = useChainCapabilities();

    const { entries, isLoading, error, refetch } = useInventory({ chain });
    const { pending, claim, claimingId, claimError, refetch: refetchPending } = usePendingItems(chain);
    /** The drop just claimed, opened like a chest. */
    const [loot, setLoot] = useState<PendingItem | null>(null);
    const { pets } = usePetList();
    /** The item being equipped from the bag, in its own dialog. */
    const [equipping, setEquipping] = useState<ItemDefinition | null>(null);
    const { spend, isPending: isSpending, error: spendError } = useSpendItem();

    /**
     * Which pet a consumable applies to.
     *
     * A single selection for the whole screen rather than one per card. Using an item is
     * "give this to that pet", and asking again on every card would make a one-click action
     * a two-step one every time.
     */
    const [petId, setPetId] = useState<string | null>(null);
    const selectedPet = petId ?? (pets[0] ? String(pets[0].id) : null);

    /**
     * Which half of the bag is showing, and — when it is the equipment half — which pet.
     *
     * Equipment lives here rather than on its own route. Escrow takes an equipped item out of
     * the wallet, so it leaves the bag, and with `/equip` reachable only from an item in the
     * bag a player who equipped everything had no way back to the screen that takes it off.
     * Hanging it off Inventory, which always has a key on the dock, removes that trap.
     *
     * One state rather than a tab plus a separate pet id: the pet only means anything while
     * the equipment half is showing, and as its own value it was never cleared — so a later
     * plain click on "Equipment" reopened on whichever pet the bag last sent here.
     */
    // A pet sheet's Gear key hands its pet over, so the bag opens on that pet's equipment.
    const handedOver = (useLocation().state as { petId?: string } | null)?.petId ?? null;
    const [tab, setTab] = useState<{ name: 'bag' } | { name: 'equipment'; petId: string | null }>(() =>
        handedOver ? { name: 'equipment', petId: handedOver } : { name: 'bag' },
    );
    const { openSummon } = useParty();

    /**
     * What the player's pets are wearing.
     *
     * The bag reads wallet balances, and equipping escrows the token into ItemCore — so an
     * equipped item is not in the wallet and simply vanished from this screen. A player with
     * one sword equipped it and could not find it anywhere. These rows put it back, marked
     * with the pet holding it.
     */
    const petIds = useMemo(() => pets.map((pet) => String(pet.id)), [pets]);
    const { byPet: equippedByPet } = usePetEquipmentForPets({ chain, petIds });

    const equippedEntries = useMemo(
        () =>
            pets.flatMap((pet) =>
                (equippedByPet.get(String(pet.id)) ?? []).map((entry) => ({
                    key: `${String(pet.id)}-${entry.slot}`,
                    petId: String(pet.id),
                    petName: pet.name,
                    item: entry.item,
                })),
            ),
        [pets, equippedByPet],
    );

    /** The item whose detail modal is open. Holds the entry, not just the id, so the modal
     *  keeps rendering its own quantity while a refetch is in flight. */
    const [selected, setSelected] = useState<InventoryEntry | null>(null);

    const grouped = useMemo(() => {
        const byCategory = new Map<string, typeof entries>();
        for (const entry of entries) {
            const bucket = byCategory.get(entry.item.category);
            if (bucket) {
                bucket.push(entry);
            } else {
                byCategory.set(entry.item.category, [entry]);
            }
        }
        return CATEGORY_ORDER.map((category) => ({
            category,
            label: CATEGORY_LABELS[category] ?? category,
            items: byCategory.get(category) ?? [],
        })).filter((group) => group.items.length > 0);
    }, [entries]);

    /**
     * One pouch open at a time, each a tab: what pets are wearing first, then a pouch per
     * category. Laid out together they ran past the bottom of the window; one at a time, a page
     * of slots fits it (usePageFit), and the pager turns the rest.
     */
    type BagCell =
        | { kind: 'worn'; key: string; entry: (typeof equippedEntries)[number] }
        | { kind: 'item'; key: string; entry: InventoryEntry };
    const pouches = useMemo(
        () => [
            ...(equippedEntries.length > 0
                ? [{ id: 'worn', label: 'Worn', cells: equippedEntries.map((entry): BagCell => ({ kind: 'worn', key: entry.key, entry })) }]
                : []),
            ...grouped.map((group) => ({
                id: group.category,
                label: group.label,
                cells: group.items.map((entry): BagCell => ({ kind: 'item', key: entry.item.itemType, entry })),
            })),
        ],
        [equippedEntries, grouped],
    );
    const [pouchId, setPouchId] = useState<string | null>(null);
    const pouch = pouches.find((candidate) => candidate.id === pouchId) ?? pouches[0];
    const slotsRef = useRef<HTMLDivElement>(null);
    const paged = usePageFit(slotsRef, pouch?.cells ?? []);

    // A bag that would not load says so in place; using or claiming an item that failed raises an
    // alert, over whatever is open.
    const failure = error as Error | null;
    useErrorAlert(spendError, 'use-item');
    useErrorAlert(claimError, 'claim-items');

    /**
     * The compact action in a slot's bottom-right corner.
     *
     * Icon-only because the corner is ~26px, so the accessible name carries what the glyph
     * cannot — including *why* it is disabled, which is the one thing a greyed button with no
     * words can never explain. Same operation as the modal's button, just without the room
     * for a label.
     */
    const slotActionFor = (entry: InventoryEntry): React.ReactNode => {
        if (entry.item.category === 'consumable' && chain) {
            // Opens the item's card rather than spending at once: a use is burned and cannot be
            // undone, and the card's key names the pet it goes to.
            return (
                <button
                    type="button"
                    className={styles.slotButton}
                    aria-label={`Use ${entry.item.name} on a pet`}
                    title="Use on a pet"
                    onClick={() => setSelected(entry)}
                >
                    <Icon as={MuscleIcon} size="0.95em" noGap />
                </button>
            );
        }
        if (entry.item.category === 'equipment') {
            return (
                <button
                    type="button"
                    className={styles.slotButton}
                    aria-label={`Equip ${entry.item.name} on a pet`}
                    title="Equip on a pet"
                    onClick={() => setEquipping(entry.item)}
                >
                    <Icon as={MuscleIcon} size="0.95em" noGap />
                </button>
            );
        }
        return null;
    };

    /**
     * What the modal offers for one item. Built here rather than in the modal because only
     * this component knows the chain and the selected pet — the modal's job is presenting an
     * item, not deciding what may be done to one.
     */
    const actionFor = (entry: InventoryEntry): React.ReactNode => {
        if (entry.item.category === 'consumable' && chain) {
            if (pets.length === 0) {
                return (
                    <NeonButton tone="amber" size="sm" onClick={() => openSummon()}>
                        Summon a pet to use it on
                    </NeonButton>
                );
            }
            return (
                <NeonButton
                    tone="amber"
                    size="sm"
                    disabled={isSpending || !selectedPet}
                    onClick={() => {
                        // Closes only once the burn has settled: closing on click would hide
                        // the failure, and leaving it open on success would show a stale count.
                        void spend({ chain, petId: selectedPet!, itemType: entry.item.itemType })
                            .then(() => setSelected(null))
                            .catch(() => undefined);
                    }}
                >
                    <Icon as={MuscleIcon} size="1.05em" noGap />
                    {isSpending
                        ? ' Using…'
                        : selectedPet
                            ? ` Use on ${petName(pets, selectedPet)}`
                            : ' Pick a pet first'}
                </NeonButton>
            );
        }
        if (entry.item.category === 'equipment') {
            // Equipping is a wallet signature against one pet, chosen in its own dialog by
            // picture and name, and confirmed there before the wallet is asked.
            return (
                <NeonButton
                    tone="amber"
                    size="sm"
                    onClick={() => {
                        setSelected(null);
                        setEquipping(entry.item);
                    }}
                >
                    <Icon as={MuscleIcon} size="1.05em" noGap />
                    {' Equip on a pet'}
                </NeonButton>
            );
        }
        return null;
    };

    return (
        <SessionGate
            title="Bag"
            connectPrompt="Connect your wallet to see what you are carrying."
            signInPrompt="Sign in to load your items."
            back={back}
        >
            <DashboardPanel
                title="Bag"
                description="Your items, the gear your pets wear, and drops waiting to be claimed."
                back={back}
                className={styles.page}
                actions={
                    <span className={styles.headerKeys}>
                    {/* More gear is sold at the Sky Market's game stall. */}
                    <NeonButton tone="ghost" size="sm" onClick={() => navigate(MARKET_PATH)}>
                        Buy more
                    </NeonButton>
                    {/* The round key every screen uses, its arrow turning while a refresh runs.
                        It reads the drops again too, which share the screen with the bag. */}
                    <RoundKey
                        icon="refresh"
                        onClick={() => {
                            refetch();
                            refetchPending();
                        }}
                        disabled={isLoading}
                        aria-busy={isLoading}
                        aria-label={isLoading ? 'Refreshing items' : 'Refresh items'}
                        title="Refresh"
                    />
                    </span>
                }
            >
                {/* One scrolling region for the whole body. `.panel-body` clips, so without
                    this the bag is cut off at the panel's edge with no way to reach the rest. */}
                <TabSwitch
                    options={INVENTORY_TABS}
                    value={tab.name}
                    // Widening back to the union the state actually holds: selecting the
                    // equipment tab from here clears the pet, while the per-item shortcuts
                    // below open it with one already chosen.
                    onChange={(next) => setTab(next === 'equipment' ? { name: 'equipment', petId: null } : { name: 'bag' })}
                    label="Bag"
                    tone="amber"
                />

                <div className={styles.scroll}>
                    {tab.name === 'equipment' ? (
                        // The same panel `/equip` used to host. Fitting gear is a wallet
                        // signature against one pet, which is a different shape from the rest
                        // of this screen, so it stays its own component rather than being
                        // dissolved into the grid.
                        <EquipPanel initialPetId={tab.petId} />
                    ) : (
                    <>
                    {failure ? (
                        <p className={styles.error} role="alert">
                            {friendlyError(failure, 'Your bag could not be opened. Try again in a moment.').message}
                        </p>
                    ) : null}

                    {pending.length > 0 ? (
                        <section className={styles.pending} aria-labelledby="pending-heading">
                            <h2 id="pending-heading" className={styles.sectionTitle}>
                                Waiting to be claimed
                                {/* Where a player actually meets a drop, so it is where the
                                    honest version of how one is decided belongs. Both halves
                                    matter: nobody can re-roll a drop, and the odds are not
                                    checkable against a single battle. Saying only the first
                                    would be the marketing version. */}
                                <span className={styles.headingHelp}>
                                    <InfoTooltip subject="Battle drops">
                                        <p>
                                            A battle drop is decided by the same public randomness that
                                            decided the fight, fixed before the battle resolved. Nobody,
                                            including us, can re-roll one.
                                        </p>
                                        <p>
                                            The drop odds live in our open-source code rather than being
                                            published with each battle, so you can read them, but you
                                            cannot check them against one receipt on your own.
                                        </p>
                                    </InfoTooltip>
                                </span>
                            </h2>
                            {/* Its own strip above the bag, because these are not items yet:
                                claiming is what mints them, and until then there is nothing on
                                chain to spend. */}
                            <ul className={styles.pendingList}>
                                {pending.map((entry) => (
                                    <li key={entry.entitlementId} className={styles.pendingRow}>
                                        <span
                                            className={styles.pendingArt}
                                            style={{ '--rarity': getItemRarityColor(entry.item.rarity) } as React.CSSProperties}
                                            aria-hidden
                                        >
                                            <ItemArt item={entry.item} />
                                        </span>
                                        <span className={styles.pendingName}>
                                            {entry.item.name} ×{entry.quantity}
                                        </span>
                                        <span className={styles.pendingSource}>
                                            {entry.source === 'battle_drop' ? 'Battle drop' : 'Granted'}
                                        </span>
                                        <NeonButton
                                            tone="emerald"
                                            size="sm"
                                            // A failed claim is already reported through claimError,
                                            // so the rejection only has to be caught, not shown again.
                                            onClick={() =>
                                                claim(entry.entitlementId).then(
                                                    () => setLoot(entry),
                                                    () => undefined,
                                                )
                                            }
                                            disabled={claimingId != null}
                                        >
                                            {claimingId === entry.entitlementId ? 'Claiming…' : 'Claim'}
                                        </NeonButton>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ) : null}

                    {/* The bag itself: stitched leather, one pouch open at a time. */}
                    <div className={styles.backpack}>
                    {isLoading ? (
                        <p className={styles.muted}>Loading your items…</p>
                    ) : failure && pouches.length === 0 ? null : pouches.length === 0 ? (
                        <p className={styles.muted}>
                            Nothing yet. Items drop from battles, so fight something.
                        </p>
                    ) : (
                        <>
                            {/* Only with the consumables open: they are the items used on a pet. In
                                the pets tray above the dock, the same place on every screen. */}
                            {pets.length > 0 && pouch.id === 'consumable' ? (
                                <PetTray label="Use items on">
                                    <TrayList title="Use items on">
                                        <PetPicker
                                            layout="strip"
                                            label="Use items on"
                                            pets={pets.map((pet) => ({ id: String(pet.id), pet }))}
                                            value={selectedPet ?? ''}
                                            onChange={setPetId}
                                        />
                                    </TrayList>
                                </PetTray>
                            ) : null}

                            {pouches.length > 1 ? (
                                <TabSwitch
                                    options={pouches}
                                    value={pouch.id}
                                    onChange={setPouchId}
                                    label="Pouches"
                                    tone="amber"
                                    className={styles.pouchTabs}
                                />
                            ) : null}

                            <section aria-label={pouch.label} className={styles.pouch}>
                                {/* Named for screen readers; on screen its tab already says it. */}
                                <h2 className={styles.srOnly}>{pouch.label}</h2>
                                <div ref={slotsRef} className={styles.grid}>
                                    {paged.visible.map((cell) => {
                                        if (cell.kind === 'item') {
                                            const entry = cell.entry;
                                            return (
                                                <ItemTile
                                                    key={cell.key}
                                                    item={entry.item}
                                                    quantity={entry.quantity}
                                                    action={slotActionFor(entry)}
                                                    onOpen={() => setSelected(entry)}
                                                />
                                            );
                                        }
                                        const entry = cell.entry;
                                        return (
                                            <div key={cell.key} className={styles.tile}>
                                                <div
                                                    className={styles.slot}
                                                    style={{ '--rarity': getItemRarityColor(entry.item.rarity) } as React.CSSProperties}
                                                >
                                                    <ItemArt item={entry.item} />
                                                    {/* One control, not a tile with corners: these are
                                                        not in the bag to be spent, and the only thing
                                                        to do with one is take it off. */}
                                                    <button
                                                        type="button"
                                                        className={styles.open}
                                                        aria-label={`${entry.item.name}, equipped on ${entry.petName} — manage equipment`}
                                                        onClick={() =>
                                                            setTab({ name: 'equipment', petId: entry.petId })
                                                        }
                                                    />
                                                    <span className={styles.badge}>
                                                        {getItemRarityName(entry.item.rarity)}
                                                    </span>
                                                    <span className={styles.wornBy}>{entry.petName}</span>
                                                </div>
                                                <span className={styles.tileTitle}>{entry.item.name}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                            <Pager page={paged.page} pages={paged.pages} onChange={paged.setPage} label={pouch.label} />
                        </>
                    )}
                    </div>
                    </>
                    )}
                </div>
            </DashboardPanel>

            {selected ? (
                <ItemDetailModal
                    isOpen
                    onClose={() => setSelected(null)}
                    item={selected.item}
                    quantity={selected.quantity}
                    action={actionFor(selected)}
                />
            ) : null}

            {equipping ? <EquipDialog item={equipping} pets={pets} chain={chain} onClose={() => setEquipping(null)} /> : null}

            {loot && (
                <Celebration
                    intro="chest"
                    title="Loot!"
                    sub={`${loot.item.name} ×${loot.quantity} · ${getItemRarityName(loot.item.rarity)}`}
                    art={hasItemArt(loot.item.itemType) ? <ItemArt item={loot.item} size="feature" /> : undefined}
                    tone={getItemRarityColor(loot.item.rarity)}
                    sound="chest"
                    onClose={() => setLoot(null)}
                />
            )}
        </SessionGate>
    );
};

export default Inventory;
