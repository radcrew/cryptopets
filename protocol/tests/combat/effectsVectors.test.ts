import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
    type AttributesConfig,
    type EffectConfig,
    type EffectEvent,
    type EffectFighter,
    type GeneSet,
    hashEffectsCombatLog,
    type ItemEffect,
    NO_BONUS,
    resolveAttributes,
    simulateEffects,
    type SkillConfig,
    type Tactic,
    type TeamConfig,
} from '../../src';

/**
 * contracts/test-vectors/effects.json: ruleset layout 5, the Pulse Armory's item effects
 * (docs/battle-protocol.md §F, "Item effects: ruleset layout 5"). indexer-go reads the same
 * file; a failure here means this port drifted from the specification. Fix the port, never the
 * vector.
 */
interface PetJson {
    dna: string;
    rarity: number;
    level: number;
    skill: number;
    trained: GeneSet;
    bond: number;
    col: number;
    row: number;
    tactic: Tactic;
    effects: ItemEffect[];
}
interface Vectors {
    attributes: AttributesConfig;
    skillConfig: SkillConfig;
    teamConfig: TeamConfig;
    effectConfig: EffectConfig;
    eventColumns: string[];
    cases: {
        name: string;
        mode: 'duel' | 'team';
        seed: string;
        effectConfig?: Partial<EffectConfig>;
        attackers: PetJson[];
        defenders: PetJson[];
        expected: {
            attackerWins: boolean;
            rounds: number;
            winnerHpRemaining: number;
            startHp: number[][];
            finalHp: number[][];
            combatLogHash: string;
            log: number[][];
        };
    }[];
}

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '../../../contracts/test-vectors/effects.json'), 'utf8')) as Vectors;

function fighter(p: PetJson, duel: boolean): EffectFighter {
    const dna = BigInt(p.dna);
    const r = resolveAttributes({ dna, level: p.level, trained: p.trained, bond: p.bond }, vectors.attributes);
    return {
        dna, rarity: p.rarity, level: p.level, skill: p.skill, bonus: NO_BONUS,
        col: duel ? 2 : p.col, row: duel ? 1 : p.row, tactic: duel ? 'focus' : p.tactic,
        range: r.range, temperament: duel ? 'none' : r.temperament, speed: Number(r.spd), attrs: r.attrs, effects: p.effects,
    };
}

const row = (e: EffectEvent): number[] => [
    e.round, e.kind, e.side, e.actor, e.victimSide, e.target, e.victim, e.flags, Number(e.damage), Number(e.absorbed),
    e.elementMult, e.combo, Number(e.heal), e.healed ?? -1, Number(e.victimHpAfter),
];

describe('effects.json: ruleset layout 5', () => {
    it('lists the event columns this test writes', () => {
        expect(vectors.eventColumns).toEqual([
            'round', 'kind', 'side', 'actor', 'victimSide', 'target', 'victim', 'flags', 'damage', 'absorbed',
            'elementMult', 'combo', 'heal', 'healed', 'victimHpAfter',
        ]);
    });

    for (const c of vectors.cases) {
        it(c.name, () => {
            const duel = c.mode === 'duel';
            const o = simulateEffects(
                c.attackers.map((p) => fighter(p, duel)),
                c.defenders.map((p) => fighter(p, duel)),
                BigInt(c.seed),
                vectors.skillConfig,
                vectors.teamConfig,
                { ...vectors.effectConfig, ...c.effectConfig },
            );
            expect(o.result).toEqual({ attackerWins: c.expected.attackerWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining });
            expect(o.startHp.map((s) => s.map(Number))).toEqual(c.expected.startHp);
            expect(o.finalHp.map((s) => s.map(Number))).toEqual(c.expected.finalHp);
            expect(o.log.map(row)).toEqual(c.expected.log);
            expect(hashEffectsCombatLog(o)).toBe(c.expected.combatLogHash);
        });
    }
});
