import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
    type AttributesConfig,
    type BattleSnapshot,
    DEFAULT_EFFECT_CONFIG,
    EFFECT_KINDS,
    type EffectConfig,
    EFFECTS_SOURCE_DEFAULT_RULESET,
    type EquipEntry,
    findEffectConflicts,
    type GeneSet,
    hashEffectsCombatLog,
    type ItemEffect,
    type ItemEffectRow,
    type ItemModifier,
    type PetSnapshot,
    replayDuelBattle,
    replayEffectsBattle,
    replayTeamBattle,
    type Ruleset,
    type SkillConfig,
    type Tactic,
    type TeamBattleSnapshot,
    type TeamConfig,
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
} from '../../src';

/**
 * `replayEffectsBattle`, the replay the backend computes a layout 5 battle with and the verifier
 * re-runs it with. Every effects.json case is rebuilt as a snapshot and a ruleset (each item a
 * catalog entry with an effect row, worn in a slot of its own) and must come out exactly as the
 * file says, down to the combat log's hash: the replay builds its fighters as the vectors do.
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
    cases: {
        name: string;
        mode: 'duel' | 'team';
        seed: string;
        effectConfig?: Partial<EffectConfig>;
        attackers: PetJson[];
        defenders: PetJson[];
        expected: { attackerWins: boolean; rounds: number; winnerHpRemaining: number; startHp: number[][]; finalHp: number[][]; combatLogHash: string };
    }[];
}

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '../../../contracts/test-vectors/effects.json'), 'utf8')) as Vectors;
const DOMAIN = { chainId: 'eip155:84532', deploymentId: 'base-sepolia-v3' } as const;

/** Rebuilds one case as a layout 5 ruleset and the snapshot of its pets. */
function rebuild(c: Vectors['cases'][number]): { ruleset: Ruleset; snapshot: BattleSnapshot | TeamBattleSnapshot } {
    const catalog: ItemModifier[] = [];
    const rows: ItemEffectRow[] = [];
    let nextItem = 1000n;
    let nextPet = 1n;
    const pet = (p: PetJson, owner: string): PetSnapshot => {
        const equipment: EquipEntry[] = p.effects.map((e, slot) => {
            const itemType = nextItem++;
            catalog.push({ itemType, slot, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 });
            rows.push({ itemType, ...e });
            return { slot, itemType, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 };
        });
        return {
            petId: nextPet++, owner, dna: BigInt(p.dna), rarity: p.rarity, level: p.level, skill: p.skill, xp: 0,
            lastOpponentId: 0n, streak: 0, readyAt: 0, sourceVersion: 1n, trained: p.trained, bond: p.bond,
            ...(equipment.length > 0 && { equipment }),
        };
    };
    const member = (p: PetJson, owner: string) => ({ pet: pet(p, owner), col: p.col, row: p.row, tactic: p.tactic });
    const snapshot: BattleSnapshot | TeamBattleSnapshot =
        c.mode === 'duel'
            ? { domain: DOMAIN, attacker: pet(c.attackers[0]!, '0xaaaa'), defender: pet(c.defenders[0]!, '0xbbbb'), takenAt: 1, schemaVersion: 4 }
            : { domain: DOMAIN, attackers: c.attackers.map((p) => member(p, '0xaaaa')), roster: c.defenders.map((p) => member(p, '0xbbbb')), takenAt: 1, schemaVersion: 5 };
    const ruleset: Ruleset = {
        ...EFFECTS_SOURCE_DEFAULT_RULESET,
        skillConfig: vectors.skillConfig,
        teamConfig: vectors.teamConfig,
        attributes: vectors.attributes,
        effectConfig: { ...vectors.effectConfig, ...c.effectConfig },
        itemCatalog: catalog,
        itemEffects: rows,
    };
    return { ruleset, snapshot };
}

const seedHex = (s: string) => `0x${BigInt(s).toString(16).padStart(64, '0')}` as const;

