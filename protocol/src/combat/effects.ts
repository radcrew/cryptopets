import { applyBonus } from './equipment';
import { type Attrs, elementMod, toUint16 } from './dna';
import { roundSeed, strikeRoll } from './rng';
import { MAX_ROUNDS } from './sim';
import {
    DEFAULT_SKILL_CONFIG,
    SKILL_BLOODLUST,
    SKILL_CUNNING,
    SKILL_FURY,
    SKILL_REBIRTH,
    SKILL_SAGE,
    SKILL_SHELL,
    SKILL_SWIFT,
    SKILL_TANK,
    type SkillConfig,
} from './skills';
import {
    assertTeam,
    DEFAULT_TEAM_CONFIG,
    type Range,
    type Side,
    type Tactic,
    type TeamConfig,
    type TeamFighter,
    type TeamResult,
    type Temperament,
} from './team';

/**
 * Ruleset layout 5: battle gear with effects, the Pulse Armory (docs/battle-protocol.md §F,
 * "Item effects: ruleset layout 5").
 *
 * That section is the specification, and indexer-go implements it independently;
 * contracts/test-vectors/effects.json holds the two together. Layouts 1 to 4 run in `team.ts`
 * and `sim.ts`, which this file never touches: every battle fought under them replays exactly
 * as it was signed. A layout 5 duel is a layout 5 team battle with one fighter a side.
 *
 * With no effect items every step below reduces to layout 4's team strike, which the reduction
 * tests prove by replaying attributes.json through it.
 */

/** Effect kinds, as the ruleset's `itemEffects` rows name them. */
export const EFFECT_KINDS = {
    lifesteal: 1,
    regeneration: 2,
    barrier: 3,
    teamBarrier: 4,
    lastStand: 5,
    burn: 6,
    decay: 7,
    blast: 8,
    thorns: 9,
    spellMirror: 10,
    damageCut: 11,
    magicWard: 12,
    block: 13,
    dodge: 14,
    trueStrike: 15,
    stun: 16,
    silence: 17,
    fizzle: 18,
    pierce: 19,
    armourBreak: 20,
    critPower: 21,
    execute: 22,
    healCut: 23,
    haste: 24,
    extraStrike: 25,
    slow: 26,
    slowAll: 27,
    stunGuard: 28,
    cleanse: 29,
    unstoppable: 30,
    secondLife: 31,
    elementTune: 32,
    elementFloor: 33,
    splash: 34,
    sweep: 35,
    row: 36,
    chain: 37,
    cleave: 38,
    volley: 39,
    rally: 40,
    shieldWall: 41,
    formation: 42,
    medic: 43,
    taunt: 44,
    guardian: 45,
    twin: 46,
} as const;
export const MAX_EFFECT_KIND = 46;

/** Second bonus kinds. Stat raises (3 to 8) and crit chance are shares; the rest add to a sum. */
export const BONUS_KINDS = {
    none: 0,
    strike: 1,
    cut: 2,
    hp: 3,
    atk: 4,
    def: 5,
    int: 6,
    mdef: 7,
    spd: 8,
    critChance: 9,
    duelStrike: 10,
    duelCut: 11,
} as const;
export const MAX_BONUS_KIND = 11;

/** One item's effect and second bonus, as an `itemEffects` row carries them. */
export interface ItemEffect {
    kind: number;
    a: number;
    b: number;
    c: number;
    bonusKind: number;
    bonus: number;
}

/** The effect configuration a layout 5 ruleset carries, each value a u16. */
export interface EffectConfig {
    healCap: number;
    outsideCap: number;
    cutCap: number;
    cutItemCap: number;
    dodgeCap: number;
    stunCap: number;
    silenceCap: number;
    lifestealCap: number;
    pierceCap: number;
    breakCap: number;
    thornsCap: number;
    mirrorCap: number;
    hasteCap: number;
    slowCap: number;
    blockShareCap: number;
    burnRounds: number;
    healCutRounds: number;
    stunGapRounds: number;
    slowRounds: number;
    breakRounds: number;
}

/** The ruleset's encoding order, which is the spec table's order. */
export const EFFECT_CONFIG_FIELDS = [
    'healCap',
    'outsideCap',
    'cutCap',
    'cutItemCap',
    'dodgeCap',
    'stunCap',
    'silenceCap',
    'lifestealCap',
    'pierceCap',
    'breakCap',
    'thornsCap',
    'mirrorCap',
    'hasteCap',
    'slowCap',
    'blockShareCap',
    'burnRounds',
    'healCutRounds',
    'stunGapRounds',
    'slowRounds',
    'breakRounds',
] as const satisfies readonly (keyof EffectConfig)[];

export const DEFAULT_EFFECT_CONFIG: EffectConfig = {
    healCap: 2000,
    outsideCap: 1500,
    cutCap: 6000,
    cutItemCap: 3000,
    dodgeCap: 2500,
    stunCap: 2000,
    silenceCap: 1500,
    lifestealCap: 3500,
    pierceCap: 3000,
    breakCap: 3000,
    thornsCap: 3000,
    mirrorCap: 3000,
    hasteCap: 3000,
    slowCap: 3000,
    blockShareCap: 5000,
    burnRounds: 3,
    healCutRounds: 3,
    stunGapRounds: 2,
    slowRounds: 2,
    breakRounds: 3,
};

/** The team configuration layout 5 runs under: layout 4's, with the `speed` order. */
export const EFFECTS_TEAM_CONFIG: TeamConfig = { ...DEFAULT_TEAM_CONFIG, turnOrder: 'speed' };

/** A layout 5 fighter: a layout 4 fighter (resolved `attrs` and SPD) and its items' effects. */
export interface EffectFighter extends TeamFighter {
    effects: readonly ItemEffect[];
}

/** Combat log version 3 event kinds. */
export const EVENT_KINDS = {
    strike: 0,
    extraStrike: 1,
    area: 2,
    volley: 3,
    burn: 4,
    decay: 5,
    blast: 6,
    thorns: 7,
    spellMirror: 8,
    reflect: 9,
    guardian: 10,
    regeneration: 11,
    medic: 12,
    cleanse: 13,
    lostTurn: 14,
    fizzle: 15,
    lifesteal: 16,
} as const;

