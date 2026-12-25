/**
 * Writes contracts/test-vectors/attributes.json and contracts/test-vectors/protocol-attributes.json
 * (docs/battle-protocol.md §F, "Attributes 2.0: ruleset layout 4").
 *
 * Run with `pnpm --filter @cryptopets/protocol vectors:attributes`.
 *
 * **Regenerating to make a failing test pass is forbidden** (`AGENTS.md`), the same rule the
 * other generators carry. Both live ports are held to attributes.json, so a failure means a port
 * drifted from the specification; fix the port. This script exists to add cases. It writes these
 * two files only, and never battle.json, xp.json, equipment.json, team.json or any other file.
 *
 * Every fight case pins one rule, and proves it: `pins` must hold for the fight that gets
 * written, usually by showing that switching the rule off changes the battle. A case whose rule
 * never fired would pass in both ports while testing nothing. Each seed is the first one from 1
 * upwards where `pins` holds, so none of them is a magic number.
 *
 * ## attributes.json, for any port
 *
 * Every number is a JSON number except `dna` and `seed`, which are decimal strings. Unless a
 * case carries its own `attributes`, it uses the file's top-level `attributes` (the launch
 * values), the file's `skillConfig`, and for team cases the file's `teamConfig`.
 *
 * - `stats`: a pet (`dna`, `level`, `trained` by stat, `bond`) and what the spec resolves it
 *   to: `genes`, `total`, `tier`, `bondPermille`, `multiplier` (m), `growth` (g), `lvHp`, `lv`,
 *   the six stats `hp`, `atk`, `def`, `int`, `mdef`, `spd` (16-bit, before equipment and
 *   skills), `element`, `range`, `temperament` and `bondAfter` (Bond after one battle).
 * - `invalid`: pets the spec says cannot fight. A port must refuse each one.
 * - `bond`: Bond before a battle and after it, for a pet with the given DNA.
 * - `duels`: two layout 4 pets (`dna`, `rarity`, `level`, `skill`, `trained`, `bond`, `bonus`,
 *   the equipment total added after the stats and before the skills), a `seed`, and the
 *   expected result, both starting HPs and the strike log, one row per strike in `logColumns`
 *   order (booleans as 0 or 1).
 * - `teams`: two squads of layout 4 fighters (each also with `col`, `row` and `tactic`; range,
 *   temperament and speed come from its DNA and stats), a `seed`, and the expected result,
 *   starting and final HP by side and slot, and the strike log in `teamLogColumns` order,
 *   exactly as team.json writes it.
 * - `invalid`: also carries `rarity`; a layout 4 pet with rarity outside 1 to 7 is refused too.
 * - `reductions`: a battle.json case rebuilt as two layout 4 pets with no trained points, no
 *   Bond, Potential 50 and the birth tier equal to battle.json's rarity, with equal SPD. A
 *   layout 4 duel between them must reproduce that battle.json case's result exactly, and its
 *   strike log must equal the legacy engine's for the case. A battle.json row cannot be read
 *   as a layout 4 pet directly (its 16-digit DNA is Potential 0 and SPD gene 0, and its rarity
 *   is arbitrary against its genes), so only rows where such a construction exists are used;
 *   `reductionCoverage` names the rows reproduced and the rows not.
 *
 * ## protocol-attributes.json, for any hasher
 *
 * Layout 4 rulesets (bundle and hash), duel snapshot 4 and team snapshot 5, a commitment over a
 * version 4 snapshot, and coherent duel receipts 3 and team receipt 4, each in its JSON wire
 * form (bigints as decimal strings) beside the hash it must encode to.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    type AttrBonus,
    type AttributesConfig,
    type BattleCommitment,
    type BattleIntent,
    type BattleReceipt,
    type BattleSnapshot,
    birthGenes,
    computeProgression,
    computeTeamProgression,
    DEFAULT_ATTRIBUTES_CONFIG,
    DEFAULT_SKILL_CONFIG,
    DEFAULT_TEAM_CONFIG,
    type DefenseAuthorization,
    type DefensePlan,
    deriveBattleSeed,
    type EquipEntry,
    type GeneSet,
    geneTotal,
    hashBattleCommitment,
    hashBattleIntent,
    hashBattleReceipt,
    hashBattleSnapshot,
    hashCombatLog,
    hashDefenseAuthorization,
    hashDefensePlan,
    hashRuleset,
    hashTeamBattleIntent,
    hashTeamBattleReceipt,
    hashTeamBattleSnapshot,
    hashTeamCombatLog,
    type Hex,
    NO_BONUS,
    NO_SKILL,
    type PetSnapshot,
    replayDuelBattle,
    replayTeamBattle,
    resolveAttributes,
    type Ruleset,
    serializeRuleset,
    simulate,
    simulateAttrs,
    type SimOutcome,
    SKILL_CUNNING,
    SKILL_FURY,
    SKILL_SAGE,
    SKILL_SHELL,
    SKILL_SWIFT,
    SKILL_TANK,
    type StrikeLogEntry,
    type Tactic,
    type TeamBattleIntent,
    type TeamBattleReceipt,
    type TeamBattleSnapshot,
    type TeamConfig,
    type TeamFighter,
    type TeamOutcome,
    type TeamStrikeLogEntry,
    tierFor,
    simulateTeam,
    assertAttributesPet,
} from '../src';

// ─── pets ──────────────────────────────────────────────────────────────────────────────────

/** The twelve DNA pairs, least significant first. Missing pairs default to the values below. */
interface Pairs {
    element?: number;
    hp?: number;
    atk?: number;
    def?: number;
    int?: number;
    mdef?: number;
    looks?: [number, number];
    spd?: number;
    range?: number;
    potential?: number;
    temperament?: number;
}

function dnaOf(p: Pairs): bigint {
    const pairs = [
        p.element ?? 0,
        p.hp ?? 40,
        p.atk ?? 40,
        p.def ?? 40,
        p.int ?? 40,
        p.mdef ?? 40,
        p.looks?.[0] ?? 12,
        p.looks?.[1] ?? 34,
        p.spd ?? 40,
        p.range ?? 10,
        p.potential ?? 50,
        p.temperament ?? 1,
    ];
    return pairs.reduce((sum, g, i) => sum + BigInt(g) * 100n ** BigInt(i), 0n);
}

const NONE: GeneSet = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };
const trainedOf = (t: Partial<GeneSet> = {}): GeneSet => ({ ...NONE, ...t });
const birthTier = (dna: bigint, cuts: readonly number[] = DEFAULT_ATTRIBUTES_CONFIG.tierCuts) => tierFor(geneTotal(birthGenes(dna)), cuts);

/** One layout 4 pet as the engine takes it. `rarity` is the birth tier unless a case says otherwise. */
interface L4Pet {
    dna: bigint;
    rarity: number;
    level: number;
    skill: number;
    trained: GeneSet;
    bond: number;
    bonus: AttrBonus;
}

interface PetSpec extends Pairs {
    level?: number;
    skill?: number;
    trained?: Partial<GeneSet>;
    bond?: number;
    bonus?: AttrBonus;
}

function pet(s: PetSpec): L4Pet {
    const dna = dnaOf(s);
    return {
        dna,
        rarity: birthTier(dna),
        level: s.level ?? 20,
        skill: s.skill ?? NO_SKILL,
        trained: trainedOf(s.trained),
        bond: s.bond ?? 0,
        bonus: s.bonus ?? NO_BONUS,
    };
}

