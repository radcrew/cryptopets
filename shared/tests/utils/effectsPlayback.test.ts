import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { type EffectEvent, type EffectsOutcome, EVENT_KINDS, NO_SLOT, teamReceiptFromWire, type WireTeamBattleReceipt } from '@cryptopets/protocol';

import { describeEffect, duelPlaybackFromEffects, effectLabel, eventSpot, eventStaging } from '../../src/utils/effectsPlayback';
import { buildTeamPlayback, CombatLogMismatchError, describeStrike, summarizeTeamBattle } from '../../src/utils/team/teamPlayback';

/**
 * Playback of ruleset layout 5 fights, driven by every case in contracts/test-vectors/effects.json:
 * its events as both engines wrote them, and each pet's HP at the end. Following HP event by event
 * has to land on that final HP, which is what proves the screens show the fight that was fought.
 */
interface EffectsCase {
    name: string;
    mode: 'duel' | 'team';
    expected: {
        attackerWins: boolean;
        rounds: number;
        winnerHpRemaining: number;
        startHp: number[][];
        finalHp: number[][];
        combatLogHash: string;
        log: number[][];
    };
}
const vectors = JSON.parse(readFileSync(join(__dirname, '../../../contracts/test-vectors/effects.json'), 'utf8')) as {
    eventColumns: string[];
    cases: EffectsCase[];
};
const teamWire = (
    JSON.parse(readFileSync(join(__dirname, '../../../contracts/test-vectors/protocol-team.json'), 'utf8')) as {
        teamReceipts: { receipt: WireTeamBattleReceipt }[];
    }
).teamReceipts[0]!.receipt;

/** A vector's event row back in the protocol's shape. */
function eventOf(row: number[]): EffectEvent {
    const v = Object.fromEntries(vectors.eventColumns.map((column, i) => [column, row[i]!])) as Record<string, number>;
    return {
        round: v.round!,
        kind: v.kind!,
        side: v.side === 0 ? 0 : 1,
        actor: v.actor!,
        victimSide: v.victimSide === 0 ? 0 : 1,
        target: v.target!,
        victim: v.victim!,
        flags: v.flags!,
        damage: BigInt(v.damage!),
        absorbed: BigInt(v.absorbed!),
        elementMult: v.elementMult!,
        combo: v.combo!,
        heal: BigInt(v.heal!),
        healed: v.healed! < 0 ? null : v.healed!,
        victimHpAfter: BigInt(v.victimHpAfter!),
    };
}

function outcomeOf(c: EffectsCase): EffectsOutcome {
    const e = c.expected;
    return {
        result: { attackerWins: e.attackerWins, rounds: e.rounds, winnerHpRemaining: e.winnerHpRemaining },
        startHp: [e.startHp[0]!.map(BigInt), e.startHp[1]!.map(BigInt)],
        finalHp: [e.finalHp[0]!.map(BigInt), e.finalHp[1]!.map(BigInt)],
        log: e.log.map(eventOf),
    };
}

/** A team receipt for a case: the vector's result and log hash, on protocol-team.json's six pets. */
function teamReceiptFor(c: EffectsCase) {
    const base = teamReceiptFromWire(teamWire);
    return {
        ...base,
        result: { ...base.result, attackerWon: c.expected.attackerWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining },
        combatLogHash: c.expected.combatLogHash as `0x${string}`,
    };
}

/** The log as the backend stores and serves it: bigints as strings. */
const served = (outcome: EffectsOutcome) =>
    JSON.parse(JSON.stringify({ startHp: outcome.startHp, log: outcome.log }, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)));

const duels = vectors.cases.filter((c) => c.mode === 'duel');
const teams = vectors.cases.filter((c) => c.mode === 'team');