/** Combat log version 3 flag bits. */
export const EVENT_FLAGS = {
    magic: 1 << 0,
    crit: 1 << 1,
    dodged: 1 << 2,
    longShot: 1 << 3,
    fury: 1 << 4,
    temperament: 1 << 5,
    exposed: 1 << 6,
    guarded: 1 << 7,
    secondChance: 1 << 8,
    secondLife: 1 << 9,
    knockedOut: 1 << 10,
    stun: 1 << 11,
    silence: 1 << 12,
    slow: 1 << 13,
    armourBreak: 1 << 14,
    burn: 1 << 15,
    healCut: 1 << 16,
    blockDoubled: 1 << 17,
    execute: 1 << 18,
    duelBonus: 1 << 19,
    lastStand: 1 << 20,
    barrierRenewed: 1 << 21,
    taunted: 1 << 22,
} as const;

/** "None" in an event's slot fields. */
export const NO_SLOT = 255;

export interface EffectEvent {
    round: number;
    kind: number;
    /** The actor's side, and its slot (`NO_SLOT` for none). */
    side: Side;
    actor: number;
    /** The side of the pet aimed at and the one that took it. */
    victimSide: Side;
    target: number;
    victim: number;
    flags: number;
    /** Damage to HP, after shields; not limited by the HP the pet had. */
    damage: bigint;
    /** Damage the victim's shield took. */
    absorbed: bigint;
    elementMult: number;
    combo: number;
    /** Lifelink on a strike, or the event's own healing. */
    heal: bigint;
    /** The slot healed, on the actor's side, or null. */
    healed: number | null;
    victimHpAfter: bigint;
}

export interface EffectsOutcome {
    result: TeamResult;
    log: EffectEvent[];
    /** Indexed by side, then slot. */
    startHp: [bigint[], bigint[]];
    finalHp: [bigint[], bigint[]];
}

const K = EFFECT_KINDS;
const BK = BONUS_KINDS;
const EV = EVENT_KINDS;
const FL = EVENT_FLAGS;
const BPS = 10000n;

interface Eff {
    a: number;
    b: number;
    c: number;
}

interface Unit {
    side: Side;
    slot: number;
    skill: number;
    tactic: Tactic;
    range: Range;
    temperament: Temperament;
    spd: bigint;
    st: Attrs;
    x: number;
    row: number;
    hp: bigint;
    startHp: bigint;
    lastHitBy: Unit | null;
    guarded: boolean;
    secondChanceSpent: boolean;
    rallied: boolean;
    mark: Unit | null;
    eff: Map<number, Eff>;
    /** Summed second bonuses, indexed by bonus kind. */
    bonus: number[];
    shield: bigint;
    burn: { amount: bigint; until: number; source: Unit } | null;
    stunPending: boolean;
    lastStun: number;
    silence: number;
    slow: { source: Unit; a: number; most: number; stacks: number; until: number } | null;
    brk: { source: Unit; a: number; c: number; most: number; stacks: number; until: number } | null;
    healCut: { bps: number; until: number } | null;
    healed: bigint;
    outside: bigint;
    lostThisRound: bigint;
    lostLastRound: bigint;
    dodgeBonus: number;
    secondLifeUsed: boolean;
    lifeCut: number;
    lifeCutUntil: number;
    barrierRenewed: boolean;
    lastStandUsed: boolean;
    lastStandBurn: number;
    mirrorWholeUsed: boolean;
}

const SUITED_TACTIC: Record<Temperament, Tactic | null> = {
    none: null,
    brave: 'focus',
    clever: 'breaker',
    wild: 'hunter',
    steady: 'bodyguard',
    loyal: null,
};

