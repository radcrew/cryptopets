import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
    type AttrBonus,
    DEFAULT_ATTRIBUTES_CONFIG,
    DEFAULT_EFFECT_CONFIG,
    type EffectFighter,
    type EffectsOutcome,
    EFFECTS_TEAM_CONFIG,
    EVENT_FLAGS,
    type GeneSet,
    resolveAttributes,
    simulateEffects,
    type SkillConfig,
    type Tactic,
} from '../../src';

/**
 * Layout 5 with no effect items is layout 4 (docs/battle-protocol.md §F, "Item effects: ruleset
 * layout 5"). Every duel, team battle and reduction case in contracts/test-vectors/attributes.json
 * is replayed through the layout 5 engine with no effects, and must come out exactly as layout 4
 * wrote it: the same result, the same starting and final HP, and the same strikes.
 */
interface PetJson {
    dna: string;
    rarity: number;
    level: number;
    skill: number;
    trained: GeneSet;
    bond: number;
    bonus: AttrBonus;
}
interface PlacedJson extends PetJson {
    col: number;
    row: number;
    tactic: Tactic;
}
interface DuelCase {
    name: string;
    seed: string;
    attacker: PetJson;
    defender: PetJson;
    expected: { firstWins: boolean; rounds: number; winnerHpRemaining: number; startHp1?: number; startHp2?: number; log: number[][] };
}
interface TeamCase {
    name: string;
    seed: string;
    attackers: PlacedJson[];
    defenders: PlacedJson[];
    expected: { attackerWins: boolean; rounds: number; winnerHpRemaining: number; startHp: number[][]; finalHp: number[][]; log: number[][] };
}

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '../../../contracts/test-vectors/attributes.json'), 'utf8')) as {
    skillConfig: SkillConfig;
    duels: DuelCase[];
    teams: TeamCase[];
    reductions: DuelCase[];
};

/** A layout 5 fighter with no items: layout 4's stats, Range, Temperament and SPD. */
function fighter(p: PetJson, place: { col: number; row: number; tactic: Tactic }, duel: boolean): EffectFighter {
    const pet = { dna: BigInt(p.dna), level: p.level, trained: p.trained, bond: p.bond };
    const r = resolveAttributes(pet, DEFAULT_ATTRIBUTES_CONFIG);
    return {
        dna: pet.dna, rarity: p.rarity, level: p.level, skill: p.skill, bonus: p.bonus,
        col: place.col, row: place.row, tactic: place.tactic,
        range: r.range,
        // A duel's two fighters stand as Focus with no temperament, as layout 4 duels do.
        temperament: duel ? 'none' : r.temperament,
        speed: Number(r.spd), attrs: r.attrs, effects: [],
    };
}

const DUEL_PLACE = { col: 2, row: 1, tactic: 'focus' as Tactic };

function duel(c: DuelCase): EffectsOutcome {
    return simulateEffects(
        [fighter(c.attacker, DUEL_PLACE, true)],
        [fighter(c.defender, DUEL_PLACE, true)],
        BigInt(c.seed),
        vectors.skillConfig,
        EFFECTS_TEAM_CONFIG,
        DEFAULT_EFFECT_CONFIG,
    );
}

const flag = (flags: number, bit: number) => ((flags & bit) !== 0 ? 1 : 0);

/** The duel log's rows, rebuilt from the events: each strike, and both pets' HP after it. */
function duelRows(o: EffectsOutcome): number[][] {
    const hp = [o.startHp[0][0] ?? 0n, o.startHp[1][0] ?? 0n];
    const start = [...hp];
    return o.log.map((e) => {
        expect(e.kind).toBe(0);
        hp[e.victimSide] = e.victimHpAfter;
        if (e.heal > 0n) {
            const topped = (hp[e.side] ?? 0n) + e.heal;
            hp[e.side] = topped > (start[e.side] ?? 0n) ? (start[e.side] ?? 0n) : topped;
        }
        return [
            e.round, e.side + 1, flag(e.flags, EVENT_FLAGS.magic), flag(e.flags, EVENT_FLAGS.crit), Number(e.damage), Number(e.heal),
            e.elementMult, flag(e.flags, EVENT_FLAGS.fury), flag(e.flags, EVENT_FLAGS.secondChance), Number(hp[0]), Number(hp[1]),
        ];
    });
}

function teamRows(o: EffectsOutcome): number[][] {
    return o.log.map((e) => {
        expect(e.kind).toBe(0);
        return [
            e.round, e.side, e.actor, e.target, e.victim, flag(e.flags, EVENT_FLAGS.magic), flag(e.flags, EVENT_FLAGS.crit),
            Number(e.damage), e.elementMult, e.combo, flag(e.flags, EVENT_FLAGS.longShot), flag(e.flags, EVENT_FLAGS.fury),
            flag(e.flags, EVENT_FLAGS.temperament), flag(e.flags, EVENT_FLAGS.exposed), flag(e.flags, EVENT_FLAGS.guarded),
            flag(e.flags, EVENT_FLAGS.secondChance), flag(e.flags, EVENT_FLAGS.knockedOut), Number(e.heal), e.healed ?? -1,
            Number(e.victimHpAfter),
        ];
    });
}

describe('layout 5 with no effect items is layout 4', () => {
    for (const c of [...vectors.duels, ...vectors.reductions]) {
        it(`duel: ${c.name}`, () => {
            const o = duel(c);
            expect(o.result.attackerWins).toBe(c.expected.firstWins);
            expect(o.result.rounds).toBe(c.expected.rounds);
            expect(o.result.winnerHpRemaining).toBe(c.expected.winnerHpRemaining);
            if (c.expected.startHp1 !== undefined) {
                expect(Number(o.startHp[0][0])).toBe(c.expected.startHp1);
                expect(Number(o.startHp[1][0])).toBe(c.expected.startHp2);
            }
            expect(duelRows(o)).toEqual(c.expected.log);
        });
    }

    for (const c of vectors.teams) {
        it(`team: ${c.name}`, () => {
            const side = (list: PlacedJson[]) => list.map((p) => fighter(p, p, false));
            const o = simulateEffects(side(c.attackers), side(c.defenders), BigInt(c.seed), vectors.skillConfig, EFFECTS_TEAM_CONFIG);
            expect(o.result).toEqual({ attackerWins: c.expected.attackerWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining });
            expect(o.startHp.map((s) => s.map(Number))).toEqual(c.expected.startHp);
            expect(o.finalHp.map((s) => s.map(Number))).toEqual(c.expected.finalHp);
            expect(teamRows(o)).toEqual(c.expected.log);
        });
    }
});