const petJson = (p: L4Pet) => ({ ...p, dna: p.dna.toString() });

// ─── fights ────────────────────────────────────────────────────────────────────────────────

const ATTR = DEFAULT_ATTRIBUTES_CONFIG;
const SPEED_ORDER: TeamConfig = { ...DEFAULT_TEAM_CONFIG, turnOrder: 'speed' };

/** A layout 4 duel exactly as `replayDuelBattle` runs one. `speeds: false` drops the SPD order. */
function duel(a: L4Pet, b: L4Pet, seed: bigint, config: AttributesConfig = ATTR, speeds = true): SimOutcome {
    assertAttributesPet(a, config, 'attacker');
    assertAttributesPet(b, config, 'defender');
    const ra = resolveAttributes(a, config);
    const rb = resolveAttributes(b, config);
    return simulateAttrs(ra.attrs, a.skill, rb.attrs, b.skill, seed, DEFAULT_SKILL_CONFIG, a.bonus, b.bonus, speeds ? { spd1: ra.spd, spd2: rb.spd } : undefined);
}

const DUEL_LOG_COLUMNS = [
    'round', 'attacker', 'isMagic', 'crit', 'damage', 'heal', 'elementMult', 'furyTriggered', 'rebirthTriggered', 'hp1After', 'hp2After',
] as const;
const b01 = (v: boolean) => (v ? 1 : 0);
const duelRow = (s: StrikeLogEntry): number[] => [
    s.round, s.attacker, b01(s.isMagic), b01(s.crit), Number(s.damage), Number(s.heal), s.elementMult, b01(s.furyTriggered), b01(s.rebirthTriggered),
    Number(s.hp1After), Number(s.hp2After),
];
const big = (_k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v);
const sameDuelLog = (x: SimOutcome, y: SimOutcome) => JSON.stringify(x.log, big) === JSON.stringify(y.log, big);

interface DuelCase {
    name: string;
    note: string;
    attacker: L4Pet;
    defender: L4Pet;
    pins: (o: SimOutcome, seed: bigint, c: DuelCase) => boolean;
}

/** HP of a Tank wearing `gear` HP, under the spec's order and the two wrong ones. */
function hpOrders(p: L4Pet, gearHp: number): { right: number; gearFirst: number; skillFirst: number } {
    const r = resolveAttributes(p, ATTR);
    const tank = (hp: number) => Math.floor((hp * DEFAULT_SKILL_CONFIG.tankHpMult) / 100);
    const baseHp = 100 + 4 * r.genes.hp + r.lvHp;
    return {
        right: tank(Number(r.attrs.hp) + gearHp),
        gearFirst: tank(Math.floor(((baseHp + gearHp) * r.multiplier) / 1000)),
        skillFirst: tank(Number(r.attrs.hp)) + gearHp,
    };
}

/** The first gear HP where putting gear before the multiplier is off by exactly one point. */
function oneMarginGear(p: L4Pet): number {
    for (let gear = 1; gear <= 500; gear++) {
        const o = hpOrders(p, gear);
        if (Math.abs(o.gearFirst - o.right) === 1 && o.skillFirst !== o.right) return gear;
    }
    throw new Error('no one-point margin gear found');
}

const TANK = pet({ element: 3, hp: 77, atk: 50, def: 70, int: 30, mdef: 55, spd: 61, potential: 73, level: 37, skill: SKILL_TANK, trained: { hp: 20, def: 10 }, bond: 640 });
const GEAR_HP = oneMarginGear(TANK);

const DUELS: DuelCase[] = [
    {
        name: 'speed-puts-a-fast-shell-first',
        note: 'A Shell always struck second before layout 4. With the higher SPD it strikes first; dropping the SPD order puts it second again.',
        attacker: pet({ element: 2, spd: 92, skill: SKILL_SHELL, int: 60 }),
        defender: pet({ element: 2, spd: 15, int: 30 }),
        pins: (o, seed, c) => o.log[0]?.attacker === 1 && duel(c.attacker, c.defender, seed, ATTR, false).log[0]?.attacker === 2,
    },
    {
        name: 'speed-overrides-int',
        note: 'The attacker has the higher INT and the lower SPD: today it would strike first, under layout 4 the defender does.',
        attacker: pet({ element: 4, int: 95, spd: 20 }),
        defender: pet({ element: 4, int: 20, spd: 80 }),
        pins: (o, seed, c) => o.log[0]?.attacker === 2 && duel(c.attacker, c.defender, seed, ATTR, false).log[0]?.attacker === 1,
    },
    {
        name: 'equal-speed-falls-back-to-today',
        note: 'Equal SPD: today\'s initiative decides, unchanged. The fight is strike for strike the one without the SPD order, and the higher INT pet strikes first.',
        attacker: pet({ element: 1, int: 30, atk: 60, spd: 50 }),
        defender: pet({ element: 1, int: 70, atk: 20, spd: 50 }),
        pins: (o, seed, c) =>
            resolveAttributes(c.attacker, ATTR).spd === resolveAttributes(c.defender, ATTR).spd &&
            o.log[0]?.attacker === 2 &&
            sameDuelLog(o, duel(c.attacker, c.defender, seed, ATTR, false)),
    },
    {
        name: 'trained-genes-decide-the-fight',
        note: 'Two equal pets; the attacker spent 45 points on ATK and HP. Without them it loses this seed, with them it wins.',
        attacker: pet({ element: 0, level: 30, trained: { atk: 30, hp: 15 }, spd: 45 }),
        defender: pet({ element: 0, level: 30, spd: 45, hp: 45 }),
        pins: (o, seed, c) => o.result.firstWins && !duel({ ...c.attacker, trained: NONE }, c.defender, seed).result.firstWins,
    },
    {
        name: 'trained-points-raise-the-tier',
        note: 'Birth total 290 is tier 1; ten trained points make it 300, tier 2. Moving the first cut above 300 keeps it tier 1 and changes the fight, so the tier step itself fired.',
        attacker: pet({ element: 5, hp: 55, atk: 50, def: 45, int: 45, mdef: 45, spd: 50, level: 12, trained: { atk: 10 } }),
        defender: pet({ element: 5, hp: 55, atk: 50, def: 45, int: 45, mdef: 45, spd: 50, level: 12 }),
        pins: (o, seed, c) =>
            resolveAttributes(c.attacker, ATTR).tier === 2 &&
            c.attacker.rarity === 1 &&
            !sameDuelLog(o, duel(c.attacker, c.defender, seed, { ...ATTR, tierCuts: [301, 347, 390, 430, 459, 492] })),
    },
    {
        name: 'bond-decides-the-fight',
        note: 'Bond 1000 adds five points to the attacker\'s multiplier. At Bond 0 it loses this seed, at 1000 it wins.',
        attacker: pet({ element: 3, level: 45, bond: 1000, spd: 30 }),
        defender: pet({ element: 3, level: 45, spd: 30, def: 42 }),
        pins: (o, seed, c) => o.result.firstWins && !duel({ ...c.attacker, bond: 0 }, c.defender, seed).result.firstWins,
    },
    {
        name: 'potential-decides-the-fight',
        note: 'At level 90, Potential 99 (110% growth) against Potential 0 (90%). With both at Potential 50 the result flips.',
        attacker: pet({ element: 1, level: 90, potential: 99, spd: 40 }),
        defender: pet({ element: 1, level: 90, potential: 0, spd: 40, atk: 48, hp: 50 }),
        pins: (o, seed, c) => {
            const neutral = (p: L4Pet) => ({ ...p, dna: p.dna - BigInt(Number((p.dna / 10n ** 20n) % 100n)) * 10n ** 20n + 50n * 10n ** 20n });
            return o.result.firstWins && !duel(neutral(c.attacker), neutral(c.defender), seed).result.firstWins;
        },
    },
    {
        name: 'gear-after-tier-before-skill',
        note: `A tier ${resolveAttributes(TANK, ATTR).tier} Tank with trained HP, Bond and an HP item of ${GEAR_HP}: equipment lands after the tier and Bond multiplier and before Tank's +20%. Adding it before the multiplier is off by exactly one point; adding it after Tank is off too.`,
        attacker: { ...TANK, bonus: { hp: GEAR_HP, atk: 0, def: 0, int: 0, mdef: 0 } },
        defender: pet({ element: 0, level: 37, hp: 60, atk: 66, spd: 40 }),
        pins: (o, _s, c) => {
            const hp = hpOrders(TANK, GEAR_HP);
            return c.attacker.skill === SKILL_TANK && Number(o.startHp1) === hp.right && hp.gearFirst !== hp.right && hp.skillFirst !== hp.right;
        },
    },
    {
        name: 'full-attributes-duel',
        note: 'Every Attributes 2.0 input at once: 24-digit DNA, trained genes in several stats, Bond, Potential, equipment and skills, at different levels.',
        attacker: pet({ element: 4, hp: 62, atk: 71, def: 48, int: 66, mdef: 51, spd: 77, potential: 88, temperament: 39, level: 41, skill: SKILL_FURY, trained: { atk: 28, spd: 20, hp: 30 }, bond: 512, bonus: { hp: 30, atk: 22, def: 0, int: 0, mdef: 6 } }),
        defender: pet({ element: 5, hp: 80, atk: 52, def: 64, int: 72, mdef: 75, spd: 58, potential: 21, temperament: 7, level: 44, skill: SKILL_SAGE, trained: { int: 27, mdef: 24 }, bond: 133, bonus: { hp: 0, atk: 4, def: 0, int: 12, mdef: 8 } }),
        pins: (o) => o.result.rounds > 3,
    },
    {
        name: 'born-fable-against-a-raised-common',
        note: 'A tier 7 pet from birth genes alone against a tier 1 pet that trained its way to tier 4.',
        attacker: pet({ element: 2, hp: 99, atk: 95, def: 90, int: 80, mdef: 70, spd: 70, level: 25, skill: SKILL_SWIFT }),
        defender: pet({ element: 3, hp: 40, atk: 45, def: 40, int: 40, mdef: 40, spd: 40, level: 60, skill: SKILL_CUNNING, trained: { atk: 54, hp: 59, spd: 59, def: 5 } }),
        pins: (o, _s, c) => c.attacker.rarity === 7 && c.defender.rarity === 1 && resolveAttributes(c.defender, ATTR).tier === 4 && o.result.rounds > 1,
    },
];