describe('duelPlaybackFromEffects', () => {
    it.each(duels.map((c) => [c.name, c] as const))('ends %s on the HP both engines wrote', (_name, c) => {
        const playback = duelPlaybackFromEffects(outcomeOf(c));
        const last = playback.log[playback.log.length - 1]!;
        expect([last.hp1After, last.hp2After]).toEqual([BigInt(c.expected.finalHp[0]![0]!), BigInt(c.expected.finalHp[1]![0]!)]);
        expect(playback.result.firstWins).toBe(c.expected.attackerWins);
        expect(playback.log).toHaveLength(c.expected.log.length);
    });

    it('never lets HP rise above where a pet started', () => {
        for (const c of duels) {
            const playback = duelPlaybackFromEffects(outcomeOf(c));
            for (const entry of playback.log) {
                expect(entry.hp1After <= playback.startHp1 && entry.hp2After <= playback.startHp2).toBe(true);
            }
        }
    });
});

describe('buildTeamPlayback under layout 5', () => {
    it.each(teams.map((c) => [c.name, c] as const))('accepts %s and ends on the HP both engines wrote', (_name, c) => {
        const playback = buildTeamPlayback(teamReceiptFor(c), served(outcomeOf(c)));
        const last = playback.frames[playback.frames.length - 1]!;
        expect(last.hp).toEqual(c.expected.finalHp);
        expect(playback.frames.every((f) => f.strike.effect !== undefined)).toBe(true);
    });

    it('refuses an event log that does not hash to the receipt', () => {
        const c = teams[0]!;
        const log = served(outcomeOf(c));
        log.log[0].damage = String(Number(log.log[0].damage) + 1);
        expect(() => buildTeamPlayback(teamReceiptFor(c), log)).toThrow(CombatLogMismatchError);
    });

    it('credits damage to the pet an event came from, and words every event', () => {
        for (const c of teams) {
            const playback = buildTeamPlayback(teamReceiptFor(c), served(outcomeOf(c)));
            const summary = summarizeTeamBattle(playback, c.expected.attackerWins);
            expect(summary.damage.flat().every((d) => Number.isFinite(d))).toBe(true);
            for (const { strike } of playback.frames) expect(describeStrike(strike)).toMatch(/\.$/);
        }
    });
});

describe('how each event is shown', () => {
    const kinds = Object.entries(EVENT_KINDS);
    const effect = (kind: number, victim = 1) => ({ kind, flags: 0, absorbed: 0, victimSide: 1 as const, victim });

    it('stages only strikes as attacks', () => {
        const attacks = kinds.filter(([, kind]) => eventStaging(effect(kind)) === 'strike').map(([name]) => name);
        expect(attacks.sort()).toEqual(['extraStrike', 'strike']);
        // A splash, a volley and a guardian's share land on their pet, not as a second attack.
        const spills = kinds.filter(([, kind]) => eventStaging(effect(kind)) === 'spill').map(([name]) => name);
        expect(spills.sort()).toEqual(['area', 'guardian', 'volley']);
        // A strike from an earlier layout carries no effect, and is a strike.
        expect(eventStaging(undefined)).toBe('strike');
    });

    it('has a sentence and a word for every event but a plain strike', () => {
        const name = (side: 0 | 1, slot: number) => `${side}:${slot}`;
        for (const [label, kind] of kinds) {
            const sentence = describeEffect(effect(kind), { side: 0, actor: 0, target: 1, damage: 12, heal: 7 }, name);
            if (kind === EVENT_KINDS.strike) {
                expect(sentence, label).toBeNull();
                continue;
            }
            expect(sentence, label).toMatch(/\.$/);
            expect(effectLabel(effect(kind)), label).not.toBeNull();
        }
    });

    it('puts a fizzle, which reaches nobody, on its caster', () => {
        expect(eventSpot({ side: 0, actor: 2, victim: NO_SLOT, effect: effect(EVENT_KINDS.fizzle, NO_SLOT) })).toEqual({ side: 0, slot: 2 });
        // A medic's heal lands on the side it was cast from.
        expect(eventSpot({ side: 0, actor: 1, victim: 2, effect: { ...effect(EVENT_KINDS.medic, 2), victimSide: 0 } })).toEqual({ side: 0, slot: 2 });
        // A strike from an earlier layout lands on the enemy.
        expect(eventSpot({ side: 1, actor: 0, victim: 2 })).toEqual({ side: 0, slot: 2 });
    });
});
