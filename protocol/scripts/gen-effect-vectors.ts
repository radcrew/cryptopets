/**
 * Writes contracts/test-vectors/effects.json: ruleset layout 5, the Pulse Armory's item effects
 * (docs/battle-protocol.md §F, "Item effects: ruleset layout 5").
 *
 * Run with `pnpm --filter @cryptopets/protocol vectors:effects`. Like the other generators, the
 * expected values come from this package's engine, and indexer-go is held to them: a Go failure
 * means one of the two drifted from the specification, so read the spec and fix the port. This
 * script exists to add cases. It writes this one file only.
 *
 * Every case pins its rule: its seed is the first at which the effect shows in the log (its event
 * or flag) and the fight differs from the same fight with the item taken off, so a case cannot
 * pass by not exercising what it names.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    BONUS_KINDS,
    DEFAULT_ATTRIBUTES_CONFIG,
    DEFAULT_EFFECT_CONFIG,
    DEFAULT_SKILL_CONFIG,
    EFFECT_KINDS,
    EFFECTS_TEAM_CONFIG,
    type EffectConfig,
    type EffectEvent,
    type EffectFighter,
    type EffectsOutcome,
    EVENT_FLAGS,
    EVENT_KINDS,
    type GeneSet,
    hashEffectsCombatLog,
    type ItemEffect,
    NO_BONUS,
    NO_SKILL,
    resolveAttributes,
    simulateEffects,
    SKILL_REBIRTH,
    SKILL_SHELL,
    SKILL_TANK,
    type Tactic,
    tierFor,
    geneTotal,
    birthGenes,
} from '../src';

// ─── pets ──────────────────────────────────────────────────────────────────────────────────

interface Pairs {
    element?: number;
    hp?: number;
    atk?: number;
    def?: number;
    int?: number;
    mdef?: number;
    spd?: number;
    range?: number;
    potential?: number;
    temperament?: number;
}

function dnaOf(p: Pairs): bigint {
    const pairs = [
        p.element ?? 0, p.hp ?? 50, p.atk ?? 50, p.def ?? 50, p.int ?? 50, p.mdef ?? 50, 12, 34,
        p.spd ?? 50, p.range ?? 10, p.potential ?? 50, p.temperament ?? 1,
    ];
    return pairs.reduce((sum, g, i) => sum + BigInt(g) * 100n ** BigInt(i), 0n);
}

const NONE: GeneSet = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };

interface Spec extends Pairs {
    level?: number;
    skill?: number;
    col?: number;
    row?: number;
    tactic?: Tactic;
    effects?: ItemEffect[];
}

interface Pet {
    dna: bigint;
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

function pet(s: Spec): Pet {
    const dna = dnaOf(s);
    return {
        dna,
        rarity: tierFor(geneTotal(birthGenes(dna)), DEFAULT_ATTRIBUTES_CONFIG.tierCuts),
        level: s.level ?? 30,
        skill: s.skill ?? NO_SKILL,
        trained: NONE,
        bond: 0,
        col: s.col ?? 2,
        row: s.row ?? 1,
        tactic: s.tactic ?? 'focus',
        effects: s.effects ?? [],
    };
}

/** One item: an effect kind and its numbers, and optionally a second bonus. */
function item(kind: number, a = 0, b = 0, c = 0, bonusKind = 0, bonus = 0): ItemEffect {
    return { kind, a, b, c, bonusKind, bonus };
}
const bonusOnly = (bonusKind: number, bonus: number) => item(0, 0, 0, 0, bonusKind, bonus);

/** A fighter exactly as the vector tests build one: layout 4 stats, then the items. */
function fighter(p: Pet, duel: boolean): EffectFighter {
    const r = resolveAttributes({ dna: p.dna, level: p.level, trained: p.trained, bond: p.bond }, DEFAULT_ATTRIBUTES_CONFIG);
    return {
        dna: p.dna, rarity: p.rarity, level: p.level, skill: p.skill, bonus: NO_BONUS,
        col: duel ? 2 : p.col, row: duel ? 1 : p.row, tactic: duel ? 'focus' : p.tactic,
        range: r.range, temperament: duel ? 'none' : r.temperament,
        speed: Number(r.spd), attrs: r.attrs, effects: p.effects,
    };
}

// ─── cases ─────────────────────────────────────────────────────────────────────────────────

interface Case {
    name: string;
    note: string;
    mode: 'duel' | 'team';
    attackers: Pet[];
    defenders: Pet[];
    /** The effect shows in this fight's log. */
    shows: (o: EffectsOutcome) => boolean;
    /** Normally the same fight with these fighters' items taken off must differ. With this set it
     *  must be the same instead: the case pins that an item changes nothing where it must not. */
    sameWithout?: boolean;
    /** Which fighters' items to take off for the comparison: side then slot. */
    remove?: [0 | 1, number][];
    /** Effect configuration values this case changes from the file's. */
    config?: Partial<EffectConfig>;
    /** A copy of the case with one rule's number changed; the fight must differ from it. */
    variant?: () => Case;
}