// ─── team fights ───────────────────────────────────────────────────────────────────────────

interface Placed extends L4Pet {
    col: number;
    row: number;
    tactic: Tactic;
}
const placed = (s: PetSpec & { col: number; row: number; tactic?: Tactic }): Placed => ({ ...pet(s), col: s.col, row: s.row, tactic: s.tactic ?? 'focus' });
const placedJson = (p: Placed) => ({ ...p, dna: p.dna.toString() });

/** A team fighter exactly as `replayTeamBattle` builds one under layout 4. */
function fighter(p: Placed, config: AttributesConfig = ATTR): TeamFighter {
    assertAttributesPet(p, config, 'fighter');
    const r = resolveAttributes(p, config);
    return {
        dna: p.dna, rarity: p.rarity, level: p.level, skill: p.skill, bonus: p.bonus, col: p.col, row: p.row, tactic: p.tactic,
        range: r.range, temperament: r.temperament, speed: Number(r.spd), attrs: r.attrs,
    };
}

interface TeamCase {
    name: string;
    note: string;
    attackers: Placed[];
    defenders: Placed[];
    pins: (o: TeamOutcome, seed: bigint, c: TeamCase) => boolean;
}

const team = (c: { attackers: Placed[]; defenders: Placed[] }, seed: bigint, tc: TeamConfig = SPEED_ORDER, patch?: (f: TeamFighter, side: 0 | 1, slot: number) => TeamFighter) => {
    const side = (list: Placed[], s: 0 | 1) => list.map((p, i) => (patch ? patch(fighter(p), s, i) : fighter(p)));
    return simulateTeam(side(c.attackers, 0), side(c.defenders, 1), seed, DEFAULT_SKILL_CONFIG, tc);
};
const sameTeamLog = (x: TeamOutcome, y: TeamOutcome) => JSON.stringify(x.log, big) === JSON.stringify(y.log, big);

