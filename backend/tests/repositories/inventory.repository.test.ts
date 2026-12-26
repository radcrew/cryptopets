import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@config/prisma', () => ({
    prisma: { itemEntitlement: { findMany: vi.fn() }, battleLedger: { findMany: vi.fn(), findFirst: vi.fn() } },
}));

import { prisma } from '@config/prisma';
import { servedDeploymentId } from '@features/battle/ledger/domain';
import { findUnclaimedEntitlements, isServedEntitlement } from '@repositories/inventory.repository';

const at = new Date('2026-12-25T00:00:00Z');
const drop = (sourceRef: string) => ({ id: `ent_${sourceRef}`, itemType: '1', quantity: 1, source: 'battle_drop', sourceRef, createdAt: at });
const grant = { id: 'ent_grant', itemType: '100', quantity: 2, source: 'admin_grant', sourceRef: 'req_1', createdAt: at };

beforeEach(() => {
    vi.clearAllMocks();
});

/**
 * A battle drop belongs to the deployment its battle was fought in. The previous Base Sepolia
 * contracts kept their items in another ItemCore, so their unclaimed drops are not this
 * deployment's to mint, and `item_entitlement` has no deployment column to say so.
 */
describe('findUnclaimedEntitlements', () => {
    it('leaves out a drop from a battle another deployment fought', async () => {
        vi.mocked(prisma.itemEntitlement.findMany).mockResolvedValue([drop('btl_new'), drop('btl_old')] as never);
        // The ledger lookup is scoped to the served deployment, so only the new battle comes back.
        vi.mocked(prisma.battleLedger.findMany).mockResolvedValue([{ battleId: 'btl_new' }] as never);

        const rows = await findUnclaimedEntitlements('evm', '0xowner');

        expect(rows.map((row) => row.sourceRef)).toEqual(['btl_new']);
        expect(prisma.battleLedger.findMany).toHaveBeenCalledWith({
            where: { battleId: { in: ['btl_new', 'btl_old'] }, deploymentId: servedDeploymentId() },
            select: { battleId: true },
        });
    });

    it('keeps an admin grant, which no battle produced', async () => {
        vi.mocked(prisma.itemEntitlement.findMany).mockResolvedValue([grant, drop('btl_old')] as never);
        vi.mocked(prisma.battleLedger.findMany).mockResolvedValue([]);

        expect(await findUnclaimedEntitlements('evm', '0xowner')).toEqual([grant]);
    });

    it('asks the ledger nothing when there are no drops', async () => {
        vi.mocked(prisma.itemEntitlement.findMany).mockResolvedValue([grant] as never);

        expect(await findUnclaimedEntitlements('evm', '0xowner')).toEqual([grant]);
        expect(prisma.battleLedger.findMany).not.toHaveBeenCalled();
    });
});

// The claim's check, which must agree with the listing above: a drop is the served deployment's
// only when its battle was fought there, and a grant is not tied to a battle.
describe('isServedEntitlement', () => {
    it('accepts a drop whose battle the served deployment fought, and only that one', async () => {
        vi.mocked(prisma.battleLedger.findFirst).mockResolvedValueOnce({ battleId: 'btl_new' } as never);
        expect(await isServedEntitlement(drop('btl_new'))).toBe(true);
        expect(prisma.battleLedger.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({ where: { battleId: 'btl_new', deploymentId: servedDeploymentId() } }),
        );

        vi.mocked(prisma.battleLedger.findFirst).mockResolvedValueOnce(null);
        expect(await isServedEntitlement(drop('btl_old'))).toBe(false);
    });

    it('accepts a grant without asking the ledger', async () => {
        expect(await isServedEntitlement(grant)).toBe(true);
        expect(prisma.battleLedger.findFirst).not.toHaveBeenCalled();
    });
});