const has = (o: EffectsOutcome, kind: number) => o.log.some((e) => e.kind === kind);
const flagged = (o: EffectsOutcome, flag: number) => o.log.some((e) => (e.flags & flag) !== 0);
const absorbed = (o: EffectsOutcome) => o.log.some((e) => e.absorbed > 0n);
const always = () => true;

const K = EFFECT_KINDS;
const B = BONUS_KINDS;
const EV = EVENT_KINDS;
const FL = EVENT_FLAGS;

/** A duel: an attacker wearing `effects` against a plain defender, or the reverse with `onDefender`. */
function duelCase(name: string, note: string, effects: ItemEffect[], shows: Case['shows'], opts: { onDefender?: boolean; attacker?: Spec; defender?: Spec } = {}): Case {
    const wearer = opts.onDefender ? 1 : 0;
    const a = pet({ element: 1, ...opts.attacker, ...(wearer === 0 ? { effects } : {}) });
    const d = pet({ element: 1, ...opts.defender, ...(wearer === 1 ? { effects } : {}) });
    return { name, note, mode: 'duel', attackers: [a], defenders: [d], shows, remove: [[wearer, 0]] };
}

/** A three-a-side battle on the standard tiles, with per-slot overrides. */
function teamCase(name: string, note: string, attackers: Spec[], defenders: Spec[], shows: Case['shows'], remove: [0 | 1, number][]): Case {
    const tiles = [{ col: 2, row: 0 }, { col: 2, row: 1 }, { col: 1, row: 1 }];
    const side = (list: Spec[]) => tiles.map((t, i) => pet({ element: (i + 2) % 6, ...t, ...(list[i] ?? {}) }));
    return { name, note, mode: 'team', attackers: side(attackers), defenders: side(defenders), shows, remove };
}

const magician: Spec = { int: 95, atk: 10 };
const brawler: Spec = { atk: 95, int: 10 };

