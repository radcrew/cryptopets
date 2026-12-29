import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
    assertAttributesPet,
    assertPetSnapshot,
    type AttrBonus,
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    type AttributesConfig,
    bondAfterBattle,
    type BattleSnapshot,
    birthGenes,
    DEFAULT_ATTRIBUTES_CONFIG,
    extract,
    type GeneSet,
    geneTotal,
    NO_BONUS,
    NO_SKILL,
    type PetSnapshot,
    replayDuelBattle,
    replayTeamBattle,
    resolveAttributes,
    type Ruleset,
    simulate,
    simulateAttrs,
    type SimOutcome,
    type SkillConfig,
    SOURCE_DEFAULT_RULESET,
    type Tactic,
    type TeamBattleSnapshot,
    type TeamConfig,
    TEAM_SOURCE_DEFAULT_RULESET,
    tierFor,
} from '../../src';

/**
 * contracts/test-vectors/attributes.json: ruleset layout 4's stats, duels and team battles
 * (docs/battle-protocol.md §F, "Attributes 2.0"). indexer-go's attrs.go reads the same file;
 * a failure here means this port drifted from the specification. Fix the port, never the vector.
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
interface Vectors {
    attributes: AttributesConfig;
    skillConfig: SkillConfig;
    teamConfig: TeamConfig;
    logColumns: string[];
    teamLogColumns: string[];
    stats: {
        name: string;
        dna: string;
        level: number;
        trained: GeneSet;
        bond: number;
        attributes?: AttributesConfig;
        expected: Record<string, unknown> & { genes: GeneSet };
    }[];
    invalid: { name: string; dna: string; rarity: number; level: number; trained: GeneSet; bond: number }[];
    bond: { name: string; dna: string; bond: number; expected: number }[];
    duels: {
        name: string;
        seed: string;
        attacker: PetJson;
        defender: PetJson;
        expected: { firstWins: boolean; rounds: number; winnerHpRemaining: number; startHp1: number; startHp2: number; log: number[][] };
    }[];
    teams: {
        name: string;
        seed: string;
        attackers: PlacedJson[];
        defenders: PlacedJson[];
        expected: { attackerWins: boolean; rounds: number; winnerHpRemaining: number; startHp: number[][]; finalHp: number[][]; log: number[][] };
    }[];
    reductionCoverage: { reproduced: string[]; notReproduced: { name: string; reason: string }[] };
    reductions: { name: string; seed: string; attacker: PetJson; defender: PetJson; expected: { firstWins: boolean; rounds: number; winnerHpRemaining: number; log: number[][] } }[];
}

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '../../../contracts/test-vectors/attributes.json'), 'utf8')) as Vectors;
const battleJson = JSON.parse(readFileSync(join(here, '../../../contracts/test-vectors/battle.json'), 'utf8')) as { cases: { name: string }[] };

const ATTR = vectors.attributes;
const pet = (p: PetJson) => ({ ...p, dna: BigInt(p.dna) });
const b01 = (v: boolean) => (v ? 1 : 0);
const duelRows = (o: SimOutcome) =>
    o.log.map((s) => [
        s.round, s.attacker, b01(s.isMagic), b01(s.crit), Number(s.damage), Number(s.heal), s.elementMult, b01(s.furyTriggered),
        b01(s.rebirthTriggered), Number(s.hp1After), Number(s.hp2After),
    ]);

/** A layout 4 duel exactly as `replayDuelBattle` runs one, from plain pets. */
function duel(a: PetJson, b: PetJson, seed: string): SimOutcome {
    const ra = resolveAttributes(pet(a), ATTR);
    const rb = resolveAttributes(pet(b), ATTR);
    return simulateAttrs(ra.attrs, a.skill, rb.attrs, b.skill, BigInt(seed), vectors.skillConfig, a.bonus, b.bonus, { spd1: ra.spd, spd2: rb.spd });
}

/** The ruleset the vector fights ran under: layout 4 with the file's values and no catalog. */
const RULESET: Ruleset = { ...ATTRIBUTES_SOURCE_DEFAULT_RULESET, skillConfig: vectors.skillConfig, teamConfig: vectors.teamConfig, attributes: ATTR };

