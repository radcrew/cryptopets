import {
    type AnyBattleReceipt,
    type GeneSet,
    hashAnyBattleReceipt,
    isTeamBattleReceipt,
    normalizeAccount,
    type PetProgression,
    petLayoutOf,
    type PetSnapshot,
    STAT_GENES,
    teamFighterIds,
} from '@cryptopets/protocol';

import type { CheckResult } from './types';

/**
 * Checks each pet's growth between its consecutive receipts in the run (docs/battle-protocol.md
 * §F, "Attributes 2.0"): what a battle froze has to follow from what the pet's previous battle
 * left it with.
 *
 * - Bond carries over: the snapshot's Bond equals the previous receipt's new Bond when the owner
 *   is the same, and is 0 when the owner changed, because a sale resets it.
 * - Trained points never go down: spending is add-only.
 * - Level never goes down: battles and training only raise it.
 *
 * Progression inside one receipt is `checkProgression`'s job; this is about the gaps between
 * receipts, which no single receipt can vouch for. The two are linked by each pet's own receipt
 * chain (`attackerPreviousReceiptHash`, `defenderPreviousReceiptHash`, or a team receipt's
 * `fighterPreviousReceiptHashes`), so a pet's previous receipt is the one that chain names, and a
 * receipt whose predecessor is not in the run is simply not compared.
 *
 * Only pairs where both receipts are layout 4 are judged. Before layout 4 snapshots carry no
 * trained points or Bond, and every receipt signed then keeps verifying exactly as it always did.
 */
export function checkPetContinuity(receipts: readonly AnyBattleReceipt[]): CheckResult {
    const check = 'pet-continuity';
    const byHash = new Map<string, AnyBattleReceipt>();
    for (const receipt of receipts) {
        byHash.set(hashAnyBattleReceipt(receipt).toLowerCase(), receipt);
    }

    const problems: string[] = [];
    for (const receipt of receipts) {
        if (!isAttributes(receipt)) continue;
        for (const { pet, previousHash } of fightersOf(receipt)) {
            const previous = previousHash ? byHash.get(previousHash.toLowerCase()) : undefined;
            if (!previous || !isAttributes(previous)) continue;
            const before = petIn(previous, pet.petId);
            if (!before) {
                problems.push(`${receipt.battleId}: pet ${pet.petId}'s previous receipt ${previous.battleId} does not include it`);
                continue;
            }
            problems.push(...compare(receipt.battleId, previous.battleId, pet, before.pet, before.progression));
        }
    }

    return problems.length === 0 ? { check, ok: true } : { check, ok: false, detail: problems.join('; ') };
}

function isAttributes(receipt: AnyBattleReceipt): boolean {
    return petLayoutOf(receipt.snapshot.schemaVersion ?? 1) >= 4;
}

/** Each fighter's frozen pet with the hash its own receipt chain links back to. */
function fightersOf(receipt: AnyBattleReceipt): { pet: PetSnapshot; previousHash: string | null }[] {
    if (isTeamBattleReceipt(receipt)) {
        const pets = [...receipt.snapshot.attackers, ...receipt.snapshot.roster].map((member) => member.pet);
        const ids = teamFighterIds(receipt);
        return pets.map((pet, i) => {
            // Aligned by position with `teamFighterIds`, which is the order the links are written in.
            if (ids[i] !== pet.petId) {
                throw new Error(`team receipt ${receipt.battleId} lists its fighters out of order`);
            }
            return { pet, previousHash: receipt.fighterPreviousReceiptHashes[i] ?? null };
        });
    }
    return [
        { pet: receipt.snapshot.attacker, previousHash: receipt.attackerPreviousReceiptHash },
        { pet: receipt.snapshot.defender, previousHash: receipt.defenderPreviousReceiptHash },
    ];
}

/** One pet's frozen state and its progression in a receipt, by pet id. */
function petIn(receipt: AnyBattleReceipt, petId: bigint): { pet: PetSnapshot; progression: PetProgression } | null {
    if (isTeamBattleReceipt(receipt)) {
        const pet = [...receipt.snapshot.attackers, ...receipt.snapshot.roster].map((member) => member.pet).find((p) => p.petId === petId);
        const progression = receipt.progression.find((p) => p.petId === petId);
        return pet && progression ? { pet, progression } : null;
    }
    if (receipt.snapshot.attacker.petId === petId) {
        return { pet: receipt.snapshot.attacker, progression: receipt.progression.attacker };
    }
    if (receipt.snapshot.defender.petId === petId) {
        return { pet: receipt.snapshot.defender, progression: receipt.progression.defender };
    }
    return null;
}

function compare(
    battleId: string,
    previousBattleId: string,
    now: PetSnapshot,
    before: PetSnapshot,
    after: PetProgression,
): string[] {
    const problems: string[] = [];
    const label = `${battleId}: pet ${now.petId} (after ${previousBattleId})`;

    const sameOwner = normalizeAccount(now.owner) === normalizeAccount(before.owner);
    const expectedBond = sameOwner ? after.bond : 0;
    if (now.bond !== expectedBond) {
        problems.push(
            `${label}: Bond ${now.bond}, expected ${expectedBond} (${sameOwner ? 'carried over from the previous battle' : 'reset by a change of owner'})`,
        );
    }

    for (const gene of STAT_GENES) {
        const was = (before.trained as GeneSet | undefined)?.[gene] ?? 0;
        const is = (now.trained as GeneSet | undefined)?.[gene] ?? 0;
        if (is < was) {
            problems.push(`${label}: trained ${gene} fell from ${was} to ${is}`);
        }
    }

    if (now.level < after.level) {
        problems.push(`${label}: level fell from ${after.level} to ${now.level}`);
    }
    return problems;
}