const TEAMS: TeamCase[] = [
    {
        name: 'speed-from-stats-orders-the-squads',
        note: 'Turn order comes from each fighter\'s resolved SPD. The fastest fighter, a defender, strikes first; under the int order the fight differs.',
        attackers: [
            placed({ element: 1, spd: 20, int: 90, col: 2, row: 1 }),
            placed({ element: 2, spd: 35, col: 1, row: 1 }),
            placed({ element: 3, spd: 30, col: 2, row: 0 }),
        ],
        defenders: [
            placed({ element: 4, spd: 95, int: 10, col: 2, row: 1 }),
            placed({ element: 5, spd: 25, col: 1, row: 1 }),
            placed({ element: 0, spd: 28, col: 2, row: 2 }),
        ],
        pins: (o, seed, c) => o.log[0]?.side === 1 && o.log[0]?.actor === 0 && !sameTeamLog(o, team(c, seed, DEFAULT_TEAM_CONFIG)),
    },
    {
        name: 'range-from-dna-reaches-past-the-front',
        note: 'Range gene 95 makes the attacker\'s slot 0 Ranged, so a physical strike can land past the front line as a long shot. Read as Melee instead, the fight differs.',
        attackers: [
            placed({ element: 0, atk: 90, int: 5, range: 95, spd: 70, col: 1, row: 1 }),
            placed({ element: 1, range: 10, col: 2, row: 1 }),
            placed({ element: 2, range: 10, col: 2, row: 0 }),
        ],
        defenders: [
            placed({ element: 3, hp: 20, col: 0, row: 1 }),
            placed({ element: 4, col: 2, row: 1, def: 80 }),
            placed({ element: 5, col: 2, row: 2, def: 80 }),
        ],
        pins: (o, seed, c) =>
            o.log.some((s) => s.side === 0 && s.actor === 0 && s.longShot) &&
            !sameTeamLog(o, team(c, seed, SPEED_ORDER, (f, side, slot) => (side === 0 && slot === 0 ? { ...f, range: 'melee' } : f))),
    },
    {
        name: 'temperament-from-dna-suits-the-tactic',
        note: 'Temperament gene 0 is Brave, which suits Focus: the strike is boosted. With no temperament the fight differs.',
        attackers: [
            placed({ element: 2, temperament: 0, atk: 70, col: 2, row: 1, tactic: 'focus', spd: 60 }),
            placed({ element: 2, temperament: 3, col: 1, row: 1, tactic: 'breaker' }),
            placed({ element: 2, temperament: 3, col: 2, row: 2, tactic: 'hunter' }),
        ],
        defenders: [
            placed({ element: 2, col: 2, row: 1 }),
            placed({ element: 2, col: 1, row: 1 }),
            placed({ element: 2, col: 2, row: 0 }),
        ],
        pins: (o, seed, c) =>
            o.log.some((s) => s.side === 0 && s.actor === 0 && s.temperament) &&
            !sameTeamLog(o, team(c, seed, SPEED_ORDER, (f, side, slot) => (side === 0 && slot === 0 ? { ...f, temperament: 'none' } : f))),
    },
    {
        name: 'full-attributes-squads',
        note: 'Trained genes, Bond, Potential, equipment, skills, all three ranges and temperaments from DNA, and the speed order.',
        attackers: [
            placed({ element: 4, hp: 62, atk: 41, def: 55, int: 78, mdef: 47, spd: 85, range: 95, potential: 70, temperament: 1, level: 33, skill: SKILL_CUNNING, col: 1, row: 0, tactic: 'breaker', trained: { int: 20, spd: 14 }, bond: 300 }),
            placed({ element: 2, hp: 55, atk: 50, def: 40, int: 70, mdef: 45, spd: 72, range: 75, potential: 40, temperament: 2, level: 31, skill: SKILL_SWIFT, col: 1, row: 1, tactic: 'hunter', trained: { atk: 30 }, bond: 90 }),
            placed({ element: 0, hp: 60, atk: 80, def: 50, int: 35, mdef: 40, spd: 57, range: 30, potential: 99, temperament: 0, level: 32, skill: SKILL_FURY, col: 2, row: 1, tactic: 'focus', trained: { hp: 19, atk: 19 }, bond: 1000, bonus: { hp: 30, atk: 22, def: 10, int: 0, mdef: 0 } }),
        ],
        defenders: [
            placed({ element: 5, hp: 80, atk: 52, def: 64, int: 72, mdef: 75, spd: 67, range: 92, potential: 10, temperament: 1, level: 34, skill: SKILL_SAGE, col: 1, row: 1, tactic: 'breaker', trained: { int: 27 }, bond: 0 }),
            placed({ element: 1, hp: 70, atk: 45, def: 75, int: 50, mdef: 55, spd: 48, range: 5, potential: 60, temperament: 2, level: 32, skill: SKILL_SHELL, col: 2, row: 1, tactic: 'hunter', trained: { def: 24, hp: 20 }, bond: 777 }),
            placed({ element: 3, hp: 90, atk: 55, def: 60, int: 30, mdef: 50, spd: 37, range: 64, potential: 55, temperament: 3, level: 30, skill: SKILL_TANK, col: 2, row: 0, tactic: 'bodyguard', trained: { hp: 9, def: 30 }, bond: 12, bonus: { hp: 45, atk: 0, def: 16, int: 0, mdef: 6 } }),
        ],
        pins: (o) => o.result.rounds > 3 && o.log.length > 12 && o.log.some((s) => s.temperament) && o.log.some((s) => s.longShot),
    },
];

const TEAM_LOG_COLUMNS = [
    'round', 'side', 'actor', 'target', 'victim', 'isMagic', 'crit', 'damage', 'elementMult', 'combo',
    'longShot', 'furyTriggered', 'temperament', 'exposed', 'guarded', 'secondChance', 'knockedOut',
    'heal', 'healed', 'victimHpAfter',
] as const;
const teamRow = (s: TeamStrikeLogEntry): number[] => [
    s.round, s.side, s.actor, s.target, s.victim, b01(s.isMagic), b01(s.crit), Number(s.damage), s.elementMult, s.combo,
    b01(s.longShot), b01(s.furyTriggered), b01(s.temperament), b01(s.exposed), b01(s.guarded), b01(s.secondChance), b01(s.knockedOut),
    Number(s.heal), s.healed ?? -1, Number(s.victimHpAfter),
];

// ─── search ────────────────────────────────────────────────────────────────────────────────

const MAX_SEARCH = 20000n;
function firstSeed<T>(run: (seed: bigint) => T, pins: (o: T, seed: bigint) => boolean, name: string): { seed: bigint; outcome: T } {
    for (let seed = 1n; seed <= MAX_SEARCH; seed++) {
        const outcome = run(seed);
        if (pins(outcome, seed)) return { seed, outcome };
    }
    throw new Error(`${name}: its rule never fires`);
}

const duels = DUELS.map((c) => {
    const { seed, outcome } = firstSeed((s) => duel(c.attacker, c.defender, s), (o, s) => c.pins(o, s, c), c.name);
    return {
        name: c.name,
        note: c.note,
        seed: seed.toString(),
        attacker: petJson(c.attacker),
        defender: petJson(c.defender),
        expected: { ...outcome.result, startHp1: Number(outcome.startHp1), startHp2: Number(outcome.startHp2), log: outcome.log.map(duelRow) },
    };
});

const teams = TEAMS.map((c) => {
    const { seed, outcome } = firstSeed((s) => team(c, s), (o, s) => c.pins(o, s, c), c.name);
    return {
        name: c.name,
        note: c.note,
        seed: seed.toString(),
        attackers: c.attackers.map(placedJson),
        defenders: c.defenders.map(placedJson),
        expected: {
            ...outcome.result,
            startHp: outcome.startHp.map((side) => side.map(Number)),
            finalHp: outcome.finalHp.map((side) => side.map(Number)),
            log: outcome.log.map(teamRow),
        },
    };
});

// ─── stats table ───────────────────────────────────────────────────────────────────────────

interface StatSpec {
    name: string;
    note: string;
    dna: bigint;
    level: number;
    trained?: Partial<GeneSet>;
    bond?: number;
    attributes?: AttributesConfig;
}

/** DNA whose six stat genes total `total`, spread over HP to MDEF and SPD as evenly as possible. */
function dnaWithTotal(total: number, extra: Pairs = {}): bigint {
    const base = Math.floor(total / 6);
    let rest = total - base * 6;
    const g = () => base + (rest-- > 0 ? 1 : 0);
    return dnaOf({ hp: g(), atk: g(), def: g(), int: g(), mdef: g(), spd: g(), ...extra });
}