export function simulateEffects(
    attackers: readonly EffectFighter[],
    defenders: readonly EffectFighter[],
    seed: bigint,
    sc: SkillConfig = DEFAULT_SKILL_CONFIG,
    tc: TeamConfig = EFFECTS_TEAM_CONFIG,
    ec: EffectConfig = DEFAULT_EFFECT_CONFIG,
): EffectsOutcome {
    if (tc.turnOrder !== 'speed') throw new Error('layout 5 runs the speed turn order');
    assertTeam(attackers, 'attackers', tc);
    assertTeam(defenders, 'defenders', tc);
    assertEffects(attackers, 'attackers');
    assertEffects(defenders, 'defenders');

    const oneOnOne = attackers.length === 1 && defenders.length === 1;
    const units = [...attackers.map((f, i) => makeUnit(f, 0, i, sc)), ...defenders.map((f, i) => makeUnit(f, 1, i, sc))];
    const standing = (u: Unit) => u.hp > 0n;
    const alive = (side: Side) => units.some((u) => u.side === side && standing(u));
    const team = (side: Side) => units.filter((u) => u.side === side && standing(u));
    const neighbours = (u: Unit) => units.filter((n) => standing(n) && isNeighbour(n, u));
    const log: EffectEvent[] = [];
    let r = 0;

    /** The strongest effect of `kind` among `list` (highest `a`, then the earliest). */
    const strongestIn = (list: Unit[], kind: number, when: (e: Eff) => boolean = () => true) => {
        let best: { unit: Unit; eff: Eff } | null = null;
        for (const u of list) {
            const e = u.eff.get(kind);
            if (e && when(e) && (!best || e.a > best.eff.a)) best = { unit: u, eff: e };
        }
        return best;
    };

    // The fight starts: shields, and each side's fizzle.
    for (const u of units) {
        const own = u.eff.get(K.barrier)?.a ?? 0;
        const sideBarrier = strongestIn(units.filter((x) => x.side === u.side), K.teamBarrier)?.eff.a ?? 0;
        u.shield = (u.startHp * BigInt(own)) / BPS + (u.startHp * BigInt(sideBarrier)) / BPS;
    }
    const fizzleReady = [0, 1].map((side) => units.some((u) => u.side === side && u.eff.has(K.fizzle)));

    const event = (e: Partial<EffectEvent> & Pick<EffectEvent, 'kind' | 'side' | 'actor' | 'victimSide' | 'victim'>): EffectEvent => {
        const full: EffectEvent = {
            round: r,
            target: e.victim,
            flags: 0,
            damage: 0n,
            absorbed: 0n,
            elementMult: 100,
            combo: 0,
            heal: 0n,
            healed: null,
            victimHpAfter: 0n,
            ...e,
        };
        log.push(full);
        return full;
    };

    /** Strike or area damage: the shield first, then HP. */
    const takeHit = (v: Unit, amount: bigint) => {
        const absorbed = amount < v.shield ? amount : v.shield;
        v.shield -= absorbed;
        const rest = amount - absorbed;
        const lost = rest < v.hp ? rest : v.hp;
        v.hp -= lost;
        v.lostThisRound += lost;
        return { absorbed, damage: rest };
    };

    /** Outside damage: passes shields by, and is held to `outsideCap` a fight. */
    const takeOutside = (v: Unit, amount: bigint): bigint => {
        const cap = (v.startHp * BigInt(ec.outsideCap)) / BPS;
        const room = cap > v.outside ? cap - v.outside : 0n;
        const dealt = amount < room ? amount : room;
        const lost = dealt < v.hp ? dealt : v.hp;
        v.hp -= lost;
        v.outside += lost;
        v.lostThisRound += lost;
        return lost;
    };

    const healCutOf = (p: Unit) => (p.healCut && r <= p.healCut.until ? p.healCut.bps : 0);

    /** Item healing: cut by heal cut, held to `healCap` a fight, then to the starting HP. */
    const itemHeal = (p: Unit, amount: bigint): bigint => {
        if (!standing(p) || amount === 0n) return 0n;
        let h = (amount * BigInt(10000 - healCutOf(p))) / BPS;
        const cap = (p.startHp * BigInt(ec.healCap)) / BPS;
        const room = cap > p.healed ? cap - p.healed : 0n;
        if (h > room) h = room;
        const missing = p.startHp - p.hp;
        if (h > missing) h = missing;
        p.hp += h;
        p.healed += h;
        return h;
    };

    /** Saves and knockout after any damage to a pet that was standing. Returns the flags. */
    const afterDamage = (v: Unit): number => {
        let flags = 0;
        if (v.hp === 0n) {
            const reborn = units.find((x) => x.side === v.side && x.skill === SKILL_REBIRTH && !x.secondChanceSpent);
            if (reborn) {
                reborn.secondChanceSpent = true;
                v.hp = 1n;
                flags |= FL.secondChance;
            }
        }
        if (v.hp === 0n) {
            const life = v.eff.get(K.secondLife);
            if (life && !v.secondLifeUsed) {
                v.secondLifeUsed = true;
                const keep = (v.startHp * BigInt(life.a)) / BPS;
                v.hp = keep > 0n ? keep : 1n;
                v.lifeCut = life.b;
                v.lifeCutUntil = r + life.c;
                flags |= FL.secondLife;
            }
        }
        if (v.hp > 0n) {
            const s = share(v);
            const barrier = v.eff.get(K.barrier);
            if (barrier && barrier.b > 0 && !v.barrierRenewed && s < BigInt(barrier.b)) {
                v.barrierRenewed = true;
                const renewed = (v.startHp * BigInt(barrier.a)) / BPS;
                if (renewed > v.shield) v.shield = renewed;
                flags |= FL.barrierRenewed;
            }
            const stand = v.eff.get(K.lastStand);
            if (stand && !v.lastStandUsed && s < BigInt(stand.b)) {
                v.lastStandUsed = true;
                const raised = (v.startHp * BigInt(stand.a)) / BPS;
                if (raised > v.shield) v.shield = raised;
                v.lastStandBurn = stand.c;
                flags |= FL.lastStand;
            }
        } else {
            flags |= FL.knockedOut;
            for (const x of units) if (x.side === v.side && x.skill === SKILL_FURY) x.rallied = true;
        }
        return flags;
    };

    /** The damage cuts on a hit to `t`, together at most `cutCap`. */
    const cutsOf = (t: Unit, isMagic: boolean): number => {
        let c = Math.min(t.eff.get(K.damageCut)?.a ?? 0, ec.cutItemCap) + (t.bonus[BK.cut] ?? 0);
        if (isMagic) c += t.eff.get(K.magicWard)?.a ?? 0;
        c += strongestIn(neighbours(t), K.shieldWall)?.eff.a ?? 0;
        if (t.secondLifeUsed && r <= t.lifeCutUntil) c += t.lifeCut;
        if (oneOnOne) c += t.bonus[BK.duelCut] ?? 0;
        return Math.min(c, ec.cutCap);
    };

    /** The defence a strike from `u` meets on `t`: auras, then armour break, then pierce. */
    const defenceOf = (u: Unit, t: Unit) => {
        let def = t.st.def;
        let mdef = t.st.mdef;
        for (const n of neighbours(t)) {
            if (n.skill === SKILL_SHELL) def = (def * BigInt(tc.auraPct)) / 100n;
            if (n.skill === SKILL_SAGE) mdef = (mdef * BigInt(tc.auraPct)) / 100n;
        }
        if (t.brk && r <= t.brk.until) {
            def = (def * BigInt(10000 - Math.min(t.brk.stacks * t.brk.a, ec.breakCap))) / BPS;
            mdef = (mdef * BigInt(10000 - Math.min(t.brk.stacks * t.brk.c, ec.breakCap))) / BPS;
        }
        const pierce = u.eff.get(K.pierce);
        if (pierce) {
            def = (def * BigInt(10000 - Math.min(pierce.a, ec.pierceCap))) / BPS;
            mdef = (mdef * BigInt(10000 - Math.min(pierce.b, ec.pierceCap))) / BPS;
        }
        return { def, mdef };
    };

    const attackOf = (u: Unit): bigint => {
        const rally = strongestIn(neighbours(u), K.rally)?.eff.a ?? 0;
        return rally > 0 ? (u.st.atk * BigInt(10000 + rally)) / BPS : u.st.atk;
    };

    /** An area hit at share `s` on `w`: plain damage that sets nothing off. */
    const areaHit = (u: Unit, w: Unit, s: number, isMagic: boolean, kind: number) => {
        if (s === 0 || !standing(w)) return;
        const { def, mdef } = defenceOf(u, w);
        let base = isMagic ? (u.st.int * 100n) / (100n + mdef) : (attackOf(u) * 100n) / (100n + def);
        if (base === 0n) base = 1n;
        let h = (base * BigInt(s)) / BPS;
        h = (h * BigInt(10000 - cutsOf(w, isMagic))) / BPS;
        const block = w.eff.get(K.block);
        if (block) {
            let blk = (w.st.def * BigInt(block.a)) / BPS;
            const most = (h * BigInt(ec.blockShareCap)) / BPS;
            if (blk > most) blk = most;
            h -= blk;
        }
        if (h === 0n) h = 1n;
        const hit = takeHit(w, h);
        w.lastHitBy = u;
        const flags = afterDamage(w) | (isMagic ? FL.magic : 0);
        event({
            kind, side: u.side, actor: u.slot, victimSide: w.side, victim: w.slot,
            flags, damage: hit.damage, absorbed: hit.absorbed, victimHpAfter: w.hp,
        });
    };

    /** The standing enemies area damage reaches from the victim `v`, in the spec's order. */
    const areaFrom = (u: Unit, v: Unit, isMagic: boolean) => {
        const own = units.filter((w) => w.side === v.side && standing(w));
        const away = v.side === 1 ? 1 : -1; // one column further from the middle
        const splash = u.eff.get(K.splash);
        if (splash) for (const w of own.filter((w) => isNeighbour(w, v))) areaHit(u, w, splash.a, isMagic, EV.area);
        const sweep = u.eff.get(K.sweep);
        if (sweep) for (const w of own.filter((w) => w !== v && w.x === v.x)) areaHit(u, w, sweep.a, isMagic, EV.area);
        const row = u.eff.get(K.row);
        if (row) {
            const line = own
                .filter((w) => w !== v && w.row === v.row && (w.x - v.x) * away > 0)
                .sort((p, q) => Math.abs(p.x - v.x) - Math.abs(q.x - v.x));
            if (line[0]) areaHit(u, line[0], row.a, isMagic, EV.area);
            if (line[1]) areaHit(u, line[1], row.b, isMagic, EV.area);
        }
        const cleave = u.eff.get(K.cleave);
        if (cleave) {
            const w = own.find((w) => w.row === v.row && w.x === v.x + away);
            if (w) areaHit(u, w, cleave.a, isMagic, EV.area);
        }
        const chain = u.eff.get(K.chain);
        if (chain && isMagic) {
            const nearest = (from: Unit, skip: Unit[]) =>
                own
                    .filter((w) => !skip.includes(w) && standing(w))
                    .reduce<Unit | null>((best, w) => (!best || distance(w, from) < distance(best, from) ? w : best), null);
            const first = nearest(v, [v]);
            if (first) {
                areaHit(u, first, chain.a, isMagic, EV.area);
                const second = chain.b > 0 ? nearest(first, [v, first]) : null;
                if (second) areaHit(u, second, chain.b, isMagic, EV.area);
            }
        }
    };

    for (; r < MAX_ROUNDS && alive(0) && alive(1); r++) {
        const R = r + 1;
        const rs = roundSeed(seed, r);
        for (const u of units) {
            u.lostLastRound = u.lostThisRound;
            u.lostThisRound = 0n;
        }

        // Round start: burns, decay and blasts, then regeneration, medics and cleanses.
        const front = [0, 1].map((side) => {
            const xs = team(side as Side).map((u) => u.x);
            return side === 0 ? Math.max(...xs) : Math.min(...xs);
        });
        for (const u of units) {
            if (!standing(u)) continue;
            const enemy = otherSide(u.side);
            if (u.burn && r <= u.burn.until) {
                const lost = takeOutside(u, u.burn.amount);
                const flags = afterDamage(u);
                event({ kind: EV.burn, side: u.burn.source.side, actor: u.burn.source.slot, victimSide: u.side, victim: u.slot, flags, damage: lost, victimHpAfter: u.hp });
            }
            if (!standing(u)) continue;
            const decay = strongestIn(team(enemy), K.decay);
            if (decay) {
                const lost = takeOutside(u, (u.startHp * BigInt(decay.eff.a)) / BPS);
                const flags = afterDamage(u);
                event({ kind: EV.decay, side: enemy, actor: decay.unit.slot, victimSide: u.side, victim: u.slot, flags, damage: lost, victimHpAfter: u.hp });
            }
            for (const reach of [0, 1]) {
                if (!standing(u)) break;
                const blast = strongestIn(team(enemy), K.blast, (e) => e.c === reach && e.b === R);
                if (!blast || (reach === 0 && u.x !== front[u.side])) continue;
                const lost = takeOutside(u, (u.startHp * BigInt(blast.eff.a)) / BPS);
                const flags = afterDamage(u);
                event({ kind: EV.blast, side: enemy, actor: blast.unit.slot, victimSide: u.side, victim: u.slot, flags, damage: lost, victimHpAfter: u.hp });
            }
        }
        for (const u of units) {
            const regen = u.eff.get(K.regeneration);
            if (!regen || !standing(u)) continue;
            let h = (u.lostLastRound * BigInt(regen.a)) / BPS;
            if (regen.b > 0 && share(u) < BigInt(regen.b)) h *= 2n;
            const got = itemHeal(u, h);
            if (got > 0n) event({ kind: EV.regeneration, side: u.side, actor: u.slot, victimSide: u.side, victim: u.slot, heal: got, healed: u.slot, victimHpAfter: u.hp });
        }
        for (const side of [0, 1] as Side[]) {
            const medic = strongestIn(team(side), K.medic);
            if (!medic) continue;
            const p = lowestShare(team(side));
            const got = itemHeal(p, (p.startHp * BigInt(medic.eff.a)) / BPS);
            if (got > 0n) event({ kind: EV.medic, side, actor: medic.unit.slot, victimSide: side, victim: p.slot, heal: got, healed: p.slot, victimHpAfter: p.hp });
        }
        for (const u of units) {
            const cleanse = u.eff.get(K.cleanse);
            if (!cleanse || cleanse.a === 0 || R % cleanse.a !== 0 || !standing(u)) continue;
            let cleared = 0;
            if (u.stunPending) {
                u.stunPending = false;
                cleared = FL.stun;
            } else if (u.slow && r <= u.slow.until) {
                u.slow = null;
                cleared = FL.slow;
            } else if (u.burn && r < u.burn.until) {
                u.burn = null;
                cleared = FL.burn;
            }
            if (cleared) event({ kind: EV.cleanse, side: u.side, actor: u.slot, victimSide: u.side, victim: u.slot, flags: cleared, victimHpAfter: u.hp });
        }
        if (!alive(0) || !alive(1)) {
            r++;
            break;
        }

        // Turn order, from each fighter's Speed this round.
        const speeds = new Map<Unit, bigint>();
        for (const u of team(0).concat(team(1))) {
            let up = (u.eff.get(K.haste)?.a ?? 0) + (u.bonus[BK.spd] ?? 0) + (strongestIn(team(u.side), K.formation)?.eff.a ?? 0);
            if (up > ec.hasteCap) up = ec.hasteCap;
            let down = 0;
            if (!u.eff.has(K.unstoppable)) {
                if (u.slow && r <= u.slow.until) down += u.slow.a * u.slow.stacks;
                down += strongestIn(team(otherSide(u.side)), K.slowAll, (e) => e.b === 0 || r < e.b)?.eff.a ?? 0;
                if (down > ec.slowCap) down = ec.slowCap;
            }
            speeds.set(u, (u.spd * BigInt(10000 + up - down)) / BPS);
        }
        const order = [...speeds.keys()].sort((a, b) => compareTurn(a, b, speeds));
        const hits = [[0, 0, 0], [0, 0, 0]];

        const strike = (u: Unit, p: number, k: 0 | 1) => {
            const enemySide = otherSide(u.side);
            const slot = (j: number) => 16 + 16 * p + j;
            const typeSlot = k === 0 ? 2 * p : slot(4);
            const critSlot = k === 0 ? 2 * p + 1 : slot(5);
            const kind = k === 0 ? EV.strike : EV.extraStrike;

            // 1. Volley.
            const volley = u.eff.get(K.volley);
            if (volley && volley.b > 0 && R % volley.b === 0) {
                for (const w of team(enemySide)) areaHit(u, w, volley.a, false, EV.volley);
                return;
            }

            // 2. Type, and silence.
            let isMagic = strikeRoll(rs, typeSlot) < (10000n * u.st.int) / (u.st.atk + u.st.int);
            if (u.silence > 0) {
                isMagic = false;
                u.silence -= 1;
            }

            // 3. Fizzle.
            if (isMagic && fizzleReady[enemySide]) {
                fizzleReady[enemySide] = false;
                event({ kind: EV.fizzle, side: u.side, actor: u.slot, victimSide: enemySide, victim: NO_SLOT, target: NO_SLOT, flags: FL.magic });
                return;
            }

            // 4. The target: a taunt first, then the tactic.
            const enemies = team(enemySide);
            const xs = enemies.map((e) => e.x);
            const line = u.side === 0 ? Math.min(...xs) : Math.max(...xs);
            const behind = u.side === 0 ? line + 1 : line - 1;
            const reachable = isMagic
                ? enemies
                : enemies.filter((e) => u.range === 'ranged' || e.x === line || (u.range === 'reach' && e.x === behind));
            const taunter = reachable.find((e) => r < (e.eff.get(K.taunt)?.a ?? 0));
            const t = taunter ?? pickTarget(u, reachable, team(u.side));
            const startShare = share(t);
            let flags = (isMagic ? FL.magic : 0) | (taunter ? FL.taunted : 0);

            // 5. Dodge.
            const dodge = t.eff.get(K.dodge);
            if (!isMagic && dodge && !u.eff.has(K.trueStrike) && strikeRoll(rs, slot(k === 0 ? 0 : 6)) < BigInt(Math.min(dodge.a, ec.dodgeCap))) {
                t.dodgeBonus = dodge.b;
                event({ kind, side: u.side, actor: u.slot, victimSide: t.side, victim: t.slot, flags: flags | FL.dodged, victimHpAfter: t.hp });
                return;
            }

            // 6. Damage.
            const { def, mdef } = defenceOf(u, t);
            let d = isMagic ? (u.st.int * 100n) / (100n + mdef) : (attackOf(u) * 100n) / (100n + def);
            if (d === 0n) d = 1n;

            let elem = elementMod(u.st.element, t.st.element);
            const tune = u.eff.get(K.elementTune);
            if (tune && BigInt(tune.a) === u.st.element) {
                if (elem === 115n) elem = BigInt(tune.b);
                else if (elem === 85n) elem = BigInt(tune.c);
            }
            if (((u.skill === SKILL_SAGE && isMagic) || u.eff.has(K.elementFloor)) && elem < 100n) elem = 100n;
            d = (d * elem) / 100n;

            const longShot = !isMagic && u.range === 'ranged' && t.x !== line;
            if (longShot) {
                d = (d * BigInt(tc.longShotPct)) / 100n;
                flags |= FL.longShot;
            }
            const lowHp = u.startHp > 0n && share(u) < BigInt(sc.furyHpThreshold);
            if (u.skill === SKILL_FURY && (lowHp || u.rallied)) {
                d = (d * BigInt(sc.furyDmgMult)) / 100n;
                flags |= FL.fury;
            }
            if (SUITED_TACTIC[u.temperament] === u.tactic) {
                d = (d * BigInt(tc.temperamentPct)) / 100n;
                flags |= FL.temperament;
            }
            const sideHits = hits[u.side] ?? [];
            const combo = sideHits[t.slot] ?? 0;
            if (combo > 0) d = (d * BigInt(100 + tc.comboStepPct * combo)) / 100n;
            if (t.mark !== null && t.mark.side === u.side && t.mark !== u) {
                d = (d * BigInt(tc.exposePct)) / 100n;
                t.mark = null;
                flags |= FL.exposed;
            }

            const swiftNeighbours = BigInt(neighbours(u).filter((n) => n.skill === SKILL_SWIFT).length);
            const critBase = 500n + (u.skill === SKILL_SWIFT ? BigInt(sc.swiftCritBonus) : 0n) + BigInt(tc.tailwindBps) * swiftNeighbours;
            const critCap = u.skill === SKILL_CUNNING ? BigInt(sc.cunningCritCap) : 3000n;
            const chance = critBase + 25n * u.st.int + BigInt(u.bonus[BK.critChance] ?? 0);
            const execute = u.eff.get(K.execute);
            const executing = execute !== undefined && startShare < BigInt(execute.b);
            const crit = strikeRoll(rs, critSlot) < (chance < critCap ? chance : critCap) || (executing && execute.c === 1);
            if (crit) {
                d = (d * BigInt(15000 + (u.eff.get(K.critPower)?.a ?? 0))) / BPS;
                flags |= FL.crit;
            }

            // The strike bonus, a signed sum.
            let bonus = u.bonus[BK.strike] ?? 0;
            if (executing) {
                flags |= FL.execute;
                if (execute.c === 0) bonus += execute.a;
            }
            const stun = u.eff.get(K.stun);
            if (stun && t.stunPending) bonus += stun.b;
            bonus += u.dodgeBonus;
            u.dodgeBonus = 0;
            bonus -= u.eff.get(K.unstoppable)?.a ?? 0;
            if (oneOnOne && (u.bonus[BK.duelStrike] ?? 0) > 0) {
                bonus += u.bonus[BK.duelStrike] ?? 0;
                flags |= FL.duelBonus;
            }
            if (bonus !== 0) d = (d * BigInt(Math.max(0, 10000 + bonus))) / BPS;

            // The target's cuts, then its block.
            d = (d * BigInt(10000 - cutsOf(t, isMagic))) / BPS;
            const block = t.eff.get(K.block);
            if (block) {
                let blk = (t.st.def * BigInt(block.a)) / BPS;
                if (block.b > 0 && strikeRoll(rs, slot(k === 0 ? 3 : 9)) < BigInt(block.b)) {
                    blk *= 2n;
                    flags |= FL.blockDoubled;
                }
                const most = (d * BigInt(ec.blockShareCap)) / BPS;
                if (blk > most) blk = most;
                d -= blk;
            }
            if (d === 0n) d = 1n;

            // 7. Bookkeeping.
            sideHits[t.slot] = combo + 1;
            if (crit && u.skill === SKILL_CUNNING) t.mark = u;

            const own = event({
                kind, side: u.side, actor: u.slot, victimSide: t.side, target: t.slot, victim: t.slot,
                flags, elementMult: Number(elem), combo,
            });

            // 8. Twin: two hits of a share each.
            const twin = u.eff.get(K.twin);
            const half = twin ? (d * BigInt(twin.a)) / BPS : d;
            const parts = twin ? [half > 0n ? half : 1n, half > 0n ? half : 1n] : [d];

            let dealt = 0n;
            let v = t;
            for (const part of parts) {
                if (!standing(t)) break;
                let h = part;
                // 9. A guardian's share, then the guard, then a whole reflection.
                const guardian = units.find((g) => g.side === t.side && standing(g) && isNeighbour(g, t) && g.eff.has(K.guardian));
                const link = guardian?.eff.get(K.guardian);
                const taken = guardian && link ? (h * BigInt(link.a)) / BPS : 0n;
                if (guardian && link && taken > 0n) {
                    h -= taken;
                    // The guardian takes its share cut by its own b, with none of its other cuts.
                    const hit = takeHit(guardian, (taken * BigInt(10000 - link.b)) / BPS);
                    guardian.lastHitBy = u;
                    const gFlags = afterDamage(guardian);
                    event({
                        kind: EV.guardian, side: u.side, actor: u.slot, victimSide: t.side, target: t.slot, victim: guardian.slot,
                        flags: gFlags, damage: hit.damage, absorbed: hit.absorbed, victimHpAfter: guardian.hp,
                    });
                }
                v = t;
                if (t.hp + t.shield <= h) {
                    const tank = units.find(
                        (g) => g !== t && g.side === t.side && standing(g) && g.skill === SKILL_TANK && !g.guarded && isNeighbour(g, t),
                    );
                    if (tank) {
                        tank.guarded = true;
                        v = tank;
                        own.flags |= FL.guarded;
                    }
                }
                const mirror = v.eff.get(K.spellMirror);
                if (isMagic && mirror && mirror.b === 1 && !v.mirrorWholeUsed) {
                    v.mirrorWholeUsed = true;
                    own.victim = v.slot;
                    own.victimHpAfter = v.hp;
                    const lost = takeOutside(u, h);
                    const rFlags = afterDamage(u);
                    event({ kind: EV.reflect, side: v.side, actor: v.slot, victimSide: u.side, victim: u.slot, flags: rFlags, damage: lost, victimHpAfter: u.hp });
                    return;
                }

                // 10. The hit, and Lifelink.
                const hit = takeHit(v, h);
                v.lastHitBy = u;
                own.damage += hit.damage;
                own.absorbed += hit.absorbed;
                dealt += h;
                if (u.skill === SKILL_BLOODLUST && !isMagic) {
                    let heal = (h * BigInt(sc.bloodlustBps)) / BPS;
                    if (heal > 0n) {
                        const healed = lowestShare([u, ...neighbours(u)]);
                        heal = (heal * BigInt(10000 - healCutOf(healed))) / BPS;
                        const topped = healed.hp + heal;
                        healed.hp = topped > healed.startHp ? healed.startHp : topped;
                        own.heal += heal;
                        own.healed = healed.slot;
                    }
                }

                // 11. Saves.
                own.flags |= afterDamage(v);
                own.victim = v.slot;
                own.victimHpAfter = v.hp;

                if (twin) {
                    const got = itemHeal(u, (h * BigInt(twin.b)) / BPS);
                    if (got > 0n) event({ kind: EV.lifesteal, side: u.side, actor: u.slot, victimSide: u.side, victim: u.slot, heal: got, healed: u.slot, victimHpAfter: u.hp });
                }
            }
            if (dealt === 0n) return;

            // 12. On hit, in order.
            const lifesteal = u.eff.get(K.lifesteal);
            if (lifesteal && (lifesteal.b === 2 || (lifesteal.b === 1) === isMagic)) {
                const got = itemHeal(u, (dealt * BigInt(Math.min(lifesteal.a, ec.lifestealCap))) / BPS);
                if (got > 0n) event({ kind: EV.lifesteal, side: u.side, actor: u.slot, victimSide: u.side, victim: u.slot, heal: got, healed: u.slot, victimHpAfter: u.hp });
            }

            const extra = u.eff.get(K.extraStrike);
            const stunChance = k === 0 ? (stun?.a ?? 0) : Math.max(stun?.a ?? 0, extra?.b ?? 0);
            const guardedFromStun = r < (v.eff.get(K.stunGuard)?.a ?? 0) || v.eff.has(K.unstoppable);
            const wardedFromSilence = v.eff.get(K.magicWard)?.b === 1;
            if (
                stunChance > 0 &&
                standing(v) &&
                !v.stunPending &&
                !guardedFromStun &&
                r - v.lastStun >= ec.stunGapRounds &&
                strikeRoll(rs, slot(k === 0 ? 1 : 7)) < BigInt(Math.min(stunChance, ec.stunCap))
            ) {
                v.stunPending = true;
                own.flags |= FL.stun;
                if (stun?.c === 1 && !wardedFromSilence) {
                    v.silence = Math.max(v.silence, 1);
                    own.flags |= FL.silence;
                }
            }

            const silence = u.eff.get(K.silence);
            if (silence && standing(v) && !wardedFromSilence && strikeRoll(rs, slot(k === 0 ? 2 : 8)) < BigInt(Math.min(silence.a, ec.silenceCap))) {
                v.silence = Math.max(v.silence, silence.b);
                own.flags |= FL.silence;
            }

            const slow = u.eff.get(K.slow);
            if (slow && slow.b > 0 && standing(v) && !v.eff.has(K.unstoppable)) {
                if (v.slow && v.slow.source === u && r <= v.slow.until) v.slow.stacks = Math.min(v.slow.stacks + 1, slow.b);
                else v.slow = { source: u, a: slow.a, most: slow.b, stacks: 1, until: 0 };
                v.slow.until = r + ec.slowRounds;
                own.flags |= FL.slow;
            }

            const brk = u.eff.get(K.armourBreak);
            if (brk && brk.b > 0 && standing(v)) {
                if (v.brk && v.brk.source === u && r <= v.brk.until) v.brk.stacks = Math.min(v.brk.stacks + 1, brk.b);
                else v.brk = { source: u, a: brk.a, c: brk.c, most: brk.b, stacks: 1, until: 0 };
                v.brk.until = r + ec.breakRounds;
                own.flags |= FL.armourBreak;
            }

            const burn = u.eff.get(K.burn);
            if (burn && standing(v)) {
                const amount = (dealt * BigInt(burn.a)) / BPS;
                if (amount > 0n) {
                    v.burn = { amount, until: r + ec.burnRounds, source: u };
                    own.flags |= FL.burn;
                }
            }

            const healCut = u.eff.get(K.healCut);
            if (healCut && standing(v)) {
                v.healCut = { bps: healCut.a, until: r + ec.healCutRounds };
                v.shield -= (v.shield * BigInt(healCut.b)) / BPS;
                own.flags |= FL.healCut;
            }

            if (!isMagic && standing(u)) {
                const thorns = v.eff.get(K.thorns);
                if (thorns) {
                    const lost = takeOutside(u, (dealt * BigInt(Math.min(thorns.a, ec.thornsCap))) / BPS);
                    const tFlags = afterDamage(u);
                    event({ kind: EV.thorns, side: v.side, actor: v.slot, victimSide: u.side, victim: u.slot, flags: tFlags, damage: lost, victimHpAfter: u.hp });
                }
                if (v.lastStandBurn > 0 && standing(u)) {
                    const amount = (dealt * BigInt(v.lastStandBurn)) / BPS;
                    if (amount > 0n) u.burn = { amount, until: r + ec.burnRounds, source: v };
                }
            }

            if (isMagic && standing(u)) {
                const mirror = v.eff.get(K.spellMirror);
                if (mirror && mirror.a > 0) {
                    const lost = takeOutside(u, (dealt * BigInt(Math.min(mirror.a, ec.mirrorCap))) / BPS);
                    const mFlags = afterDamage(u);
                    event({ kind: EV.spellMirror, side: v.side, actor: v.slot, victimSide: u.side, victim: u.slot, flags: mFlags, damage: lost, victimHpAfter: u.hp });
                }
            }

            areaFrom(u, v, isMagic);
        };

        for (let p = 0; p < order.length; p++) {
            const u = order[p];
            if (!u || !standing(u)) continue;
            if (!alive(otherSide(u.side))) break;
            if (u.stunPending) {
                u.stunPending = false;
                u.lastStun = r;
                event({ kind: EV.lostTurn, side: u.side, actor: u.slot, victimSide: u.side, victim: u.slot, flags: FL.stun, victimHpAfter: u.hp });
                continue;
            }
            strike(u, p, 0);
            const extra = u.eff.get(K.extraStrike);
            if (extra && extra.a > 0 && R % extra.a === 0 && standing(u) && alive(otherSide(u.side))) strike(u, p, 1);
        }
    }

    let attackerWins: boolean;
    if (alive(0) && !alive(1)) attackerWins = true;
    else if (alive(1) && !alive(0)) attackerWins = false;
    else attackerWins = sideShare(units, 0) > sideShare(units, 1);
    const winnerHp = units.filter((u) => u.side === (attackerWins ? 0 : 1)).reduce((sum, u) => sum + u.hp, 0n);

    return {
        result: { attackerWins, rounds: r, winnerHpRemaining: Number(winnerHp > 0xffffn ? 0xffffn : winnerHp) },
        log,
        startHp: [bySide(units, 0, (u) => u.startHp), bySide(units, 1, (u) => u.startHp)],
        finalHp: [bySide(units, 0, (u) => u.hp), bySide(units, 1, (u) => u.hp)],
    };
}