describe('replayEffectsBattle', () => {
    for (const c of vectors.cases) {
        it(`reproduces ${c.name}`, () => {
            const { ruleset, snapshot } = rebuild(c);
            const o = replayEffectsBattle(snapshot, seedHex(c.seed), ruleset);
            expect(o.result).toEqual({ attackerWins: c.expected.attackerWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining });
            expect(o.startHp.map((s) => s.map(Number))).toEqual(c.expected.startHp);
            expect(o.finalHp.map((s) => s.map(Number))).toEqual(c.expected.finalHp);
            expect(hashEffectsCombatLog(o)).toBe(c.expected.combatLogHash);
        });
    }

    const duelCase = vectors.cases.find((c) => c.mode === 'duel' && c.name === 'lifesteal');
    const teamCase = vectors.cases.find((c) => c.mode === 'team' && c.name === 'splash');
    if (!duelCase || !teamCase) throw new Error('fixture cases missing');

    it('is the only replay a layout 5 ruleset accepts', () => {
        const duel = rebuild(duelCase);
        const team = rebuild(teamCase);
        expect(() => replayDuelBattle(duel.snapshot as BattleSnapshot, seedHex(duelCase.seed), duel.ruleset)).toThrow(/replayEffectsBattle/);
        expect(() => replayTeamBattle(team.snapshot as TeamBattleSnapshot, seedHex(teamCase.seed), team.ruleset)).toThrow(/replayEffectsBattle/);
    });

    it('refuses a ruleset before layout 5', () => {
        const { snapshot } = rebuild(duelCase);
        expect(() => replayEffectsBattle(snapshot, seedHex(duelCase.seed), ATTRIBUTES_SOURCE_DEFAULT_RULESET)).toThrow(/has no item effects/);
    });

    it('refuses a duel snapshot from before layout 4', () => {
        const { ruleset, snapshot } = rebuild(duelCase);
        expect(() => replayEffectsBattle({ ...(snapshot as BattleSnapshot), schemaVersion: 2 }, seedHex(duelCase.seed), ruleset)).toThrow();
    });

    it('takes effects from the ruleset by item type, so retuning an item changes the fight', () => {
        const { ruleset, snapshot } = rebuild(duelCase);
        const retuned: Ruleset = { ...ruleset, itemEffects: (ruleset.itemEffects ?? []).map((r) => ({ ...r, a: 0 })) };
        const honest = replayEffectsBattle(snapshot, seedHex(duelCase.seed), ruleset);
        expect(hashEffectsCombatLog(replayEffectsBattle(snapshot, seedHex(duelCase.seed), retuned))).not.toBe(hashEffectsCombatLog(honest));
    });

    it('reports, and refuses to replay, a pet wearing two items of one effect kind', () => {
        const ruleset: Ruleset = {
            ...EFFECTS_SOURCE_DEFAULT_RULESET,
            effectConfig: DEFAULT_EFFECT_CONFIG,
            itemCatalog: [
                { itemType: 1n, slot: 0, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
                { itemType: 2n, slot: 2, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
            ],
            itemEffects: [
                { itemType: 1n, kind: EFFECT_KINDS.burn, a: 500, b: 0, c: 0, bonusKind: 0, bonus: 0 },
                { itemType: 2n, kind: EFFECT_KINDS.burn, a: 900, b: 0, c: 0, bonusKind: 0, bonus: 0 },
            ],
        };
        const { snapshot } = rebuild(duelCase);
        const doubled = snapshot as BattleSnapshot;
        const equipment: EquipEntry[] = [
            { slot: 0, itemType: 1n, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
            { slot: 2, itemType: 2n, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
        ];
        const geared = { ...doubled, attacker: { ...doubled.attacker, equipment } };
        expect(findEffectConflicts([{ role: 'attacker', equipment }], ruleset)).toEqual(['attacker: items 1 and 2 both have effect kind 6']);
        expect(() => replayEffectsBattle(geared, seedHex(duelCase.seed), ruleset)).toThrow(/two items of effect kind 6/);
    });
});
