import { computeProgression, hashCombatLog, type Hex, isEffectsRuleset, replayDuelBattle } from '@cryptopets/protocol';
import { BattleState } from '@generated/prisma/enums';
import type { Prisma } from '@generated/prisma/client';

import { prisma } from '@config/prisma';
import {
    applyTransition,
    type ClaimedMessage,
    completeOutbox,
    decodeStoredSnapshot,
    loadPublishedRuleset,
    OUTBOX_TOPICS,
} from '@features/battle/ledger';
import { BATTLE_KIND } from '@features/battle/ledger/kind';
import { notifyBattleRoomIfPresent } from '@ws/battleRoomSocket';

import { processEffectsCompute } from './effects.worker';
import { processTeamCompute } from './team.worker';

/**
 * Handles `compute` messages: `seeded` -> `computed` (§F).
 *
 * Runs the canonical TypeScript engine on the frozen snapshot and the verified seed, records
 * the result, the progression delta, and the combat log alongside its hash, and hands off to
 * `verify` — the independent Go recomputation that has to agree before anything here can be
 * signed (Step 25; this worker never signs anything itself).
 *
 * The ruleset is loaded from the published bundle this battle actually named, not from
 * whatever the process's current defaults happen to be. A balance change between acceptance
 * and this worker running must not retroactively change the fight; `loadRulesetBundle` checks
 * the bundle's hash against `rulesetHash` before trusting a single field in it.
 */
export async function processComputeMessage(message: ClaimedMessage, nowSeconds: number): Promise<void> {
    const battle = await prisma.battleLedger.findUnique({ where: { battleId: message.battleId } });
    if (!battle) {
        await completeOutbox(message.id, new Date(nowSeconds * 1000));
        return;
    }
    if (battle.kind === BATTLE_KIND.team) {
        await processTeamCompute(battle, message, nowSeconds);
        return;
    }
    if (battle.state !== BattleState.seeded) {
        // Idempotent no-op: already computed by another worker, or this message is a stale
        // retry of a transition that already landed.
        await completeOutbox(message.id, new Date(nowSeconds * 1000));
        return;
    }
    if (!battle.seed) {
        throw new Error(`battle ${battle.battleId} is seeded but has no seed recorded`);
    }

    const ruleset = await loadPublishedRuleset(battle.rulesetHash, `compute battle ${battle.battleId}`);
    if (isEffectsRuleset(ruleset)) {
        // Layout 5: the item effects engine, for duels and team battles alike.
        await processEffectsCompute(battle, ruleset, message, nowSeconds);
        return;
    }

    const snapshot = decodeStoredSnapshot(battle.snapshot);

    // The one function that turns a duel snapshot into engine inputs, shared with the
    // verifier, so the two cannot build them differently. Equipment comes from the frozen
    // snapshot, not the catalog, so unequipping since acceptance changes nothing (roadmap §4);
    // under layout 4 so do the trained points and Bond.
    const outcome = replayDuelBattle(snapshot, battle.seed as Hex, ruleset);

    // The ruleset's Attributes 2.0 values say how much Bond the battle adds; ignored before
    // layout 4, whose pets carry none.
    const progression = computeProgression(snapshot, outcome.result.firstWins, {
        maxLevel: ruleset.maxLevel,
        ...(ruleset.attributes && { attributes: ruleset.attributes }),
    });
    const combatLogHash = hashCombatLog(outcome);

    const patch: Prisma.BattleLedgerUncheckedUpdateInput = {
        attackerWon: outcome.result.firstWins,
        rounds: outcome.result.rounds,
        winnerHpRemaining: outcome.result.winnerHpRemaining,
        combatLog: serializeBigints(outcome.log),
        combatLogHash,
        progression: serializeBigints(progression),
    };

    await applyTransition({
        battleId: battle.battleId,
        from: BattleState.seeded,
        to: BattleState.computed,
        patch,
        outbox: [{ battleId: battle.battleId, topic: OUTBOX_TOPICS.verify }],
    });
    notifyBattleRoomIfPresent(battle.roomId, { type: 'battle-updated', battleId: battle.battleId, state: BattleState.computed });
    await completeOutbox(message.id, new Date(nowSeconds * 1000));
}

function serializeBigints<T>(value: T): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