function makeUnit(f: EffectFighter, side: Side, slot: number, sc: SkillConfig): Unit {
    if (!f.attrs) throw new Error(`side ${side} slot ${slot}: a layout 5 fighter needs its resolved attributes`);
    const eff = new Map<number, Eff>();
    const bonus = new Array<number>(MAX_BONUS_KIND + 1).fill(0);
    for (const e of f.effects) {
        if (e.kind !== 0) eff.set(e.kind, { a: e.a, b: e.b, c: e.c });
        if (e.bonusKind !== 0) bonus[e.bonusKind] = (bonus[e.bonusKind] ?? 0) + e.bonus;
    }
    // Layout 4's stats, the flat gear bonus, the share raises, then the skill multipliers.
    const st = { ...f.attrs };
    applyBonus(st, f.bonus);
    const raise = (value: bigint, kind: number) => {
        const by = bonus[kind] ?? 0;
        return by > 0 ? toUint16((value * BigInt(10000 + by)) / BPS) : value;
    };
    st.hp = raise(st.hp, BONUS_KINDS.hp);
    st.atk = raise(st.atk, BONUS_KINDS.atk);
    st.def = raise(st.def, BONUS_KINDS.def);
    st.int = raise(st.int, BONUS_KINDS.int);
    st.mdef = raise(st.mdef, BONUS_KINDS.mdef);
    if (f.skill === SKILL_TANK) st.hp = toUint16((st.hp * BigInt(sc.tankHpMult)) / 100n);
    if (f.skill === SKILL_SHELL) st.def = toUint16((st.def * BigInt(sc.shellDefMult)) / 100n);
    if (f.skill === SKILL_SAGE) st.mdef = toUint16((st.mdef * BigInt(sc.sageMdefMult)) / 100n);
    return {
        side, slot, skill: f.skill, tactic: f.tactic, range: f.range, temperament: f.temperament, spd: BigInt(f.speed),
        st, x: side === 0 ? f.col : 5 - f.col, row: f.row, hp: st.hp, startHp: st.hp,
        lastHitBy: null, guarded: false, secondChanceSpent: false, rallied: false, mark: null,
        eff, bonus, shield: 0n, burn: null, stunPending: false, lastStun: -1000, silence: 0, slow: null, brk: null,
        healCut: null, healed: 0n, outside: 0n, lostThisRound: 0n, lostLastRound: 0n, dodgeBonus: 0,
        secondLifeUsed: false, lifeCut: 0, lifeCutUntil: -1, barrierRenewed: false, lastStandUsed: false,
        lastStandBurn: 0, mirrorWholeUsed: false,
    };
}