const DOMAIN = { chainId: 'eip155:84532', deploymentId: 'base-sepolia-v3' } as const;
let nextId = 1n;
function snapshotPet(p: PetJson, owner: string): PetSnapshot {
    const { bonus, ...rest } = p;
    return {
        ...rest,
        petId: nextId++,
        owner,
        dna: BigInt(p.dna),
        xp: 0,
        lastOpponentId: 0n,
        streak: 0,
        readyAt: 0,
        sourceVersion: 1n,
        // The vectors carry an equipment total; a snapshot carries items. One weapon with the
        // whole total reproduces it.
        ...(bonus.hp + bonus.atk + bonus.def + bonus.int + bonus.mdef > 0 && { equipment: [{ slot: 0, itemType: 1n, ...bonus }] }),
    };
}

describe('the spec\'s worked example', () => {
    it('resolves to the numbers the spec states', () => {
        const r = resolveAttributes(
            { dna: 398173550000187130456207n, level: 21, trained: { hp: 3, atk: 12, def: 0, int: 6, mdef: 0, spd: 9 }, bond: 430 },
            DEFAULT_ATTRIBUTES_CONFIG,
        );
        expect(geneTotal(birthGenes(398173550000187130456207n))).toBe(281);
        expect(r.genes).toEqual({ hp: 65, atk: 57, def: 30, int: 77, mdef: 18, spd: 64 });
        expect(r.total).toBe(311);
        expect(r.tier).toBe(2);
        expect(r.bondPermille).toBe(21);
        expect(r.multiplier).toBe(1071);
        expect(r.growth).toBe(106);
        expect([r.lvHp, r.lv]).toEqual([133, 44]);
        expect([r.attrs.hp, r.attrs.atk, r.attrs.def, r.attrs.int, r.attrs.mdef, r.spd]).toEqual([528n, 118n, 89n, 140n, 77n, 126n]);
        expect(r.attrs.element).toBe(1n);
        expect(r.range).toBe('reach');
        expect(r.temperament).toBe('loyal');
        expect(bondAfterBattle(430, 398173550000187130456207n, DEFAULT_ATTRIBUTES_CONFIG)).toBe(432);
    });
});

