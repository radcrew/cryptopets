import { prisma } from '@config/prisma';
import { servedDeploymentId } from '@features/battle/ledger/domain';

/**
 * Queries over the inventory tables (roadmap §4).
 *
 * Three tables with two owners, and the queries keep that split visible: `item_definition`
 * is backend content, while `item_roster` and `pet_equipment` are projections indexer-go
 * writes. Nothing here writes to either projection, because a second writer would defeat
 * the version guard that makes them idempotent.
 */

export interface ItemDefinitionRow {
    itemType: string;
    key: string;
    category: string;
    slot: number | null;
    rarity: number;
    effect: unknown;
    name: string;
    description: string;
    /** Limited per pet per day; see `item_definition.shop_tonic`. */
    shopTonic: boolean;
}

export interface ItemBalanceRow {
    itemType: string;
    quantity: bigint;
}

export interface EquipmentSlotRow {
    slot: number;
    itemType: string;
}

/** The whole catalog, ordered by token id so a page reads in the banded order it was authored in. */
export function findAllDefinitions(): Promise<ItemDefinitionRow[]> {
    return prisma.itemDefinition.findMany({ orderBy: { itemType: 'asc' } });
}

export function findDefinitionByType(itemType: string): Promise<ItemDefinitionRow | null> {
    return prisma.itemDefinition.findUnique({ where: { itemType } });
}

/**
 * One wallet's balances.
 *
 * Zero-quantity rows are filtered out here rather than deleted upstream. The projection
 * has to keep them (a deletion is invisible to the watermark read that produced it), so
 * "spent to nothing" is a value in the table and an absence in the API.
 */
export function findBalances(chain: string, owner: string): Promise<ItemBalanceRow[]> {
    return prisma.itemRoster.findMany({
        where: { chain, owner, quantity: { gt: 0 } },
        select: { itemType: true, quantity: true },
        orderBy: { itemType: 'asc' },
    });
}

export function findBalance(chain: string, owner: string, itemType: string): Promise<ItemBalanceRow | null> {
    return prisma.itemRoster.findUnique({
        where: { chain_owner_itemType: { chain, owner, itemType } },
        select: { itemType: true, quantity: true },
    });
}

export interface EntitlementRow {
    id: string;
    itemType: string;
    quantity: number;
    source: string;
    sourceRef: string;
    createdAt: Date;
}

/**
 * A wallet's unclaimed entitlements, newest first.
 *
 * Unclaimed only. A claimed one is just an item in the bag by then, and listing both would
 * make the same drop appear twice on a screen whose whole job is "here is what is waiting".
 */
export async function findUnclaimedEntitlements(chain: string, owner: string): Promise<EntitlementRow[]> {
    const rows = await prisma.itemEntitlement.findMany({
        where: { chain, owner, claimedAt: null },
        select: { id: true, itemType: true, quantity: true, source: true, sourceRef: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
    });
    // A battle drop belongs to the deployment its battle was fought in, and `sourceRef` is that
    // battle's id. The table has no deployment column, so drops from another deployment on the
    // same chain (the previous contracts, whose items live in another ItemCore) are left out by
    // checking the ledger. Admin grants are not tied to a battle and stay listed.
    const dropRefs = rows.filter((row) => row.source === BATTLE_DROP_SOURCE).map((row) => row.sourceRef);
    if (dropRefs.length === 0) {
        return rows;
    }
    const served = await prisma.battleLedger.findMany({
        where: { battleId: { in: dropRefs }, deploymentId: servedDeploymentId() },
        select: { battleId: true },
    });
    const servedIds = new Set(served.map((row) => row.battleId));
    return rows.filter((row) => row.source !== BATTLE_DROP_SOURCE || servedIds.has(row.sourceRef));
}

/** `item_entitlement.source` for a drop earned in a battle, whose `sourceRef` is the battle id. */
const BATTLE_DROP_SOURCE = 'battle_drop';

/**
 * Whether an entitlement belongs to the served deployment: a battle drop only when its battle
 * was fought there, anything else always. The claim asks this as the listing does, so a drop
 * from the previous contracts can neither be seen nor minted on the current ItemCore.
 */
export async function isServedEntitlement(row: { source: string; sourceRef: string }): Promise<boolean> {
    if (row.source !== BATTLE_DROP_SOURCE) {
        return true;
    }
    const battle = await prisma.battleLedger.findFirst({
        where: { battleId: row.sourceRef, deploymentId: servedDeploymentId() },
        select: { battleId: true },
    });
    return battle !== null;
}

/** One pet's filled slots. Item type "0" means empty, so those are dropped. */
export function findEquipment(chain: string, petId: string): Promise<EquipmentSlotRow[]> {
    return prisma.petEquipment.findMany({
        where: { chain, petId, itemType: { not: '0' } },
        select: { slot: true, itemType: true },
        orderBy: { slot: 'asc' },
    });
}

/**
 * Filled slots for many pets at once.
 *
 * A gallery draws every pet the player owns, and asking per pet turns one screen into one
 * query per card. Batched the way `findBattleProgress` is, and for the same reason.
 *
 * Ordered by pet then slot so a caller can group without re-sorting, and pets with nothing
 * equipped simply do not appear — the caller is building a map and an absent key already
 * means "no gear".
 */
export function findEquipmentForPets(
    chain: string,
    petIds: string[],
): Promise<(EquipmentSlotRow & { petId: string })[]> {
    if (petIds.length === 0) return Promise.resolve([]);
    return prisma.petEquipment.findMany({
        where: { chain, petId: { in: petIds }, itemType: { not: '0' } },
        select: { petId: true, slot: true, itemType: true },
        orderBy: [{ petId: 'asc' }, { slot: 'asc' }],
    });
}