/** Throws unless every fighter's effects are well formed and no pet wears two of one kind. */
export function assertEffects(team: readonly EffectFighter[], label: string): void {
    team.forEach((f, i) => {
        const where = `${label}[${i}]`;
        if (!Array.isArray(f.effects)) throw new Error(`${where}: effects must be a list`);
        const kinds = new Set<number>();
        for (const e of f.effects) assertItemEffect(e, where, kinds);
    });
}

/** Throws unless `e` is a well-formed effect row; `kinds` collects the kinds already worn. */
export function assertItemEffect(e: ItemEffect, where: string, kinds?: Set<number>): void {
    if (!Number.isInteger(e.kind) || e.kind < 0 || e.kind > MAX_EFFECT_KIND) throw new Error(`${where}: unknown effect kind ${e.kind}`);
    if (!Number.isInteger(e.bonusKind) || e.bonusKind < 0 || e.bonusKind > MAX_BONUS_KIND) throw new Error(`${where}: unknown bonus kind ${e.bonusKind}`);
    if (e.kind === 0 && e.bonusKind === 0) throw new Error(`${where}: an effect row needs an effect or a bonus`);
    for (const field of ['a', 'b', 'c', 'bonus'] as const) {
        const value = e[field];
        if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new Error(`${where}: ${field} must be a u16, got ${value}`);
    }
    if (e.kind === EFFECT_KINDS.healCut && e.a > 10000) throw new Error(`${where}: a heal cut is at most 10000`);
    if (e.kind === EFFECT_KINDS.guardian && e.b > 10000) throw new Error(`${where}: a guardian's cut is at most 10000`);
    if (e.kind === EFFECT_KINDS.elementTune && e.a > 5) throw new Error(`${where}: an element is 0 to 5`);
    if (kinds && e.kind !== 0) {
        if (kinds.has(e.kind)) throw new Error(`${where}: two items of effect kind ${e.kind}`);
        kinds.add(e.kind);
    }
}