const CASES: Case[] = [
    // One case per effect kind.
    duelCase('lifesteal', 'Kind 1: heals a share of the damage dealt, as item healing.', [item(K.lifesteal, 3000, 0)], (o) => has(o, EV.lifesteal), { attacker: brawler }),
    duelCase('lifesteal-magic', 'Kind 1 with b = 1: only magic strikes heal.', [item(K.lifesteal, 3000, 1)], (o) => has(o, EV.lifesteal), { attacker: magician }),
    duelCase('regeneration', 'Kind 2: each round heals a share of the HP lost the round before.', [item(K.regeneration, 3000, 3000)], (o) => has(o, EV.regeneration)),
    duelCase('barrier', 'Kind 3: a starting shield absorbs damage before HP.', [item(K.barrier, 1500)], absorbed, { onDefender: true }),
    duelCase('barrier-renews', 'Kind 3 with b: the shield comes back once below half HP.', [item(K.barrier, 1000, 5000)], (o) => flagged(o, FL.barrierRenewed), { onDefender: true }),
    teamCase('team-barrier', 'Kind 4: every teammate starts behind a shield.', [], [{ effects: [item(K.teamBarrier, 1000)] }], absorbed, [[1, 0]]),
    duelCase('last-stand', 'Kind 5: below its threshold, a shield, and physical strikers burn.', [item(K.lastStand, 2000, 3000, 1000)], (o) => flagged(o, FL.lastStand), { onDefender: true, attacker: brawler }),
    duelCase('burn', 'Kind 6: a hit burns for a share of itself each round for burnRounds.', [item(K.burn, 2000)], (o) => has(o, EV.burn)),
    duelCase('decay', 'Kind 7: every enemy loses a share of its max HP each round.', [item(K.decay, 300)], (o) => has(o, EV.decay)),
    teamCase('blast-front', 'Kind 8, c = 0: the front column loses a share of max HP in round b.', [{ effects: [item(K.blast, 800, 2, 0)] }], [], (o) => has(o, EV.blast), [[0, 0]]),
    teamCase('blast-all', 'Kind 8, c = 1: every enemy loses a share of max HP in round b.', [{ effects: [item(K.blast, 1200, 3, 1)] }], [], (o) => has(o, EV.blast), [[0, 0]]),
    duelCase('thorns', 'Kind 9: physical strikers take a share back as outside damage.', [item(K.thorns, 2500)], (o) => has(o, EV.thorns), { onDefender: true, attacker: brawler }),
    duelCase('spell-mirror', 'Kind 10: casters take a share of their magic damage back.', [item(K.spellMirror, 2500)], (o) => has(o, EV.spellMirror), { onDefender: true, attacker: magician }),
    duelCase('spell-mirror-whole', 'Kind 10 with b = 1: the first magic strike goes back whole.', [item(K.spellMirror, 0, 1)], (o) => has(o, EV.reflect), { onDefender: true, attacker: magician }),
    duelCase('damage-cut', 'Kind 11: hits on the wearer are cut.', [item(K.damageCut, 2000)], always, { onDefender: true }),
    duelCase('magic-ward', 'Kind 12: magic hits on the wearer are cut.', [item(K.magicWard, 2000)], always, { onDefender: true, attacker: magician }),
    duelCase('block', 'Kind 13: a share of the wearer\'s DEF comes off every hit.', [item(K.block, 1500)], always, { onDefender: true }),
    duelCase('block-double', 'Kind 13 with b: a roll blocks double.', [item(K.block, 1500, 5000)], (o) => flagged(o, FL.blockDoubled), { onDefender: true }),
    duelCase('dodge', 'Kind 14: physical strikes on the wearer miss on a roll, and its next strike gains b.', [item(K.dodge, 2500, 2000)], (o) => flagged(o, FL.dodged), { onDefender: true, attacker: brawler }),
    duelCase('true-strike', 'Kind 15: the wearer\'s strikes cannot be dodged, against a dodging defender.', [item(K.trueStrike)], always, { attacker: brawler, defender: { effects: [item(K.dodge, 2500)] } }),
    duelCase('stun', 'Kind 16: a stunned pet loses its next action.', [item(K.stun, 2000)], (o) => has(o, EV.lostTurn)),
    duelCase('stun-silences', 'Kind 16 with c = 1: the stun also silences.', [item(K.stun, 2000, 0, 1)], (o) => flagged(o, FL.stun) && flagged(o, FL.silence), { defender: magician }),
    duelCase('silence', 'Kind 17: a silenced pet strikes physically.', [item(K.silence, 1500, 2)], (o) => flagged(o, FL.silence), { defender: magician }),
    duelCase('fizzle', 'Kind 18: the first enemy magic strike deals nothing.', [item(K.fizzle)], (o) => has(o, EV.fizzle), { onDefender: true, attacker: magician }),
    duelCase('pierce', 'Kind 19: strikes ignore a share of DEF.', [item(K.pierce, 3000, 3000)], always, { defender: { def: 95, mdef: 95 } }),
    duelCase('armour-break', 'Kind 20: hits stack a DEF break on the target.', [item(K.armourBreak, 1000, 3, 500)], (o) => flagged(o, FL.armourBreak), { defender: { def: 95 } }),
    duelCase('crit-power', 'Kind 21: crits hit harder.', [item(K.critPower, 7000)], (o) => flagged(o, FL.crit), { attacker: { int: 95 } }),
    duelCase('execute', 'Kind 22: a bonus on targets below the threshold.', [item(K.execute, 3000, 3000)], (o) => flagged(o, FL.execute)),
    duelCase('execute-sure-crit', 'Kind 22 with c = 1: a sure crit below the threshold.', [item(K.execute, 0, 3000, 1)], (o) => flagged(o, FL.execute)),
    duelCase('heal-cut', 'Kind 23: the target heals less, against a lifestealing defender.', [item(K.healCut, 7500, 2000)], (o) => flagged(o, FL.healCut), { defender: { ...brawler, effects: [item(K.lifesteal, 3000)] } }),
    duelCase('haste', 'Kind 24: Speed raised, so the wearer strikes first.', [item(K.haste, 3000)], always, { attacker: { spd: 40 }, defender: { spd: 48 } }),
    duelCase('extra-strike', 'Kind 25: an extra strike every a-th round.', [item(K.extraStrike, 3, 1000)], (o) => has(o, EV.extraStrike)),
    duelCase('slow', 'Kind 26: hits stack a Speed slow on the target.', [item(K.slow, 1500, 2)], (o) => flagged(o, FL.slow), { attacker: { spd: 45 }, defender: { spd: 50 } }),
    duelCase('slow-all', 'Kind 27: every enemy is slower for b rounds.', [item(K.slowAll, 2000, 0)], always, { attacker: { spd: 45 }, defender: { spd: 50 } }),
    duelCase('stun-guard', 'Kind 28: cannot be stunned in the first a rounds, against a stunning attacker.', [item(K.stunGuard, 3)], always, { onDefender: true, attacker: { effects: [item(K.stun, 2000)] } }),
    duelCase('cleanse', 'Kind 29: every a-th round clears a stun, a slow or a burn.', [item(K.cleanse, 2)], (o) => has(o, EV.cleanse), { onDefender: true, attacker: { effects: [item(K.burn, 2000)] } }),
    duelCase('unstoppable', 'Kind 30: immune to stun and slow, and strikes a share weaker.', [item(K.unstoppable, 1000)], always, { onDefender: true, attacker: { effects: [item(K.stun, 2000)] } }),
    duelCase(
        'second-life',
        'Kind 31: survives a lethal hit with a share of max HP, then a cut for c rounds, which a later hit meets.',
        [item(K.secondLife, 2500, 3000, 2)],
        (o) =>
            o.log.some((save, i) =>
                (save.flags & FL.secondLife) !== 0 &&
                o.log.some((e, j) => j > i && e.kind === EV.strike && e.victimSide === 1 && e.victim === 0 && e.damage > 0n && e.round <= save.round + 2),
            ),
        { onDefender: true },
    ),
    duelCase('element-tune', 'Kind 32: the wearer\'s element hits its advantage harder.', [item(K.elementTune, 1, 125, 90)], always, { attacker: { element: 1 }, defender: { element: 2 } }),
    duelCase('element-floor', 'Kind 33: the wearer\'s strikes never fall below 100.', [item(K.elementFloor)], always, { attacker: { element: 2 }, defender: { element: 1 } }),
    teamCase('splash', 'Kind 34: physical hits splash the target\'s neighbours.', [{ ...brawler, effects: [item(K.splash, 3500)] }], [], (o) => has(o, EV.area), [[0, 0]]),
    teamCase('sweep', 'Kind 35: physical hits sweep the rest of the target\'s column.', [{ ...brawler, effects: [item(K.sweep, 3500)] }], [], (o) => has(o, EV.area), [[0, 0]]),
    teamCase('row', 'Kind 36: hits go on through the target\'s row.', [{ ...brawler, range: 99, effects: [item(K.row, 6000, 3500)] }], [{ col: 2, row: 1 }, { col: 1, row: 1 }, { col: 0, row: 1 }], (o) => has(o, EV.area), [[0, 0]]),
    teamCase('chain', 'Kind 37: magic strikes jump to the nearest other enemies.', [{ ...magician, effects: [item(K.chain, 5000, 2500)] }], [], (o) => has(o, EV.area), [[0, 0]]),
    teamCase('cleave', 'Kind 38: physical hits also strike the enemy behind the target.', [{ ...brawler, effects: [item(K.cleave, 3000)] }], [{ col: 2, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 0 }], (o) => has(o, EV.area), [[0, 0]]),
    teamCase('volley', 'Kind 39: every b-th round the strike hits every enemy at a share.', [{ ...brawler, effects: [item(K.volley, 4000, 3)] }], [], (o) => has(o, EV.volley), [[0, 0]]),
    teamCase('rally', 'Kind 40: neighbours\' ATK is raised.', [{ effects: [item(K.rally, 2000)] }, brawler], [], always, [[0, 0]]),
    teamCase('shield-wall', 'Kind 41: neighbours take less damage. The banner stands beside slot 0, which Focus strikes first.', [], [{}, { effects: [item(K.shieldWall, 2000)] }], always, [[1, 1]]),
    teamCase('formation', 'Kind 42: the whole team is faster, so it overtakes the faster defenders.', [{ effects: [item(K.formation, 2500)] }], [{ spd: 72, hp: 28 }, { spd: 72, hp: 28 }, { spd: 72, hp: 28 }], always, [[0, 0]]),
    teamCase('medic', 'Kind 43: each round heals the teammate with the lowest HP share. The wearer stands beside slot 0, which Focus strikes first, so it heals another pet.', [], [{}, { effects: [item(K.medic, 400)] }], (o) => o.log.some((e) => e.kind === EV.medic && e.victim !== e.actor), [[1, 1]]),
    teamCase('taunt', 'Kind 44: enemies that can reach the wearer must target it.', [], [{ col: 2, row: 0, effects: [item(K.taunt, 2)] }], (o) => flagged(o, FL.taunted), [[1, 0]]),
    teamCase('guardian', 'Kind 45: takes a share of the damage aimed at its neighbours. It stands beside slot 0, which Focus strikes first.', [], [{}, { effects: [item(K.guardian, 2500)] }], (o) => has(o, EV.guardian), [[1, 1]]),
    {
        ...teamCase('guardian-cut', 'Kind 45 with b: the guardian takes its share cut by b, so the fight differs from a guardian with no cut.', [], [{}, { effects: [item(K.guardian, 4000, 5000)] }], (o) => has(o, EV.guardian), [[1, 1]]),
        variant: () => teamCase('guardian-cut', '', [], [{}, { effects: [item(K.guardian, 4000, 0)] }], always, [[1, 1]]),
    },
    duelCase('twin', 'Kind 46: each strike lands as two hits, each healing a share.', [item(K.twin, 6000, 1000)], (o) => has(o, EV.lifesteal)),

    // One case per second bonus.
    duelCase('bonus-strike', 'Bonus 1: the wearer\'s strikes deal more.', [bonusOnly(B.strike, 2000)], always),
    duelCase('bonus-cut', 'Bonus 2: hits on the wearer are cut.', [bonusOnly(B.cut, 2000)], always, { onDefender: true }),
    duelCase('bonus-hp', 'Bonus 3: HP raised.', [bonusOnly(B.hp, 2000)], always),
    duelCase('bonus-atk', 'Bonus 4: ATK raised.', [bonusOnly(B.atk, 2000)], always, { attacker: brawler }),
    duelCase('bonus-def', 'Bonus 5: DEF raised.', [bonusOnly(B.def, 2000)], always, { onDefender: true, attacker: brawler }),
    duelCase('bonus-int', 'Bonus 6: INT raised.', [bonusOnly(B.int, 2000)], always, { attacker: magician }),
    duelCase('bonus-mdef', 'Bonus 7: MDEF raised.', [bonusOnly(B.mdef, 2000)], always, { onDefender: true, attacker: magician }),
    duelCase('bonus-spd', 'Bonus 8: Speed raised.', [bonusOnly(B.spd, 3000)], always, { attacker: { spd: 40 }, defender: { spd: 48 } }),
    duelCase('bonus-crit-chance', 'Bonus 9: crit chance raised, within the cap; a low INT keeps the base chance under it.', [bonusOnly(B.critChance, 2000)], always, { attacker: { int: 5 } }),
    duelCase('bonus-duel-strike', 'Bonus 10: in a battle that began one-on-one, the strikes deal more.', [item(K.splash, 3000, 0, 0, B.duelStrike, 1000)], (o) => flagged(o, FL.duelBonus)),
    duelCase('bonus-duel-cut', 'Bonus 11: in a battle that began one-on-one, hits are cut.', [item(K.shieldWall, 2000, 0, 0, B.duelCut, 1000)], always, { onDefender: true }),

    // The edges.
    {
        ...duelCase('dodge-never-on-magic', 'Dodges skip magic strikes: with every physical strike dodged, magic strikes still land.', [item(K.dodge, 10000)], (o) => o.log.some((e) => e.kind === EV.strike && e.side === 0 && (e.flags & FL.magic) !== 0 && e.damage > 0n), { onDefender: true, attacker: magician }),
        config: { dodgeCap: 10000 },
    },
    teamCase('block-uses-own-def', 'A block reads the own DEF of its wearer, not the DEF that the aura of a Shell neighbour raises.', [brawler], [{ effects: [item(K.block, 3000)] }, { skill: SKILL_SHELL }], always, [[1, 0]]),
    {
        ...duelCase('silence-two-actions', 'Void Choker silences for two actions: the fight differs from a one-action silence.', [item(K.silence, 1500, 2)], (o) => flagged(o, FL.silence), { defender: { int: 99, atk: 0 } }),
        variant: () => duelCase('silence-two-actions', '', [item(K.silence, 1500, 1)], always, { defender: { int: 99, atk: 0 } }),
    },
    {
        ...duelCase('stun-silence-against-ward', 'A ward with b = 1 also stops the silence a stun brings: without the ward the fight differs.', [item(K.stun, 2000, 0, 1)], (o) => flagged(o, FL.stun), { defender: { int: 99, atk: 0, effects: [item(K.magicWard, 0, 1)] } }),
        remove: [[1, 0]],
    },
    duelCase('fizzle-ignores-physical', 'A fizzle waits for the first magic strike: physical strikes before it land.', [item(K.fizzle)], (o) => {
        const first = o.log.find((e) => e.side === 0 && (e.kind === EV.strike || e.kind === EV.fizzle));
        return first?.kind === EV.strike && (first.flags & FL.magic) === 0 && first.damage > 0n && has(o, EV.fizzle);
    }, { onDefender: true }),
    duelCase('dodge-at-cap', 'A dodge chance past dodgeCap rolls at the cap.', [item(K.dodge, 9000)], (o) => flagged(o, FL.dodged), { onDefender: true, attacker: brawler }),
    duelCase('unstoppable-against-slow-all', 'Unstoppable shrugs off a slow on every enemy, so the slower pet keeps its turn.', [item(K.unstoppable, 0)], always, { onDefender: true, attacker: { spd: 50, effects: [item(K.slowAll, 3000)] }, defender: { spd: 55 } }),
    {
        ...duelCase(
        'regeneration-doubles',
        'Regeneration heals twice as much while the pet is below its threshold. healCap is lifted so the cap cannot hide the doubling.',
        [item(K.regeneration, 1000, 5000)],
        (o) => o.log.some((e) => e.kind === EV.regeneration && ((e.victimHpAfter - e.heal) * 10000n) / (o.startHp[e.victimSide]?.[e.victim] ?? 1n) < 5000n),
        { onDefender: true },
        ),
        config: { healCap: 10000 },
    },
    { ...duelCase('lifesteal-at-cap', 'A lifesteal share past lifestealCap heals at the cap. healCap is lifted so it cannot hide the difference.', [item(K.lifesteal, 9000)], (o) => has(o, EV.lifesteal), { attacker: brawler }), config: { healCap: 10000 } },
    teamCase(
        'heal-cut-runs-its-length',
        'A heal cut lasts healCutRounds rounds after it was set, even after its cutter stops striking: the regeneration of its victim in the last of them is still cut.',
        [{ hp: 1, def: 1, effects: [item(K.healCut, 7500)] }, { hp: 95, def: 95 }, { hp: 95, def: 95 }],
        [
            { hp: 95, atk: 95, effects: [item(K.regeneration, 3000)] },
            { hp: 95, atk: 95, effects: [item(K.regeneration, 3000)] },
            { hp: 95, atk: 95, effects: [item(K.regeneration, 3000)] },
        ],
        (o) =>
            o.log.some((cut) => {
                if (cut.kind !== EV.strike || cut.side !== 0 || cut.actor !== 0 || (cut.flags & FL.healCut) === 0) return false;
                const recut = o.log.some((e) => e.kind === EV.strike && e.side === 0 && e.actor === 0 && e.victim === cut.victim && e.round > cut.round && e.round <= cut.round + 3);
                const healed = o.log.some((e) => e.kind === EV.regeneration && e.victimSide === 1 && e.victim === cut.victim && e.round === cut.round + 3);
                return !recut && healed;
            }),
        [[0, 0]],
    ),
    teamCase(
        'burn-runs-its-length',
        'A burn ticks at the start of each of the burnRounds rounds after it was lit, even after its burner stops striking.',
        [{ hp: 1, def: 1, effects: [item(K.burn, 3000)] }, { hp: 95, def: 95 }, { hp: 95, def: 95 }],
        [{ hp: 95, atk: 95 }, { hp: 95, atk: 95 }, { hp: 95, atk: 95 }],
        (o) =>
            o.log.some((lit) => {
                if (lit.kind !== EV.strike || lit.side !== 0 || lit.actor !== 0 || (lit.flags & FL.burn) === 0) return false;
                const relit = o.log.some((e) => e.kind === EV.strike && e.side === 0 && e.actor === 0 && e.victim === lit.victim && e.round > lit.round && e.round <= lit.round + 3);
                const ticks = [1, 2, 3].every((n) => o.log.some((e) => e.kind === EV.burn && e.victimSide === 1 && e.victim === lit.victim && e.round === lit.round + n));
                return !relit && ticks;
            }),
        [[0, 0]],
    ),
    duelCase('stun-at-cap', 'A stun chance past stunCap rolls at the cap.', [item(K.stun, 9000)], (o) => has(o, EV.lostTurn)),
    {
        ...duelCase(
            'stun-gap-exact',
            'A pet can be stunned again exactly stunGapRounds after it lost its turn, not sooner. stunCap is lifted so every allowed stun lands.',
            [item(K.stun, 10000)],
            (o) => o.log.some((lost) => lost.kind === EV.lostTurn && o.log.some((s) => s.kind === EV.strike && (s.flags & FL.stun) !== 0 && s.round === lost.round + 2)),
        ),
        config: { stunCap: 10000 },
    },
    duelCase('burn-at-one-hp', 'A burn on a pet held at 1 HP by Rebirth.', [item(K.burn, 3000)], (o) => has(o, EV.burn) && flagged(o, FL.secondChance), { defender: { skill: SKILL_REBIRTH } }),
    duelCase('thorns-on-a-killing-blow', 'Thorns still return a share when the hit knocks the wearer out.', [item(K.thorns, 3000)], (o) => o.log.some((e, i) => e.kind === EV.thorns && (o.log[i - 1]?.flags ?? 0) & FL.knockedOut), { onDefender: true, attacker: brawler }),
    duelCase('heal-cap', 'Item healing stops at healCap a fight.', [item(K.lifesteal, 3500), bonusOnly(B.strike, 5000)], (o) => has(o, EV.lifesteal), { attacker: brawler, defender: { hp: 95, def: 95 } }),
    duelCase('outside-cap', 'Outside damage stops at outsideCap a fight.', [item(K.decay, 1000)], (o) => has(o, EV.decay)),
    { ...duelCase('second-life-by-burn', 'A burn sets off a second life. outsideCap is lifted for this case, so a burn can be the lethal damage.', [item(K.secondLife, 2000)], (o) => o.log.some((e) => e.kind === EV.burn && (e.flags & FL.secondLife) !== 0), { onDefender: true, attacker: { effects: [item(K.burn, 6000)] } }), config: { outsideCap: 10000 } },
    duelCase('second-chance-then-second-life', 'Rebirth saves first, the item after.', [item(K.secondLife, 2000)], (o) => flagged(o, FL.secondChance) && flagged(o, FL.secondLife), { onDefender: true, defender: { skill: SKILL_REBIRTH } }),
    teamCase('area-next-to-a-guarding-tank', 'When a Tank guards, the splash centres on the Tank: the guarded strike itself splashes.', [{ ...brawler, atk: 99, effects: [item(K.splash, 3500)] }], [{ hp: 5 }, { skill: SKILL_TANK }], (o) => o.log.some((e, i) => e.kind === EV.strike && e.side === 0 && e.actor === 0 && (e.flags & FL.guarded) !== 0 && o.log[i + 1]?.kind === EV.area), [[0, 0]]),
    teamCase('duel-bonus-not-in-teams', 'A duel bonus in a team battle is never applied.', [{ effects: [item(K.splash, 3000, 0, 0, B.duelStrike, 5000)] }], [], (o) => !flagged(o, FL.duelBonus) && has(o, EV.area), [[0, 0]]),
    teamCase('side-wide-counts-once', 'Two decays on one side count once.', [{ effects: [item(K.decay, 300)] }, { effects: [item(K.decay, 200)] }], [], (o) => has(o, EV.decay), [[0, 0]]),
    duelCase('dodge-against-true-strike', 'True strike beats a dodge.', [item(K.trueStrike), bonusOnly(B.atk, 1000)], (o) => !flagged(o, FL.dodged), { attacker: brawler, defender: { effects: [item(K.dodge, 2500)] } }),
    duelCase('fizzle-only-once', 'Only the first enemy magic strike fizzles.', [item(K.fizzle)], (o) => o.log.filter((e) => e.kind === EV.fizzle).length === 1 && o.log.some((e) => e.kind === EV.strike && e.side === 0 && (e.flags & FL.magic) !== 0), { onDefender: true, attacker: magician }),
    duelCase('extra-strike-lost-to-stun', 'A stunned wearer loses its extra strike too.', [item(K.extraStrike, 2)], (o) => has(o, EV.lostTurn), { defender: { effects: [item(K.stun, 2000)] } }),
    {
        ...duelCase('haste-at-cap', 'Speed raises stop at hasteCap: capped at 30%, the attacker stays slower and the fight is unchanged; uncapped it would overtake.', [item(K.haste, 9000)], always, { attacker: { spd: 30 }, defender: { spd: 99 } }),
        sameWithout: true,
    },
    duelCase('slow-all-for-two-rounds', 'A slow on every enemy for b rounds ends after them.', [item(K.slowAll, 3000, 2)], always, { attacker: { spd: 45 }, defender: { spd: 50 } }),
    duelCase('silence-against-ward', 'A magic ward with b = 1 cannot be silenced.', [item(K.magicWard, 0, 1)], always, { onDefender: true, attacker: { effects: [item(K.silence, 1500, 2)] }, defender: magician }),
    {
        ...teamCase(
            'taunt-out-of-reach',
            'A taunt binds only enemies that can reach it: melee strikes on the front line ignore a taunter at the back.',
            [{ ...brawler, int: 1 }, { ...brawler, int: 1 }, { ...brawler, int: 1, col: 2, row: 2 }],
            [{ col: 2, row: 0 }, { col: 2, row: 1 }, { col: 0, row: 1, effects: [item(K.taunt, 2)] }],
            (o) => !flagged(o, FL.taunted),
            [[1, 2]],
        ),
        sameWithout: true,
    },
    teamCase('area-meets-cuts', 'An area hit is cut by its victim’s damage cuts.', [{ ...brawler, effects: [item(K.splash, 5000)] }], [{ effects: [item(K.damageCut, 2500)] }, { effects: [item(K.damageCut, 2500)] }, { effects: [item(K.damageCut, 2500)] }], (o) => has(o, EV.area), [[0, 0]]),
    teamCase('duel-cut-not-in-teams', 'A duel cut in a team battle is never applied.', [], [{ effects: [item(K.damageCut, 1000, 0, 0, B.duelCut, 5000)] }], always, [[1, 0]]),
    duelCase('slow-at-cap', 'Speed lowers stop at slowCap.', [item(K.slowAll, 9000)], always, { attacker: { spd: 45 }, defender: { spd: 60 } }),
    duelCase('pierce-at-cap', 'Pierce stops at pierceCap.', [item(K.pierce, 9000)], always, { attacker: brawler, defender: { def: 95 } }),
    duelCase('block-at-cap', 'A block stops at blockShareCap of the hit.', [item(K.block, 9000)], always, { onDefender: true, attacker: brawler, defender: { def: 99 } }),
    duelCase('cuts-past-cap', 'Cuts together stop at cutCap.', [item(K.damageCut, 9000, 0, 0, B.cut, 5000)], always, { onDefender: true }),
    duelCase(
        'cleanse-order',
        'A cleanse clears a pending stun before a slow or a burn. The faster defender carries the stun into the next round, slowed and burning too.',
        [item(K.cleanse, 2)],
        (o) => o.log.some((c) => c.kind === EV.cleanse && c.flags === FL.stun && o.log.some((e) => e.kind === EV.strike && e.side === 0 && (e.flags & FL.slow) !== 0 && e.round === c.round - 1)),
        { onDefender: true, attacker: { effects: [item(K.stun, 2000), item(K.burn, 2000), item(K.slow, 1000, 1)] }, defender: { spd: 75 } },
    ),
    duelCase('slow-stacks', 'Slow stacks: one stack leaves the defender first, two put the attacker first.', [item(K.slow, 500, 3)], always, { attacker: { spd: 42, hp: 58 } }),
    { ...duelCase('thorns-at-cap', 'A thorns share past thornsCap returns at the cap. outsideCap is lifted so it cannot hide the difference.', [item(K.thorns, 9000)], (o) => has(o, EV.thorns), { onDefender: true, attacker: brawler }), config: { outsideCap: 10000 } },
    { ...duelCase('mirror-at-cap', 'A spell mirror share past mirrorCap returns at the cap. outsideCap is lifted so it cannot hide the difference.', [item(K.spellMirror, 9000)], (o) => has(o, EV.spellMirror), { onDefender: true, attacker: magician }), config: { outsideCap: 10000 } },
    duelCase('heal-cut-strips-shields', 'A heal cut also strips a share of the shield of its target.', [item(K.healCut, 7500, 5000)], (o) => flagged(o, FL.healCut), { defender: { effects: [item(K.barrier, 3000)] } }),
    {
        ...duelCase(
            'stun-bonus-on-a-stunned-target',
            'A stunner hits a target with a pending stun harder: its extra strike lands before the target loses its turn. stunCap is lifted so the stun always lands.',
            [item(K.stun, 10000, 5000), item(K.extraStrike, 1)],
            (o) => o.log.some((e, i) => e.kind === EV.extraStrike && o.log[i - 1]?.kind === EV.strike && ((o.log[i - 1]?.flags ?? 0) & FL.stun) !== 0),
        ),
        config: { stunCap: 10000 },
    },
    teamCase('taunt-two-taunters', 'With two taunters in reach, the lower slot is the target.', [], [{ col: 2, row: 0, effects: [item(K.taunt, 2)] }, { col: 2, row: 1, effects: [item(K.taunt, 2)] }], (o) => flagged(o, FL.taunted), [[1, 0], [1, 1]]),
];