describe('attributes.json', () => {
    it('uses the launch values', () => {
        expect(ATTR).toEqual(DEFAULT_ATTRIBUTES_CONFIG);
    });

    it.each(vectors.stats)('stats: $name', (c) => {
        const config = c.attributes ?? ATTR;
        const p = { dna: BigInt(c.dna), level: c.level, trained: c.trained, bond: c.bond };
        expect(() => assertAttributesPet(p, config, c.name)).not.toThrow();
        const r = resolveAttributes(p, config);
        expect({
            genes: r.genes,
            total: r.total,
            tier: r.tier,
            bondPermille: r.bondPermille,
            multiplier: r.multiplier,
            growth: r.growth,
            lvHp: r.lvHp,
            lv: r.lv,
            hp: Number(r.attrs.hp),
            atk: Number(r.attrs.atk),
            def: Number(r.attrs.def),
            int: Number(r.attrs.int),
            mdef: Number(r.attrs.mdef),
            spd: Number(r.spd),
            element: Number(r.attrs.element),
            range: r.range,
            temperament: r.temperament,
            bondAfter: bondAfterBattle(c.bond, BigInt(c.dna), config),
        }).toEqual(c.expected);
    });

    it.each(vectors.invalid)('refuses: $name', (c) => {
        const refused = () => {
            assertPetSnapshot(
                { petId: 1n, owner: '0xabc', dna: BigInt(c.dna), rarity: c.rarity, level: c.level, skill: NO_SKILL, xp: 0, lastOpponentId: 0n, streak: 0, readyAt: 0, sourceVersion: 1n, trained: c.trained, bond: c.bond },
                c.name,
                4,
            );
            assertAttributesPet({ dna: BigInt(c.dna), level: c.level, trained: c.trained, bond: c.bond }, ATTR, c.name);
        };
        expect(refused).toThrow();
    });

    it.each(vectors.bond)('bond: $name', (c) => {
        expect(bondAfterBattle(c.bond, BigInt(c.dna), ATTR)).toBe(c.expected);
    });

    it.each(vectors.duels)('duel: $name', (c) => {
        const o = duel(c.attacker, c.defender, c.seed);
        expect(o.result).toEqual({ firstWins: c.expected.firstWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining });
        expect([Number(o.startHp1), Number(o.startHp2)]).toEqual([c.expected.startHp1, c.expected.startHp2]);
        expect(duelRows(o)).toEqual(c.expected.log);
    });

    // The vectors' fights, again through the one function the backend and verifier replay with.
    it.each(vectors.duels)('duel through replayDuelBattle: $name', (c) => {
        const snapshot: BattleSnapshot = {
            domain: DOMAIN,
            attacker: snapshotPet(c.attacker, '0xaaaa'),
            defender: snapshotPet(c.defender, '0xbbbb'),
            takenAt: 1,
            schemaVersion: 4,
        };
        const o = replayDuelBattle(snapshot, `0x${BigInt(c.seed).toString(16).padStart(64, '0')}`, RULESET);
        expect(duelRows(o)).toEqual(c.expected.log);
    });

    it.each(vectors.teams)('team: $name', (c) => {
        const member = (p: PlacedJson, owner: string) => ({ pet: snapshotPet(p, owner), col: p.col, row: p.row, tactic: p.tactic });
        const snapshot: TeamBattleSnapshot = {
            domain: DOMAIN,
            attackers: c.attackers.map((p) => member(p, '0xaaaa')),
            roster: c.defenders.map((p) => member(p, '0xbbbb')),
            takenAt: 1,
            schemaVersion: 5,
        };
        const o = replayTeamBattle(snapshot, `0x${BigInt(c.seed).toString(16).padStart(64, '0')}`, RULESET);
        expect(o.result).toEqual({ attackerWins: c.expected.attackerWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining });
        expect(o.startHp.map((s) => s.map(Number))).toEqual(c.expected.startHp);
        expect(o.finalHp.map((s) => s.map(Number))).toEqual(c.expected.finalHp);
        expect(
            o.log.map((s) => [
                s.round, s.side, s.actor, s.target, s.victim, b01(s.isMagic), b01(s.crit), Number(s.damage), s.elementMult, s.combo,
                b01(s.longShot), b01(s.furyTriggered), b01(s.temperament), b01(s.exposed), b01(s.guarded), b01(s.secondChance),
                b01(s.knockedOut), Number(s.heal), s.healed ?? -1, Number(s.victimHpAfter),
            ]),
        ).toEqual(c.expected.log);
    });

    it('names every battle.json row as reproduced or not', () => {
        const named = [...vectors.reductionCoverage.reproduced, ...vectors.reductionCoverage.notReproduced.map((n) => n.name)];
        expect(named.sort()).toEqual(battleJson.cases.map((c) => c.name).sort());
        expect(vectors.reductions.map((r) => r.name)).toEqual(vectors.reductionCoverage.reproduced);
    });

    it.each(vectors.reductions)('reduces to battle.json: $name', (c) => {
        const o = duel(c.attacker, c.defender, c.seed);
        expect(o.result).toEqual({ firstWins: c.expected.firstWins, rounds: c.expected.rounds, winnerHpRemaining: c.expected.winnerHpRemaining });
        expect(duelRows(o)).toEqual(c.expected.log);
        // And the legacy engine, run on the battle.json inputs the reduced pets were built from,
        // writes the same log.
        const a = pet(c.attacker);
        const b = pet(c.defender);
        const legacy = simulate(a.dna % 10n ** 16n, a.rarity, a.level, a.skill, b.dna % 10n ** 16n, b.rarity, b.level, b.skill, BigInt(c.seed), vectors.skillConfig);
        expect(duelRows(legacy)).toEqual(c.expected.log);
    });
});

describe('layout 4 reduces to layout 2', () => {
    // A seeded generator, so the property is checked on the same pets every run.
    let state = 0x2545f491;
    const next = () => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return state;
    };
    const gene = () => next() % 100;

    it('gives extract\'s stats with no training, no Bond, Potential 50 and the birth tier as rarity', () => {
        for (let i = 0; i < 2000; i++) {
            const pairs = [gene(), gene(), gene(), gene(), gene(), gene(), gene(), gene(), gene(), gene(), 50, gene()];
            const dna = pairs.reduce((sum, g, k) => sum + BigInt(g) * 100n ** BigInt(k), 0n);
            const level = 1 + (next() % 100);
            const r = resolveAttributes({ dna, level, trained: { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 }, bond: 0 }, ATTR);
            const legacy = extract(dna % 10n ** 16n, tierFor(geneTotal(birthGenes(dna))), level);
            expect(r.attrs).toEqual(legacy);
        }
    });
});

/** A layout 4 pet stripped back to a layout 2 one with 16-digit DNA. */
function legacyPet(p: PetSnapshot, dna: bigint): PetSnapshot {
    const copy = { ...p, dna, rarity: 1 };
    delete copy.trained;
    delete copy.bond;
    delete copy.equipment;
    return copy;
}