const STAT_CASES: StatSpec[] = [
    {
        name: 'worked-example',
        note: 'The spec\'s worked example: every number in it, asserted again here.',
        dna: 398173550000187130456207n,
        level: 21,
        trained: { hp: 3, atk: 12, def: 0, int: 6, mdef: 0, spd: 9 },
        bond: 430,
    },
    { name: 'all-genes-99', note: 'Every stat gene at 99 from birth: total 594, tier 7.', dna: dnaOf({ hp: 99, atk: 99, def: 99, int: 99, mdef: 99, spd: 99 }), level: 50 },
    { name: 'trained-to-exactly-99', note: 'Birth 90 plus 9 trained reaches geneMax exactly, which is allowed.', dna: dnaOf({ atk: 90 }), level: 10, trained: { atk: 9 } },
    { name: 'total-297', note: 'One below the first cut: tier 1.', dna: dnaWithTotal(297), level: 20 },
    { name: 'total-298', note: 'Exactly the first cut: tier 2.', dna: dnaWithTotal(298), level: 20 },
    { name: 'total-346', note: 'One below the second cut: tier 2.', dna: dnaWithTotal(346), level: 20 },
    { name: 'total-347', note: 'Exactly the second cut: tier 3.', dna: dnaWithTotal(347), level: 20 },
    { name: 'total-389-390', note: 'Trained points carry a total of 389 to 390: tier 4.', dna: dnaWithTotal(389), level: 2, trained: { spd: 1 } },
    { name: 'total-429', note: 'One below the fourth cut: tier 4.', dna: dnaWithTotal(429), level: 20 },
    { name: 'total-430', note: 'Exactly the fourth cut: tier 5.', dna: dnaWithTotal(430), level: 20 },
    { name: 'total-459', note: 'Exactly the fifth cut: tier 6.', dna: dnaWithTotal(459), level: 20 },
    { name: 'total-491', note: 'One below the last cut: tier 6.', dna: dnaWithTotal(491), level: 20 },
    { name: 'total-492', note: 'Exactly the last cut: tier 7.', dna: dnaWithTotal(492), level: 20 },
    { name: 'bond-19', note: 'Bond 19 is still 0 permille.', dna: dnaOf({}), level: 20, bond: 19 },
    { name: 'bond-20', note: 'Bond 20 is the first permille.', dna: dnaOf({}), level: 20, bond: 20 },
    { name: 'bond-999', note: 'Bond 999 is 49 permille.', dna: dnaOf({}), level: 20, bond: 999 },
    { name: 'bond-1000', note: 'Bond 1000 is the full 50 permille.', dna: dnaOf({}), level: 20, bond: 1000 },
    { name: 'level-1', note: 'Level 1: growth still scales the one level.', dna: dnaOf({ potential: 99 }), level: 1 },
    { name: 'level-100', note: 'Level 100 at Potential 99: the largest level share.', dna: dnaOf({ potential: 99 }), level: 100 },
    { name: 'potential-0', note: 'Potential 0: growth 90.', dna: dnaOf({ potential: 0 }), level: 60 },
    { name: 'potential-49', note: 'Potential 49: growth 99.', dna: dnaOf({ potential: 49 }), level: 60 },
    { name: 'potential-50', note: 'Potential 50: growth 100, the neutral value.', dna: dnaOf({ potential: 50 }), level: 60 },
    { name: 'potential-51', note: 'Potential 51: growth still 100.', dna: dnaOf({ potential: 51 }), level: 60 },
    { name: 'potential-99', note: 'Potential 99: growth 110.', dna: dnaOf({ potential: 99 }), level: 60 },
    { name: 'range-59', note: 'Range gene 59: Melee.', dna: dnaOf({ range: 59 }), level: 5 },
    { name: 'range-60', note: 'Range gene 60: Reach.', dna: dnaOf({ range: 60 }), level: 5 },
    { name: 'range-89', note: 'Range gene 89: Reach.', dna: dnaOf({ range: 89 }), level: 5 },
    { name: 'range-90', note: 'Range gene 90: Ranged.', dna: dnaOf({ range: 90 }), level: 5 },
    { name: 'temperament-0-brave', note: 'Temperament gene 0: Brave.', dna: dnaOf({ temperament: 0 }), level: 5 },
    { name: 'temperament-6-clever', note: 'Temperament gene 6: 6 % 5 = 1, Clever.', dna: dnaOf({ temperament: 6 }), level: 5 },
    { name: 'temperament-12-wild', note: 'Temperament gene 12: Wild.', dna: dnaOf({ temperament: 12 }), level: 5 },
    { name: 'temperament-98-steady', note: 'Temperament gene 98: Steady.', dna: dnaOf({ temperament: 98 }), level: 5 },
    { name: 'temperament-99-loyal', note: 'Temperament gene 99: 99 % 5 = 4, Loyal, so a battle adds 2 Bond.', dna: dnaOf({ temperament: 99 }), level: 5, bond: 7 },
    {
        name: 'sixteen-bit-truncation',
        note: 'A tuned ruleset with bondMaxPermille 60000 at Bond 1000 pushes m past 61000, so every stat is far above normal and HP passes 65535 and wraps, exactly as extract truncates.',
        dna: dnaOf({ hp: 99, potential: 99 }),
        level: 100,
        bond: 1000,
        attributes: { ...ATTR, bondMaxPermille: 60000 },
    },
    {
        name: 'tuned-ruleset',
        note: 'Every Attributes 2.0 value moved off its default, so each one provably reaches the stats.',
        dna: dnaOf({ hp: 70, atk: 66, def: 50, int: 41, mdef: 60, spd: 75, range: 70, potential: 30, temperament: 4 }),
        level: 44,
        trained: { atk: 20, spd: 10 },
        bond: 600,
        attributes: { tierCuts: [250, 300, 350, 400, 450, 500], genePointsPerLevel: 4, geneMax: 120, bondMax: 2000, bondStep: 3, bondLoyalStep: 5, bondMaxPermille: 80, potentialMin: 80, potentialSpan: 40, reachMin: 50, rangedMin: 80 },
    },
];

const stats = STAT_CASES.map((c) => {
    const config = c.attributes ?? ATTR;
    const p = { dna: c.dna, level: c.level, trained: trainedOf(c.trained), bond: c.bond ?? 0 };
    assertAttributesPet(p, config, c.name);
    const r = resolveAttributes(p, config);
    const loyal = (c.dna / 10n ** 22n) % 5n === 4n;
    return {
        name: c.name,
        note: c.note,
        dna: c.dna.toString(),
        level: c.level,
        trained: p.trained,
        bond: p.bond,
        ...(c.attributes && { attributes: c.attributes }),
        expected: {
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
            bondAfter: Math.min(config.bondMax, p.bond + (loyal ? config.bondLoyalStep : config.bondStep)),
        },
    };
});

// The worked example really is the spec's, number for number.
const worked = stats[0]?.expected;
if (
    !worked ||
    worked.total !== 311 || worked.tier !== 2 || worked.multiplier !== 1071 || worked.growth !== 106 || worked.lvHp !== 133 || worked.lv !== 44 ||
    worked.hp !== 528 || worked.atk !== 118 || worked.def !== 89 || worked.int !== 140 || worked.mdef !== 77 || worked.spd !== 126 ||
    worked.element !== 1 || worked.range !== 'reach' || worked.temperament !== 'loyal' || worked.bondAfter !== 432
) {
    throw new Error(`worked example drifted from the spec: ${JSON.stringify(worked)}`);
}

