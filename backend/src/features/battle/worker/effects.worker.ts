import {
    computeProgression,
    computeTeamProgression,
    type EffectsOutcome,
    hashEffectsCombatLog,
    type Hex,
    itemEffectsOf,
    type PetProgression,
    type PetSnapshot,
    type ProgressionDelta,
    replayEffectsBattle,
    type Ruleset,
    type Side,
} from '@cryptopets/protocol';
import { BattleState } from '@generated/prisma/enums';

import type { prisma } from '@config/prisma';
import {
    applyTransition,
    type ClaimedMessage,
    completeOutbox,
    decodeStoredSnapshot,
    decodeStoredTeamSnapshot,
    OUTBOX_TOPICS,
} from '@features/battle/ledger';
import { BATTLE_KIND } from '@features/battle/ledger/kind';
import {
    callVerifyEffectsBattle,
    type VerifyEffectsBattleWire,
    type VerifyEffectsPetWire,
    type VerifyTeamPetWire,
    verifyPetInputs,
    verifyStatRules,
} from '@grpc-client/verifyBattle';
import { notifyBattleRoomIfPresent } from '@ws/battleRoomSocket';

import { serializeBigints } from './sign.shared';

/**
 * The compute and verify stages for a ruleset layout 5 battle, duel or team
 * (docs/battle-protocol.md §F, "Item effects: ruleset layout 5"). The duel and team workers
 * hand a battle here once they have loaded the ruleset it named and found item effects in it,
 * so the outbox topics, the state machine and the retries stay theirs.
 *
 * Signing needs nothing of its own: a layout 5 snapshot is a layout 4 one (duel 4, team 5), so
 * the duel and team sign stages already sign it as receipt 3 or 4, and the progression is stored
 * in the shape each of them reads. What differs is the fight, which runs on the item effects
 * engine for both kinds, and its log, combat log version 3.
 */

type LedgerRow = NonNullable<Awaited<ReturnType<typeof prisma.battleLedger.findUnique>>>;

/** A duel's fighters stand where the specification places them; the Go server places them too. */
const DUEL_PLACEMENT = { col: 2, row: 1, tactic: 'focus' } as const;

export async function processEffectsCompute(battle: LedgerRow, ruleset: Ruleset, message: ClaimedMessage, nowSeconds: number): Promise<void> {
    const options = { maxLevel: ruleset.maxLevel, ...(ruleset.attributes && { attributes: ruleset.attributes }) };
    let outcome: EffectsOutcome;
    let progression: ProgressionDelta | PetProgression[];
    if (battle.kind === BATTLE_KIND.team) {
        const snapshot = decodeStoredTeamSnapshot(battle.snapshot);
        outcome = replayEffectsBattle(snapshot, battle.seed as Hex, ruleset);
        progression = computeTeamProgression(snapshot, outcome.result.attackerWins, options);
    } else {
        const snapshot = decodeStoredSnapshot(battle.snapshot);
        outcome = replayEffectsBattle(snapshot, battle.seed as Hex, ruleset);
        progression = computeProgression(snapshot, outcome.result.attackerWins, options);
    }

    await applyTransition({
        battleId: battle.battleId,
        from: BattleState.seeded,
        to: BattleState.computed,
        patch: {
            attackerWon: outcome.result.attackerWins,
            rounds: outcome.result.rounds,
            winnerHpRemaining: outcome.result.winnerHpRemaining,
            // The start HP travels with the events, as for a team battle: the log hash covers
            // both, so a stored log without them could not be re-hashed or played back.
            combatLog: serializeBigints({ startHp: outcome.startHp, log: outcome.log }),
            combatLogHash: hashEffectsCombatLog(outcome),
            progression: serializeBigints(progression),
        },
        outbox: [{ battleId: battle.battleId, topic: OUTBOX_TOPICS.verify }],
    });
    notifyBattleRoomIfPresent(battle.roomId, { type: 'battle-updated', battleId: battle.battleId, state: BattleState.computed });
    await completeOutbox(message.id, new Date(nowSeconds * 1000));
}