describe('layout gating and refusals', () => {
    const [c] = vectors.duels;
    if (!c) throw new Error('no duel vectors');
    const snapshot: BattleSnapshot = { domain: DOMAIN, attacker: snapshotPet(c.attacker, '0xaaaa'), defender: snapshotPet(c.defender, '0xbbbb'), takenAt: 1, schemaVersion: 4 };
    const seed = `0x${'01'.padStart(64, '0')}` as const;

    it('refuses a version 4 snapshot under an older ruleset', () => {
        expect(() => replayDuelBattle(snapshot, seed, SOURCE_DEFAULT_RULESET)).toThrow(/cannot be replayed under ruleset layout 2/);
    });

    it('refuses an older snapshot under layout 4', () => {
        const legacy: BattleSnapshot = {
            domain: DOMAIN,
            attacker: legacyPet(snapshot.attacker, 1234567890123456n),
            defender: legacyPet(snapshot.defender, 9876543210987654n),
            takenAt: 1,
            schemaVersion: 2,
        };
        expect(() => replayDuelBattle(legacy, seed, RULESET)).toThrow(/cannot be replayed under ruleset layout 4/);
        // Under its own layout it is today's duel.
        const today = replayDuelBattle(legacy, seed, SOURCE_DEFAULT_RULESET);
        const { attacker: a, defender: d } = legacy;
        expect(today).toEqual(simulate(a.dna, a.rarity, a.level, a.skill, d.dna, d.rarity, d.level, d.skill, 1n));
    });

    it('refuses a version 5 team snapshot under layout 3', () => {
        const [t] = vectors.teams;
        if (!t) throw new Error('no team vectors');
        const member = (p: PlacedJson, owner: string) => ({ pet: snapshotPet(p, owner), col: p.col, row: p.row, tactic: p.tactic });
        const team: TeamBattleSnapshot = { domain: DOMAIN, attackers: t.attackers.map((p) => member(p, '0xaaaa')), roster: t.defenders.map((p) => member(p, '0xbbbb')), takenAt: 1, schemaVersion: 5 };
        expect(() => replayTeamBattle(team, seed, TEAM_SOURCE_DEFAULT_RULESET)).toThrow(/cannot be replayed under ruleset layout 3/);
    });

    it('refuses a pet trained past what its levels earned', () => {
        const over = { ...snapshot, attacker: { ...snapshot.attacker, level: 2, trained: { hp: 0, atk: 4, def: 0, int: 0, mdef: 0, spd: 0 } } };
        expect(() => replayDuelBattle(over, seed, RULESET)).toThrow(/exceed the 3 its level 2 earned/);
    });

    it('refuses a gene trained above geneMax and Bond above bondMax', () => {
        const genes = birthGenes(snapshot.attacker.dna);
        const tooHigh = { ...snapshot, attacker: { ...snapshot.attacker, level: 100, trained: { hp: 0, atk: 100 - genes.atk, def: 0, int: 0, mdef: 0, spd: 0 } } };
        expect(() => replayDuelBattle(tooHigh, seed, RULESET)).toThrow(/above geneMax/);
        const bonded = { ...snapshot, defender: { ...snapshot.defender, bond: 1001 } };
        expect(() => replayDuelBattle(bonded, seed, RULESET)).toThrow(/bond must be 0-1000/);
    });

    it('earns no points below level 1, never a negative number', () => {
        const none = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };
        expect(() => assertAttributesPet({ dna: 0n, level: 0, trained: none, bond: 0 }, ATTR, 'p')).not.toThrow();
        expect(() => assertAttributesPet({ dna: 0n, level: 0, trained: { ...none, hp: 1 }, bond: 0 }, ATTR, 'p')).toThrow(/exceed the 0/);
    });

    it('drops the SPD order when SPD is equal, and only then', () => {
        const equal = vectors.duels.find((d) => d.name === 'equal-speed-falls-back-to-today');
        if (!equal) throw new Error('missing case');
        const a = resolveAttributes(pet(equal.attacker), ATTR);
        const b = resolveAttributes(pet(equal.defender), ATTR);
        const without = simulateAttrs(a.attrs, equal.attacker.skill, b.attrs, equal.defender.skill, BigInt(equal.seed), vectors.skillConfig, NO_BONUS, NO_BONUS);
        expect(duelRows(without)).toEqual(equal.expected.log);
    });
});