const invalid = [
    { name: 'gene-above-gene-max', note: 'Birth 95 plus 5 trained is 100, above geneMax 99.', dna: dnaOf({ atk: 95 }).toString(), rarity: 1, level: 10, trained: trainedOf({ atk: 5 }), bond: 0 },
    { name: 'more-points-than-earned', note: 'Level 4 earns 9 points; 10 are spent.', dna: dnaOf({}).toString(), rarity: 1, level: 4, trained: trainedOf({ hp: 5, spd: 5 }), bond: 0 },
    { name: 'points-at-level-1', note: 'Level 1 earns no points at all.', dna: dnaOf({}).toString(), rarity: 1, level: 1, trained: trainedOf({ def: 1 }), bond: 0 },
    { name: 'bond-above-bond-max', note: 'Bond 1001 is above bondMax 1000.', dna: dnaOf({}).toString(), rarity: 1, level: 10, trained: NONE, bond: 1001 },
    { name: 'rarity-0', note: 'Rarity 0 is outside 1 to 7.', dna: dnaOf({}).toString(), rarity: 0, level: 10, trained: NONE, bond: 0 },
    { name: 'rarity-8', note: 'Rarity 8 is outside 1 to 7.', dna: dnaOf({}).toString(), rarity: 8, level: 10, trained: NONE, bond: 0 },
];
for (const c of invalid) {
    let refused = c.rarity < 1 || c.rarity > 7;
    try {
        assertAttributesPet({ dna: BigInt(c.dna), level: c.level, trained: c.trained, bond: c.bond }, ATTR, c.name);
    } catch {
        refused = true;
    }
    if (!refused) throw new Error(`${c.name} was not refused`);
}

const bond = [
    { name: 'plain-step', dna: dnaOf({ temperament: 1 }).toString(), bond: 0, expected: 1 },
    { name: 'loyal-step', dna: dnaOf({ temperament: 4 }).toString(), bond: 0, expected: 2 },
    { name: 'loyal-at-999-caps', dna: dnaOf({ temperament: 39 }).toString(), bond: 999, expected: 1000 },
    { name: 'plain-at-999', dna: dnaOf({ temperament: 2 }).toString(), bond: 999, expected: 1000 },
    { name: 'already-at-the-cap', dna: dnaOf({ temperament: 1 }).toString(), bond: 1000, expected: 1000 },
];

// ─── reductions to battle.json ─────────────────────────────────────────────────────────────

interface BattleCase {
    name: string;
    dna1: string;
    rarity1: number;
    level1: number;
    skill1: number;
    dna2: string;
    rarity2: number;
    level2: number;
    skill2: number;
    seed: string;
    expected: { firstWins: boolean; rounds: number; winnerHpRemaining: number };
}
const battleJson = JSON.parse(readFileSync(join(process.cwd(), '../contracts/test-vectors/battle.json'), 'utf8')) as {
    cases: BattleCase[];
};

/** A battle.json pet as a layout 4 pet: pairs 0 to 7 kept, SPD gene `spd`, Range 10, Potential 50, Temperament 1. */
const lift = (dna: bigint, spd: number) => (dna % 10n ** 16n) + BigInt(spd) * 10n ** 16n + 10n * 10n ** 18n + 50n * 10n ** 20n + 1n * 10n ** 22n;

const reductions = battleJson.cases.flatMap((c) => {
    const dna1 = BigInt(c.dna1);
    const dna2 = BigInt(c.dna2);
    for (let s1 = 0; s1 <= 99; s1++) {
        for (let s2 = 0; s2 <= 99; s2++) {
            const a: L4Pet = { dna: lift(dna1, s1), rarity: c.rarity1, level: c.level1, skill: c.skill1, trained: NONE, bond: 0, bonus: NO_BONUS };
            const b: L4Pet = { dna: lift(dna2, s2), rarity: c.rarity2, level: c.level2, skill: c.skill2, trained: NONE, bond: 0, bonus: NO_BONUS };
            if (birthTier(a.dna) !== c.rarity1 || birthTier(b.dna) !== c.rarity2) continue;
            if (resolveAttributes(a, ATTR).spd !== resolveAttributes(b, ATTR).spd) continue;
            const legacy = simulate(dna1, c.rarity1, c.level1, c.skill1, dna2, c.rarity2, c.level2, c.skill2, BigInt(c.seed));
            const l4 = duel(a, b, BigInt(c.seed));
            if (!sameDuelLog(legacy, l4) || l4.result.firstWins !== c.expected.firstWins || l4.result.rounds !== c.expected.rounds || l4.result.winnerHpRemaining !== c.expected.winnerHpRemaining) {
                throw new Error(`${c.name}: a reduced layout 4 duel did not reproduce battle.json`);
            }
            return [{
                name: c.name,
                note: `battle.json's ${c.name} as layout 4 pets: SPD genes ${s1} and ${s2} put each birth total in battle.json's rarity and give equal SPD.`,
                seed: c.seed,
                attacker: petJson(a),
                defender: petJson(b),
                expected: { ...c.expected, log: l4.log.map(duelRow) },
            }];
        }
    }
    return [];
});
if (reductions.length < 3) throw new Error(`only ${reductions.length} battle.json cases reduce; expected at least 3`);

// A battle.json pet cannot fight as a layout 4 pet directly: its 16-digit DNA reads as
// Potential 0 and SPD gene 0, and its rarity is arbitrary against its gene total. So each row
// is rebuilt (Potential 50, no training, no Bond, the SPD gene chosen to make the gene tier the
// rarity and the two SPDs equal), and only rows where such a construction exists are used.
const reproduced = new Set(reductions.map((r) => r.name));
const reductionCoverage = {
    reproduced: battleJson.cases.filter((c) => reproduced.has(c.name)).map((c) => c.name),
    notReproduced: battleJson.cases
        .filter((c) => !reproduced.has(c.name))
        .map((c) => ({ name: c.name, reason: 'no SPD genes make both gene tiers equal battle.json\'s rarities with equal SPD' })),
};

const attributesDoc = {
    description:
        'Attributes 2.0 golden vectors (docs/battle-protocol.md §F, "Attributes 2.0: ruleset layout 4"). Generated by protocol/scripts/gen-attribute-vectors.ts, whose header documents every section; never regenerate to make a failing port pass. dna and seed are decimal strings; every other value is a JSON number. A case without its own attributes uses the top-level ones.',
    attributes: ATTR,
    skillConfig: DEFAULT_SKILL_CONFIG,
    teamConfig: SPEED_ORDER,
    logColumns: DUEL_LOG_COLUMNS,
    teamLogColumns: TEAM_LOG_COLUMNS,
    stats,
    invalid,
    bond,
    duels,
    teams,
    reductionCoverage,
    reductions,
};

// ─── protocol-attributes.json ──────────────────────────────────────────────────────────────

const DOMAIN = { chainId: 'eip155:84532', deploymentId: 'base-sepolia-v3' } as const;
const ATTACKER_OWNER = '0xabcdef0123456789abcdef0123456789abcdef01';
const DEFENDER_OWNER = '0x2222222222222222222222222222222222222222';
const QUICKNET = '0x52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
// From protocol/tests/fixtures/drand.json, fetched from the live network, as the other generators use it.
const BEACON = {
    chainHash: QUICKNET,
    round: 1000,
    signature: '0xb44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39',
    randomness: '0xfe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd',
} as const;
const BEACON_PUBLISHED_AT = 1692806367;

const SWORD: EquipEntry = { slot: 0, itemType: 3n, hp: 0, atk: 22, def: 0, int: 0, mdef: 0 };
const ARMOUR: EquipEntry = { slot: 1, itemType: 7n, hp: 45, atk: 0, def: 16, int: 0, mdef: 6 };