// ─── search ────────────────────────────────────────────────────────────────────────────────

const big = (_: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v);
const run = (c: Case, seed: bigint, strip: [0 | 1, number][] = []) => {
    const off = (side: 0 | 1, slot: number) => strip.some(([s, i]) => s === side && i === slot);
    const side = (list: Pet[], s: 0 | 1) => list.map((p, i) => fighter(off(s, i) ? { ...p, effects: [] } : p, c.mode === 'duel'));
    return simulateEffects(side(c.attackers, 0), side(c.defenders, 1), seed, DEFAULT_SKILL_CONFIG, EFFECTS_TEAM_CONFIG, { ...DEFAULT_EFFECT_CONFIG, ...c.config });
};

const MAX_SEARCH = 3000n;
function pin(c: Case): { seed: bigint; outcome: EffectsOutcome } {
    for (let seed = 1n; seed <= MAX_SEARCH; seed++) {
        const outcome = run(c, seed);
        if (!c.shows(outcome)) continue;
        const without = run(c, seed, c.remove ?? []);
        const same = JSON.stringify(without.log, big) === JSON.stringify(outcome.log, big);
        if (same !== Boolean(c.sameWithout)) continue;
        if (c.variant && JSON.stringify(run(c.variant(), seed).log, big) === JSON.stringify(outcome.log, big)) continue;
        return { seed, outcome };
    }
    throw new Error(`${c.name}: its rule never shows`);
}

