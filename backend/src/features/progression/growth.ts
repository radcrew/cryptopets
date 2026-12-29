import { prisma } from '@config/prisma';
import { servedDeploymentId } from '@features/battle/ledger';
import { servedChainIdForFamily } from '@repositories/battleProgress.overlay';
import type { Chain } from '@typings/chain';

import { type GrowthView, growthOf } from './genes';

/**
 * Trained genes, unspent points, Bond and current tier for pets that have a progress row.
 *
 * Read beside `findBattleProgress` rather than folded into it, because the overlay's row
 * shape is what every merged pet read shares, and these fields need the pet's DNA and
 * current owner from the roster, which the overlay deliberately does not read.
 *
 * EVM only, for the reason `allocateGenePoints` gives. A pet missing from the roster (not
 * indexed yet) is left out rather than shown with a guessed tier.
 */
export async function findGrowth(chain: Chain, petIds: string[]): Promise<Map<string, GrowthView>> {
    const growth = new Map<string, GrowthView>();
    if (chain !== 'evm' || petIds.length === 0) {
        return growth;
    }
    const chainId = servedChainIdForFamily(chain);
    if (!chainId) {
        return growth;
    }

    const [rows, pets] = await Promise.all([
        prisma.petBattleProgress.findMany({
            where: { chainId, deploymentId: servedDeploymentId(), petId: { in: petIds } },
            select: {
                petId: true,
                level: true,
                bond: true,
                bondOwner: true,
                trainedHp: true,
                trainedAtk: true,
                trainedDef: true,
                trainedInt: true,
                trainedMdef: true,
                trainedSpd: true,
            },
        }),
        prisma.petRoster.findMany({
            where: { chain, petId: { in: petIds } },
            select: { petId: true, dna: true, owner: true, level: true },
        }),
    ]);

    const petById = new Map(pets.map((pet) => [pet.petId, pet]));
    for (const row of rows) {
        const pet = petById.get(row.petId);
        if (pet) {
            growth.set(row.petId, growthOf(row, pet));
        }
    }
    return growth;
}