/** The layout 4 defaults with a catalog declaring the two items the vector pets wear. */
const RULESET: Ruleset = {
    ...ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    itemCatalog: [
        { itemType: 3n, slot: 0, hp: 0, atk: 22, def: 0, int: 0, mdef: 0 },
        { itemType: 7n, slot: 1, hp: 45, atk: 0, def: 16, int: 0, mdef: 6 },
    ],
};
const TUNED: Ruleset = {
    ...RULESET,
    version: 4,
    teamConfig: { turnOrder: 'speed', comboStepPct: 12, exposePct: 125, auraPct: 108, tailwindBps: 150, longShotPct: 80, temperamentPct: 104 },
    attributes: { tierCuts: [250, 300, 350, 400, 450, 500], genePointsPerLevel: 4, geneMax: 120, bondMax: 2000, bondStep: 3, bondLoyalStep: 5, bondMaxPermille: 80, potentialMin: 80, potentialSpan: 40, reachMin: 50, rangedMin: 80 },
};
const RULESET_HASH = hashRuleset(RULESET);
const PARAMS = { maxLevel: RULESET.maxLevel, attributes: DEFAULT_ATTRIBUTES_CONFIG };

function snapshotPet(petId: bigint, owner: string, spec: PetSpec, extra: Partial<PetSnapshot> = {}): PetSnapshot {
    const p = pet(spec);
    return {
        petId, owner, dna: p.dna, rarity: p.rarity, level: p.level, skill: p.skill, xp: 40, lastOpponentId: 0n, streak: 0,
        readyAt: 1692800000, sourceVersion: 1692800100n, trained: p.trained, bond: p.bond, ...extra,
    };
}

const DUEL_SNAPSHOT: BattleSnapshot = {
    domain: DOMAIN,
    attacker: snapshotPet(41n, ATTACKER_OWNER, { element: 4, hp: 62, atk: 71, def: 48, int: 66, mdef: 51, spd: 77, potential: 88, temperament: 39, level: 41, skill: SKILL_FURY, trained: { atk: 28, spd: 20, hp: 30 }, bond: 512 }, { equipment: [SWORD] }),
    defender: snapshotPet(42n, DEFENDER_OWNER, { element: 5, hp: 80, atk: 52, def: 64, int: 72, mdef: 75, spd: 58, potential: 21, temperament: 7, level: 44, skill: SKILL_SAGE, trained: { int: 27, mdef: 24 }, bond: 133 }, { lastOpponentId: 41n, streak: 1, equipment: [ARMOUR] }),
    takenAt: BEACON_PUBLISHED_AT - 6,
    schemaVersion: 4,
};

const TEAM_SNAPSHOT: TeamBattleSnapshot = {
    domain: DOMAIN,
    attackers: [
        { pet: snapshotPet(51n, ATTACKER_OWNER, { element: 4, int: 78, spd: 85, range: 95, potential: 70, temperament: 1, level: 33, skill: SKILL_CUNNING, trained: { int: 20, spd: 14 }, bond: 300 }), col: 1, row: 0, tactic: 'breaker' },
        { pet: snapshotPet(52n, ATTACKER_OWNER, { element: 2, int: 70, spd: 72, range: 75, potential: 40, temperament: 2, level: 31, skill: SKILL_SWIFT, trained: { atk: 30 }, bond: 90 }), col: 1, row: 1, tactic: 'hunter' },
        { pet: snapshotPet(53n, ATTACKER_OWNER, { element: 0, atk: 80, spd: 57, range: 30, potential: 99, temperament: 0, level: 32, skill: SKILL_FURY, trained: { hp: 19, atk: 19 }, bond: 1000 }, { equipment: [SWORD] }), col: 2, row: 1, tactic: 'focus' },
    ],
    roster: [
        { pet: snapshotPet(61n, DEFENDER_OWNER, { element: 5, int: 72, mdef: 75, spd: 67, range: 92, potential: 10, temperament: 1, level: 34, skill: SKILL_SAGE, trained: { int: 27 }, bond: 0 }), col: 1, row: 1, tactic: 'breaker' },
        { pet: snapshotPet(62n, DEFENDER_OWNER, { element: 1, def: 75, spd: 48, range: 5, potential: 60, temperament: 2, level: 32, skill: SKILL_SHELL, trained: { def: 24, hp: 20 }, bond: 777 }), col: 2, row: 1, tactic: 'hunter' },
        { pet: snapshotPet(63n, DEFENDER_OWNER, { element: 3, hp: 90, spd: 37, range: 64, potential: 55, temperament: 3, level: 30, skill: SKILL_TANK, trained: { hp: 9, def: 30 }, bond: 12 }, { equipment: [ARMOUR] }), col: 2, row: 0, tactic: 'bodyguard' },
    ],
    takenAt: BEACON_PUBLISHED_AT - 6,
    schemaVersion: 5,
};

const INTENT: BattleIntent = {
    domain: DOMAIN, attackerOwner: ATTACKER_OWNER, attackerPetId: 41n, defenderOwner: DEFENDER_OWNER, defenderPetId: 42n,
    challengeId: null, clientNonce: '01hq8z0000000000000001', rulesetHash: RULESET_HASH, expiresAt: 1692806661,
};
const AUTHORIZATION: DefenseAuthorization = {
    domain: DOMAIN, defenderOwner: DEFENDER_OWNER, scope: { kind: 'pets', petIds: [42n] }, rulesetHash: RULESET_HASH,
    minLevel: 1, maxLevel: 100, maxBattlesPerDay: 5, notBefore: 1692700000, expiresAt: 1695300000, revocationNonce: 0,
};
const PLAN: DefensePlan = {
    domain: DOMAIN, defenderOwner: DEFENDER_OWNER,
    roster: TEAM_SNAPSHOT.roster.map((m) => ({ petId: m.pet.petId, col: m.col, row: m.row, tactic: m.tactic })),
    rulesetHash: RULESET_HASH, minLevel: 1, maxLevel: 100, maxBattlesPerDay: 5, notBefore: 1692700000, expiresAt: 1695300000,
    revocationNonce: 0, schemaVersion: 2, salt: `0x${'33'.repeat(32)}`,
};
const TEAM_INTENT: TeamBattleIntent = {
    domain: DOMAIN, attackerOwner: ATTACKER_OWNER,
    attackers: TEAM_SNAPSHOT.attackers.map((m) => ({ petId: m.pet.petId, col: m.col, row: m.row, tactic: m.tactic })),
    defenderOwner: DEFENDER_OWNER, defensePlanHash: hashDefensePlan(PLAN), challengeId: null, clientNonce: '01hq8z0000000000000002',
    rulesetHash: RULESET_HASH, expiresAt: 1692806661,
};