const EVENT_COLUMNS = [
    'round', 'kind', 'side', 'actor', 'victimSide', 'target', 'victim', 'flags', 'damage', 'absorbed',
    'elementMult', 'combo', 'heal', 'healed', 'victimHpAfter',
] as const;
const row = (e: EffectEvent): number[] => [
    e.round, e.kind, e.side, e.actor, e.victimSide, e.target, e.victim, e.flags, Number(e.damage), Number(e.absorbed),
    e.elementMult, e.combo, Number(e.heal), e.healed ?? -1, Number(e.victimHpAfter),
];
const petJson = (p: Pet) => ({ ...p, dna: p.dna.toString() });

const failed = CASES.filter((c) => {
    try {
        pin(c);
        return false;
    } catch {
        return true;
    }
});
if (failed.length > 0) throw new Error(`rules that never show: ${failed.map((c) => c.name).join(', ')}`);

const cases = CASES.map((c) => {
    const { seed, outcome } = pin(c);
    return {
        name: c.name,
        note: c.note,
        mode: c.mode,
        seed: seed.toString(),
        ...(c.config && { effectConfig: c.config }),
        attackers: c.attackers.map(petJson),
        defenders: c.defenders.map(petJson),
        expected: {
            ...outcome.result,
            startHp: outcome.startHp.map((s) => s.map(Number)),
            finalHp: outcome.finalHp.map((s) => s.map(Number)),
            combatLogHash: hashEffectsCombatLog(outcome),
            log: outcome.log.map(row),
        },
    };
});