function compareTurn(a: Unit, b: Unit, speeds: Map<Unit, bigint>): number {
    const sa = speeds.get(a) ?? 0n;
    const sb = speeds.get(b) ?? 0n;
    if (sa !== sb) return sa > sb ? -1 : 1;
    const shellA = a.skill === SKILL_SHELL ? 1 : 0;
    const shellB = b.skill === SKILL_SHELL ? 1 : 0;
    if (shellA !== shellB) return shellA - shellB;
    if (a.st.int !== b.st.int) return a.st.int > b.st.int ? -1 : 1;
    const swiftA = a.skill === SKILL_SWIFT ? 0 : 1;
    const swiftB = b.skill === SKILL_SWIFT ? 0 : 1;
    if (swiftA !== swiftB) return swiftA - swiftB;
    if (a.side !== b.side) return a.side - b.side;
    return a.slot - b.slot;
}

function pickTarget(u: Unit, reachable: Unit[], ownSide: Unit[]): Unit {
    switch (u.tactic) {
        case 'breaker':
            return reachable.reduce((best, e) => (e.st.int > best.st.int ? e : best));
        case 'hunter': {
            const prey = reachable.filter((e) => elementMod(u.st.element, e.st.element) === 115n);
            return lowestShare(prey.length > 0 ? prey : reachable);
        }
        case 'bodyguard': {
            const hitter = lowestShare(ownSide).lastHitBy;
            return hitter && reachable.includes(hitter) ? hitter : lowestShare(reachable);
        }
        case 'focus':
            return lowestShare(reachable);
    }
}

function lowestShare(list: Unit[]): Unit {
    return list.reduce((best, u) => (share(u) < share(best) ? u : best));
}

function share(u: Unit): bigint {
    return (u.hp * 10000n) / u.startHp;
}

function isNeighbour(a: Unit, b: Unit): boolean {
    return a !== b && a.side === b.side && Math.abs(a.x - b.x) + Math.abs(a.row - b.row) === 1;
}

function distance(a: Unit, b: Unit): number {
    return Math.abs(a.x - b.x) + Math.abs(a.row - b.row);
}

function otherSide(side: Side): Side {
    return side === 0 ? 1 : 0;
}

function sideShare(units: Unit[], side: Side): bigint {
    const own = units.filter((u) => u.side === side);
    const hp = own.reduce((sum, u) => sum + u.hp, 0n);
    const start = own.reduce((sum, u) => sum + u.startHp, 0n);
    return (hp * 10000n) / start;
}

function bySide(units: Unit[], side: Side, pick: (u: Unit) => bigint): bigint[] {
    return units.filter((u) => u.side === side).map(pick);
}