function duelReceipt(battleId: string, sequence: number, previous: Hex | null, attackerLink: Hex | null, defenderLink: Hex | null): BattleReceipt {
    const seed = deriveBattleSeed({ domain: DOMAIN, drandRandomness: BEACON.randomness, battleId, snapshotHash: hashBattleSnapshot(DUEL_SNAPSHOT), rulesetHash: RULESET_HASH }).hex;
    const outcome = replayDuelBattle(DUEL_SNAPSHOT, seed, RULESET);
    return {
        schemaVersion: 3,
        domain: DOMAIN,
        battleId,
        intentHash: hashBattleIntent(INTENT),
        commitmentHash: `0x${'22'.repeat(32)}`,
        defenseAuthorizationHash: hashDefenseAuthorization(AUTHORIZATION),
        snapshot: DUEL_SNAPSHOT,
        beacon: BEACON,
        seed,
        rulesetVersion: RULESET.version,
        rulesetHash: RULESET_HASH,
        result: { attackerWon: outcome.result.firstWins, rounds: outcome.result.rounds, winnerHpRemaining: outcome.result.winnerHpRemaining },
        combatLogHash: hashCombatLog(outcome),
        progression: computeProgression(DUEL_SNAPSHOT, outcome.result.firstWins, PARAMS),
        sequence,
        previousReceiptHash: previous,
        attackerPreviousReceiptHash: attackerLink,
        defenderPreviousReceiptHash: defenderLink,
        createdAt: BEACON_PUBLISHED_AT + 1,
        signingKeyId: 'battle-signer-2026-12',
    };
}

function teamReceipt(battleId: string, sequence: number, previous: Hex | null, links: (Hex | null)[]): TeamBattleReceipt {
    const seed = deriveBattleSeed({ domain: DOMAIN, drandRandomness: BEACON.randomness, battleId, snapshotHash: hashTeamBattleSnapshot(TEAM_SNAPSHOT), rulesetHash: RULESET_HASH }).hex;
    const outcome = replayTeamBattle(TEAM_SNAPSHOT, seed, RULESET);
    return {
        schemaVersion: 4,
        domain: DOMAIN,
        battleId,
        intentHash: hashTeamBattleIntent(TEAM_INTENT),
        commitmentHash: `0x${'44'.repeat(32)}`,
        defensePlanHash: hashDefensePlan(PLAN),
        snapshot: TEAM_SNAPSHOT,
        beacon: BEACON,
        seed,
        rulesetVersion: RULESET.version,
        rulesetHash: RULESET_HASH,
        result: { attackerWon: outcome.result.attackerWins, rounds: outcome.result.rounds, winnerHpRemaining: outcome.result.winnerHpRemaining },
        combatLogHash: hashTeamCombatLog(outcome),
        progression: computeTeamProgression(TEAM_SNAPSHOT, outcome.result.attackerWins, PARAMS),
        sequence,
        previousReceiptHash: previous,
        fighterPreviousReceiptHashes: links,
        createdAt: BEACON_PUBLISHED_AT + 1,
        signingKeyId: 'battle-signer-2026-12',
    };
}

const FIRST_DUEL = duelReceipt('btl_attr_01', 1, null, null, null);
const LINKED_DUEL = duelReceipt('btl_attr_02', 2, hashBattleReceipt(FIRST_DUEL), hashBattleReceipt(FIRST_DUEL), hashBattleReceipt(FIRST_DUEL));
const FIRST_TEAM = teamReceipt('btl_attr_team_01', 3, hashBattleReceipt(LINKED_DUEL), [null, null, null, null, null, null]);

const COMMITMENT: BattleCommitment = {
    domain: DOMAIN, battleId: 'btl_attr_01', intentHash: hashBattleIntent(INTENT), defenseAuthorizationHash: hashDefenseAuthorization(AUTHORIZATION),
    snapshot: DUEL_SNAPSHOT, rulesetVersion: RULESET.version, rulesetHash: RULESET_HASH, drandChainHash: QUICKNET, drandRound: 1000,
    acceptedAt: BEACON_PUBLISHED_AT - 6, previousCommitmentHash: null, signingKeyId: 'battle-signer-2026-12',
};

/** JSON with bigints as decimal strings: the wire form the backend serves. */
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value, big));

const protocolDoc = {
    description:
        'Attributes 2.0 protocol vectors (docs/battle-protocol.md §F, "Attributes 2.0"). Generated by protocol/scripts/gen-attribute-vectors.ts. Each object is stored whole in its JSON wire form (bigints as decimal strings) beside the hash it must encode to. Receipts are coherent: a real quicknet beacon, the seed derived from the receipt inputs, the fight replayed under ruleset layout 4, progression and Bond recomputed. Never edit an expectation to match new output.',
    rulesets: [
        { name: 'attributes-source-default', note: 'ATTRIBUTES_SOURCE_DEFAULT_RULESET: layout 4, the speed order, the launch Attributes 2.0 values and an empty catalog.', bundle: serializeRuleset(ATTRIBUTES_SOURCE_DEFAULT_RULESET), expectedRulesetHash: hashRuleset(ATTRIBUTES_SOURCE_DEFAULT_RULESET) },
        { name: 'attributes-geared', note: 'The layout 4 defaults plus a catalog declaring the two items the vector pets wear. Every other object in this file is bound to it.', bundle: serializeRuleset(RULESET), expectedRulesetHash: RULESET_HASH },
        { name: 'attributes-tuned', note: 'Every team and Attributes 2.0 value moved off its default, so each field provably reaches the hash.', bundle: serializeRuleset(TUNED), expectedRulesetHash: hashRuleset(TUNED) },
    ],
    duelSnapshots: [{ name: 'two-trained-pets-geared', note: 'Snapshot 4: 24-digit DNA, trained points, Bond and one item each.', snapshot: wire(DUEL_SNAPSHOT), expectedSnapshotHash: hashBattleSnapshot(DUEL_SNAPSHOT) }],
    teamSnapshots: [{ name: 'six-trained-pets', note: 'Snapshot 5: six layout 4 pets, two geared.', snapshot: wire(TEAM_SNAPSHOT), expectedSnapshotHash: hashTeamBattleSnapshot(TEAM_SNAPSHOT) }],
    commitments: [{ name: 'commitment-over-snapshot-4', note: 'The commitment layout is unchanged; its snapshot hash is a version 4 snapshot\'s.', commitment: wire(COMMITMENT), expectedCommitmentHash: hashBattleCommitment(COMMITMENT) }],
    duelReceipts: [
        { name: 'first-duel-receipt-3', note: 'Receipt 3, sequence 1: each pet\'s progression carries its new Bond.', receipt: wire(FIRST_DUEL), expectedReceiptHash: hashBattleReceipt(FIRST_DUEL) },
        { name: 'linked-duel-receipt-3', note: 'Receipt 3, sequence 2, linked to the first under the key and for both pets.', receipt: wire(LINKED_DUEL), expectedReceiptHash: hashBattleReceipt(LINKED_DUEL) },
    ],
    teamReceipts: [{ name: 'first-team-receipt-4', note: 'Receipt 4: six fighters, each leaving with its new Bond.', receipt: wire(FIRST_TEAM), expectedReceiptHash: hashTeamBattleReceipt(FIRST_TEAM) }],
};

const root = join(process.cwd(), '../contracts/test-vectors');
writeFileSync(join(root, 'attributes.json'), `${JSON.stringify(attributesDoc, null, 2)}\n`);
writeFileSync(join(root, 'protocol-attributes.json'), `${JSON.stringify(protocolDoc, null, 2)}\n`);
console.log(`wrote attributes.json: ${stats.length} stats, ${invalid.length} invalid, ${bond.length} bond, ${duels.length} duels, ${teams.length} teams, ${reductions.length} reductions`);
console.log(`wrote protocol-attributes.json: duel receipt ${hashBattleReceipt(FIRST_DUEL)} result ${JSON.stringify(FIRST_DUEL.result)}`);