const file = {
    description:
        'Ruleset layout 5, the Pulse Armory\'s item effects (docs/battle-protocol.md §F, "Item effects: ruleset layout 5"). ' +
        'Generated by protocol/scripts/gen-effect-vectors.ts; never edit by hand. Each case pins its rule: at its seed the ' +
        'effect shows in the log and the fight differs with the item taken off. A duel\'s fighters stand at col 2, row 1 as ' +
        'Focus with no temperament; a team fighter\'s range and temperament come from its DNA. Stats are layout 4\'s, from ' +
        'attributes.json\'s rules, with no trained points and no Bond. Every attributes.json case also replays unchanged ' +
        'under layout 5 with no items (protocol/tests/combat/effectsReduction.test.ts).',
    attributes: DEFAULT_ATTRIBUTES_CONFIG,
    skillConfig: DEFAULT_SKILL_CONFIG,
    teamConfig: EFFECTS_TEAM_CONFIG,
    effectConfig: DEFAULT_EFFECT_CONFIG,
    effectKinds: EFFECT_KINDS,
    bonusKinds: BONUS_KINDS,
    eventKinds: EVENT_KINDS,
    eventFlags: EVENT_FLAGS,
    eventColumns: EVENT_COLUMNS,
    cases,
};

const out = join(dirname(fileURLToPath(import.meta.url)), '../../contracts/test-vectors/effects.json');
writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
console.log(`wrote ${cases.length} cases to ${out}`);
