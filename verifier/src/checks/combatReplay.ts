import {
    type AnyBattleReceipt,
    type BattleReceipt,
    hashCombatLog,
    hashEffectsCombatLog,
    hashTeamCombatLog,
    isEffectsRuleset,
    isTeamBattleReceipt,
    replayDuelBattle,
    replayEffectsBattle,
    replayTeamBattle,
    type Ruleset,
    type TeamBattleReceipt,
} from '@cryptopets/protocol';

import type { CheckResult } from './types';

/**
 * Re-runs the fight and compares it to what the receipt claims (§F, §H item 1).
 *
 * This is the check the whole design exists for. Every input the engine consumes is in the
 * receipt — both pets frozen at acceptance, the seed, and the ruleset it names — so a
 * stranger can run the same simulation and get the same answer, or not. Nothing here asks
 * the operator for anything.
 *
 * Both the summary result and the blow-by-blow log are compared. The summary alone would
 * miss a receipt whose winner and round count are honest but whose published log tells a
 * different story about how it got there, so the recomputed log's hash is checked against
 * `combatLogHash` as well. That also means the log served separately by the operator
 * (`GET /api/battle/:battleId/combat-log`, §G) is pinned transitively: anything hashing to
 * `combatLogHash` is, by collision resistance, the log this replay produced.
 *
 * The `ruleset` must be the bundle the receipt names — the caller resolves it by hash, so
 * a mismatched bundle is not something this function can be handed.
 */
export function checkCombatReplay(receipt: AnyBattleReceipt, ruleset: Ruleset): CheckResult {
    if (isEffectsRuleset(ruleset)) return checkEffectsReplay(receipt, ruleset);
    return isTeamBattleReceipt(receipt) ? checkTeamReplay(receipt, ruleset) : checkDuelReplay(receipt, ruleset);
}

/**
 * A ruleset layout 5 battle, duel or team, replayed on the item effects engine with the same
 * function the backend computes it with, and its combat log (version 3) hashed the same way.
 * The items' effects come from the ruleset the receipt names, never from the snapshot, so a
 * receipt cannot fight with an effect its rules do not declare and still replay.
 */
function checkEffectsReplay(receipt: AnyBattleReceipt, ruleset: Ruleset): CheckResult {
    const check = 'combat-replay';
    let outcome: ReturnType<typeof replayEffectsBattle>;
    try {
        outcome = replayEffectsBattle(receipt.snapshot, receipt.seed, ruleset);
    } catch (error) {
        return { check, ok: false, detail: `replay could not run: ${(error as Error).message}` };
    }
    const mismatches: string[] = [];
    if (outcome.result.attackerWins !== receipt.result.attackerWon) {
        mismatches.push(`attackerWon: replay=${outcome.result.attackerWins} receipt=${receipt.result.attackerWon}`);
    }
    if (outcome.result.rounds !== receipt.result.rounds) {
        mismatches.push(`rounds: replay=${outcome.result.rounds} receipt=${receipt.result.rounds}`);
    }
    if (outcome.result.winnerHpRemaining !== receipt.result.winnerHpRemaining) {
        mismatches.push(`winnerHpRemaining: replay=${outcome.result.winnerHpRemaining} receipt=${receipt.result.winnerHpRemaining}`);
    }
    const replayedLogHash = hashEffectsCombatLog(outcome);
    if (replayedLogHash.toLowerCase() !== receipt.combatLogHash.toLowerCase()) {
        mismatches.push(`combatLogHash: replay=${replayedLogHash} receipt=${receipt.combatLogHash}`);
    }
    return mismatches.length === 0 ? { check, ok: true } : { check, ok: false, detail: mismatches.join('; ') };
}

/**
 * A team battle's replay, from the same function the backend computes it with. Everything the
 * duel replay compares.
 */
function checkTeamReplay(receipt: TeamBattleReceipt, ruleset: Ruleset): CheckResult {
    const check = 'combat-replay';
    let outcome: ReturnType<typeof replayTeamBattle>;
    try {
        outcome = replayTeamBattle(receipt.snapshot, receipt.seed, ruleset);
    } catch (error) {
        return { check, ok: false, detail: `replay could not run: ${(error as Error).message}` };
    }
    const mismatches: string[] = [];
    if (outcome.result.attackerWins !== receipt.result.attackerWon) {
        mismatches.push(`attackerWon: replay=${outcome.result.attackerWins} receipt=${receipt.result.attackerWon}`);
    }
    if (outcome.result.rounds !== receipt.result.rounds) {
        mismatches.push(`rounds: replay=${outcome.result.rounds} receipt=${receipt.result.rounds}`);
    }
    if (outcome.result.winnerHpRemaining !== receipt.result.winnerHpRemaining) {
        mismatches.push(`winnerHpRemaining: replay=${outcome.result.winnerHpRemaining} receipt=${receipt.result.winnerHpRemaining}`);
    }
    const replayedLogHash = hashTeamCombatLog(outcome);
    if (replayedLogHash.toLowerCase() !== receipt.combatLogHash.toLowerCase()) {
        mismatches.push(`combatLogHash: replay=${replayedLogHash} receipt=${receipt.combatLogHash}`);
    }
    return mismatches.length === 0 ? { check, ok: true } : { check, ok: false, detail: mismatches.join('; ') };
}

function checkDuelReplay(receipt: BattleReceipt, ruleset: Ruleset): CheckResult {
    const check = 'combat-replay';

    let outcome: ReturnType<typeof replayDuelBattle>;
    try {
        // The same function the backend computes the duel with, so the two cannot build the
        // engine inputs differently. It fights with the bonuses the snapshot froze, not the
        // catalog's: this reproduces the fight that happened. Whether those bonuses were the
        // right ones is `checkEquipment`, reported separately so a mispriced item reads as a
        // mispriced item rather than as an unexplained replay mismatch. Under layout 4 it also
        // fights with the trained points and Bond the snapshot froze.
        outcome = replayDuelBattle(receipt.snapshot, receipt.seed, ruleset);
    } catch (error) {
        return { check, ok: false, detail: `replay could not run: ${(error as Error).message}` };
    }

    const mismatches: string[] = [];
    if (outcome.result.firstWins !== receipt.result.attackerWon) {
        mismatches.push(`attackerWon: replay=${outcome.result.firstWins} receipt=${receipt.result.attackerWon}`);
    }
    if (outcome.result.rounds !== receipt.result.rounds) {
        mismatches.push(`rounds: replay=${outcome.result.rounds} receipt=${receipt.result.rounds}`);
    }
    if (outcome.result.winnerHpRemaining !== receipt.result.winnerHpRemaining) {
        mismatches.push(
            `winnerHpRemaining: replay=${outcome.result.winnerHpRemaining} receipt=${receipt.result.winnerHpRemaining}`,
        );
    }
    const replayedLogHash = hashCombatLog(outcome);
    if (replayedLogHash.toLowerCase() !== receipt.combatLogHash.toLowerCase()) {
        mismatches.push(`combatLogHash: replay=${replayedLogHash} receipt=${receipt.combatLogHash}`);
    }

    return mismatches.length === 0 ? { check, ok: true } : { check, ok: false, detail: mismatches.join('; ') };
}