export async function processEffectsVerify(battle: LedgerRow, ruleset: Ruleset, message: ClaimedMessage, nowSeconds: number): Promise<void> {
    const { teamConfig, effectConfig } = ruleset;
    const statRules = verifyStatRules(ruleset);
    if (!teamConfig || !effectConfig || !statRules) {
        throw new Error(`ruleset ${battle.rulesetHash} is missing its layout 5 values; cannot verify battle ${battle.battleId}`);
    }
    // Each pet's effects come from the ruleset by item type, never from the snapshot, exactly
    // as the replay reads them: the Go server is sent what the TypeScript engine fought with.
    const fighter = (pet: PetSnapshot, placement: Omit<VerifyTeamPetWire, 'pet'>): VerifyEffectsPetWire => ({
        placed: { pet: verifyPetInputs(pet), ...placement },
        effects: itemEffectsOf(pet.equipment, ruleset),
    });
    const team = battle.kind === BATTLE_KIND.team;
    let attackers: VerifyEffectsPetWire[];
    let roster: VerifyEffectsPetWire[];
    if (team) {
        const snapshot = decodeStoredTeamSnapshot(battle.snapshot);
        attackers = snapshot.attackers.map((m) => fighter(m.pet, { col: m.col, row: m.row, tactic: m.tactic }));
        roster = snapshot.roster.map((m) => fighter(m.pet, { col: m.col, row: m.row, tactic: m.tactic }));
    } else {
        const snapshot = decodeStoredSnapshot(battle.snapshot);
        attackers = [fighter(snapshot.attacker, DUEL_PLACEMENT)];
        roster = [fighter(snapshot.defender, DUEL_PLACEMENT)];
    }

    const go = await callVerifyEffectsBattle({
        duel: !team,
        attackers,
        roster,
        seed: battle.seed as string,
        skillConfig: ruleset.skillConfig,
        teamConfig: { ...teamConfig },
        effectConfig: { ...effectConfig },
        maxLevel: ruleset.maxLevel,
        statRules,
    });
    if (!go.ok) {
        // Not a disagreement: the dispatcher's backoff retries it, as for the other layouts.
        throw new Error(`indexer-go layout 5 verification unavailable (${go.reason}): ${go.detail}`);
    }

    const mismatches = compareEffects(battle, go.response, team);
    const verificationDetail = serializeBigints({ goResponse: go.response, mismatches, checkedAt: nowSeconds });
    const passed = mismatches.length === 0;
    await applyTransition({
        battleId: battle.battleId,
        from: BattleState.computed,
        to: passed ? BattleState.verified : BattleState.verification_failed,
        patch: passed ? { verificationDetail } : { failureReason: `engine mismatch: ${mismatches.join('; ')}`, verificationDetail },
        ...(passed && { outbox: [{ battleId: battle.battleId, topic: OUTBOX_TOPICS.sign }] }),
    });
    notifyBattleRoomIfPresent(battle.roomId, {
        type: 'battle-updated',
        battleId: battle.battleId,
        state: passed ? BattleState.verified : BattleState.verification_failed,
    });
    await completeOutbox(message.id, new Date(nowSeconds * 1000));
}

/** Every progression field the two engines must agree on; layout 5 pets always carry Bond. */
const PROGRESSION_FIELDS = ['petId', 'won', 'decayShift', 'xpAwarded', 'lastOpponentId', 'streak', 'level', 'xp', 'leveledUp', 'bond'] as const;

/** Every disagreement between the stored TypeScript result and Go's, as readable lines. */
export function compareEffects(
    battle: Pick<LedgerRow, 'attackerWon' | 'rounds' | 'winnerHpRemaining' | 'combatLogHash' | 'progression'>,
    go: VerifyEffectsBattleWire,
    team: boolean,
): string[] {
    const mismatches: string[] = [];
    if (battle.attackerWon !== go.attackerWins) mismatches.push(`winner: ts=${battle.attackerWon} go=${go.attackerWins}`);
    if (battle.rounds !== go.rounds) mismatches.push(`rounds: ts=${battle.rounds} go=${go.rounds}`);
    if (battle.winnerHpRemaining !== go.winnerHpRemaining) {
        mismatches.push(`winnerHpRemaining: ts=${battle.winnerHpRemaining} go=${go.winnerHpRemaining}`);
    }

    // Go's events, rebuilt in the protocol's shape and hashed by the one canonical encoder: the
    // question is whether the engines computed the same fight, never whether two encoders agree.
    const goOutcome: EffectsOutcome = {
        result: { attackerWins: go.attackerWins, rounds: go.rounds, winnerHpRemaining: go.winnerHpRemaining },
        startHp: [go.attackerStartHp.map((hp) => BigInt(hp)), go.defenderStartHp.map((hp) => BigInt(hp))],
        finalHp: [[], []],
        log: go.log.map((e) => ({
            round: e.round,
            kind: e.kind,
            side: e.side as Side,
            actor: e.actor,
            victimSide: e.victimSide as Side,
            target: e.target,
            victim: e.victim,
            flags: e.flags,
            damage: BigInt(e.damage),
            absorbed: BigInt(e.absorbed),
            elementMult: e.elementMult,
            combo: e.combo,
            heal: BigInt(e.heal),
            healed: e.healed < 0 ? null : e.healed,
            victimHpAfter: BigInt(e.victimHpAfter),
        })),
    };
    const goLogHash = hashEffectsCombatLog(goOutcome);
    if (goLogHash.toLowerCase() !== battle.combatLogHash?.toLowerCase()) {
        mismatches.push(`combatLogHash: ts=${battle.combatLogHash} go=${goLogHash}`);
    }

    // A duel stores its progression as { attacker, defender }, a team battle as a list of six;
    // Go returns both as a list in that order.
    const stored = battle.progression as unknown;
    const delta = stored as Partial<ProgressionDelta> | null;
    const ts = (team ? ((stored as unknown[] | null) ?? []) : [delta?.attacker, delta?.defender]) as (Record<string, unknown> | undefined)[];
    if (ts.length !== go.progression.length) mismatches.push(`progression: ts has ${ts.length} fighters, go ${go.progression.length}`);
    go.progression.forEach((goPet, i) => {
        const label = team ? `fighter ${i}` : i === 0 ? 'attacker' : 'defender';
        const tsPet = ts[i];
        if (!tsPet) {
            mismatches.push(`${label} progression: missing on the TS side`);
            return;
        }
        const goRecord = goPet as unknown as Record<string, unknown>;
        for (const field of PROGRESSION_FIELDS) {
            // Stringified so a bigint id on one side and a decimal string on the other compare equal.
            if (String(tsPet[field]) !== String(goRecord[field])) {
                mismatches.push(`${label}.${field}: ts=${String(tsPet[field])} go=${String(goRecord[field])}`);
            }
        }
    });
    return mismatches;
}
