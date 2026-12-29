import { birthGenes, type GeneSet, normalizeAccount } from '@cryptopets/protocol';

import { prisma } from '@config/prisma';
import { servedDeploymentId } from '@features/battle/ledger';
import { progressSeed } from '@features/training-credit/coverage';
import { servedChainIdForFamily } from '@repositories/battleProgress.overlay';

import { type AllocationRefusal, type GrowthView, growthOf, planAllocation, trainedColumns, trainedOf } from './genes';
import { refreshIfTierRose } from './metadataRefresh';

/**
 * Spending gene points (rule 4 of the 3.0 design).
 *
 * The owner spends the points a pet's levels have earned on any of its six stats. Nothing
 * here touches the chain: progression lives off chain, and once battles carry trained genes
 * every receipt states them, which is what makes them checkable.
 *
 * Every failure is a named result, as in the inventory writes, so the controller maps one
 * list of outcomes to status codes.
 */

export type AllocateFailure =
    | AllocationRefusal
    | 'unsupported-chain'
    | 'unknown-pet'
    | 'not-pet-owner'
    | 'try-again';

/** How many times a spend is retried when another request changed the row first. */
const CAS_ATTEMPTS = 3;

export async function allocateGenePoints(
    chain: string,
    caller: string,
    petId: string,
    points: GeneSet,
): Promise<GrowthView | AllocateFailure> {
    // Solana pets carry the older DNA layout, which has no Speed gene and no tier cuts to
    // measure against, so the six-stat rule does not describe them.
    if (chain !== 'evm') {
        return 'unsupported-chain';
    }
    const chainId = servedChainIdForFamily(chain);
    if (!chainId) {
        return 'unsupported-chain';
    }

    const pet = await prisma.petRoster.findUnique({
        where: { chain_petId: { chain, petId } },
        select: { owner: true, level: true, xp: true, winCount: true, lossCount: true, dna: true },
    });
    if (!pet) {
        return 'unknown-pet';
    }
    if (normalizeAccount(pet.owner) !== normalizeAccount(caller)) {
        return 'not-pet-owner';
    }

    const deploymentId = servedDeploymentId();
    const birth = birthGenes(BigInt(pet.dna));

    // Compare-and-swap on the six trained values: the update only lands if the row still
    // holds what the plan was computed from. Two concurrent spends would otherwise both
    // read the same unspent budget and both spend it. Level is not part of the guard,
    // because it only ever rises, and a rise can only make a plan that fit still fit.
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
        const row = await getOrSeedProgress(chainId, deploymentId, petId, pet);
        const trained = trainedOf(row);
        const plan = planAllocation({ level: Math.max(row.level, pet.level), birth, trained, points });
        if (typeof plan === 'string') {
            return plan;
        }
        const { count } = await prisma.petBattleProgress.updateMany({
            where: { chainId, deploymentId, petId, ...trainedColumns(trained) },
            data: trainedColumns(plan),
        });
        if (count === 1) {
            const grown = growthOf({ ...row, ...trainedColumns(plan) }, pet);
            // A higher tier is a new frame on the pet's NFT picture: tell marketplaces.
            refreshIfTierRose(petId, growthOf(row, pet).tier, grown.tier);
            return grown;
        }
    }
    return 'try-again';
}

/**
 * The pet's progress row, created on first use from its on-chain state the same way a
 * first battle and a first item seed it (`progressSeed`), so all three agree whichever comes
 * first. A concurrent create loses to a unique-constraint error and simply re-reads.
 */
async function getOrSeedProgress(
    chainId: string,
    deploymentId: string,
    petId: string,
    seed: { level: number; xp: number; winCount: number; lossCount: number },
) {
    const key = { chainId_deploymentId_petId: { chainId, deploymentId, petId } };
    const existing = await prisma.petBattleProgress.findUnique({ where: key });
    if (existing) {
        return existing;
    }
    try {
        return await prisma.petBattleProgress.create({
            data: { chainId, deploymentId, petId, ...progressSeed(chainId, seed), winCount: seed.winCount, lossCount: seed.lossCount },
        });
    } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') {
            throw error;
        }
        const created = await prisma.petBattleProgress.findUnique({ where: key });
        if (!created) {
            throw new Error(`pet_battle_progress for ${chainId}/${petId} vanished after a create race`);
        }
        return created;
    }
}
