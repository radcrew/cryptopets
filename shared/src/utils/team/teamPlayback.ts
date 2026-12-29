import {
    type AttrBonus,
    applyBonus,
    bonusFromEquipment,
    type EffectEvent,
    type EffectsOutcome,
    EVENT_FLAGS,
    hashEffectsCombatLog,
    hashTeamCombatLog,
    NO_SLOT,
    SKILL_SHELL,
    SKILL_SWIFT,
    type Tactic,
    type TeamBattleReceipt,
    type TeamOutcome,
    type GeneSet,
} from '@cryptopets/protocol';
import type { PetChain } from '../../types/pet';
import { describeEffect, eventStaging, type PlaybackEffect, playbackEffect } from '../effectsPlayback';
import { battleStats } from '../pets/battleStats';

/** Re-exported so screens can name a tactic, and size a team, without depending on the protocol package. */
export type { Tactic } from '@cryptopets/protocol';
export { SQUAD_SIZE } from '@cryptopets/protocol';

/**
 * Team battle playback, platform-neutral (docs/plan-team-battles-3v3.md, Phase 5).
 *
 * Turns a signed team receipt and its served combat log into what a screen draws: the six
 * fighters on the 6×3 board, and one frame per strike with every fighter's HP after it. Web and
 * mobile both render from this, so neither re-derives a fight rule on its own.
 *
 * Nothing here simulates. The frames are read off the log the backend computed and signed, and
 * `buildTeamPlayback` refuses a log that does not hash to the receipt's `combatLogHash`, so what
 * is played back is the fight that was signed rather than a story that merely ends the same way.
 */

/** One fighter as the board shows it. `side` 0 attacks; `slot` is its index on that side. */
export interface TeamFighterView {
    side: 0 | 1;
    slot: number;
    petId: string;
    owner: string;
    dna: string;
    level: number;
    rarity: number;
    skill: number;
    tactic: Tactic;
    /** Own-zone column (0 back, 2 front) and row, as placed. */
    col: number;
    row: number;
    /** Board column, 0 (attacker back) to 5 (defender back). */
    x: number;
    startHp: number;
}

/** One strike, with the log's 64-bit values as plain numbers (HP and damage fit easily). */
export interface TeamStrikeView {
    round: number;
    side: 0 | 1;
    actor: number;
    target: number;
    victim: number;
    isMagic: boolean;
    crit: boolean;
    damage: number;
    elementMult: number;
    combo: number;
    longShot: boolean;
    furyTriggered: boolean;
    temperament: boolean;
    exposed: boolean;
    guarded: boolean;
    secondChance: boolean;
    knockedOut: boolean;
    heal: number;
    healed: number | null;
    victimHpAfter: number;
    /** Under ruleset layout 5, the event this came from: a strike, or a burn, a heal and the like. */
    effect?: PlaybackEffect;
}

export interface TeamPlaybackFrame {
    strike: TeamStrikeView;
    /** Every fighter's HP after this strike, by side then slot. */
    hp: [number[], number[]];
}

export interface TeamPlayback {
    fighters: [TeamFighterView[], TeamFighterView[]];
    frames: TeamPlaybackFrame[];
}

/** The combat log as `GET /api/battle/:id/combat-log` serves a team battle's: bigints as strings.
 *  Under ruleset layout 5 the entries are combat log version 3's events. */
export interface TeamCombatLogWire {
    startHp: (string | number)[][];
    log: Record<string, unknown>[];
}

/** Thrown when the served log is not the one the receipt signed. */
export class CombatLogMismatchError extends Error {}

export function buildTeamPlayback(receipt: TeamBattleReceipt, combatLog: TeamCombatLogWire): TeamPlayback {
    const startHp: [bigint[], bigint[]] = [
        (combatLog.startHp[0] ?? []).map((hp) => BigInt(hp)),
        (combatLog.startHp[1] ?? []).map((hp) => BigInt(hp)),
    ];
    const result = { attackerWins: receipt.result.attackerWon, rounds: receipt.result.rounds, winnerHpRemaining: receipt.result.winnerHpRemaining };
    let strikes: TeamStrikeView[];
    let hash: string;
    // Told apart by shape; the hash below is what decides. A log read as the wrong version
    // cannot hash to the receipt, so a wrong guess is refused rather than played.
    if (isEventLog(combatLog.log)) {
        const events = combatLog.log.map(toEvent);
        const outcome: EffectsOutcome = { result, startHp, finalHp: [[], []], log: events };
        hash = hashEffectsCombatLog(outcome);
        strikes = events.map(eventToStrike);
    } else {
        strikes = combatLog.log.map(toStrike);
        const outcome: TeamOutcome = {
            result,
            startHp,
            finalHp: [[], []],
            log: strikes.map((s) => ({ ...s, damage: BigInt(s.damage), heal: BigInt(s.heal), victimHpAfter: BigInt(s.victimHpAfter) })),
        };
        hash = hashTeamCombatLog(outcome);
    }
    if (hash.toLowerCase() !== receipt.combatLogHash.toLowerCase()) {
        throw new CombatLogMismatchError(`combat log hashes to ${hash}, but the receipt signed ${receipt.combatLogHash}`);
    }

    const attackers = receipt.snapshot.attackers.map((m, slot) => fighterView(0, slot, m, Number(startHp[0][slot] ?? 0n)));
    const defenders = receipt.snapshot.roster.map((m, slot) => fighterView(1, slot, m, Number(startHp[1][slot] ?? 0n)));

    const hp: [number[], number[]] = [attackers.map((f) => f.startHp), defenders.map((f) => f.startHp)];
    const frames = strikes.map((strike) => {
        // A layout 5 event names the side it reached; a strike before it always reached the enemy.
        const reached = strike.effect ? strike.effect.victimSide : strike.side === 0 ? 1 : 0;
        if (strike.victim !== NO_SLOT) hp[reached][strike.victim] = strike.victimHpAfter;
        // A strike's Lifelink heal goes to the striker's side, topped at its starting HP. A heal
        // event already records the healed pet's HP as its victim's.
        if (strike.healed !== null && eventStaging(strike.effect) === 'strike') {
            const own = strike.side;
            const start = (own === 0 ? attackers : defenders)[strike.healed]?.startHp ?? 0;
            hp[own][strike.healed] = Math.min(start, (hp[own][strike.healed] ?? 0) + strike.heal);
        }
        return { strike, hp: [[...hp[0]], [...hp[1]]] as [number[], number[]] };
    });
    return { fighters: [attackers, defenders], frames };
}

export interface TeamBattleSummary {
    attackerWon: boolean;
    rounds: number;
    /** Damage dealt, by side then slot. */
    damage: [number[], number[]];
    /** Knockouts landed, by side then slot. */
    knockouts: [number[], number[]];
    /** The fighter who dealt the most damage on the winning side, or null with no strikes. */
    mvp: { side: 0 | 1; slot: number } | null;
}

export function summarizeTeamBattle(playback: TeamPlayback, attackerWon: boolean): TeamBattleSummary {
    const damage: [number[], number[]] = [playback.fighters[0].map(() => 0), playback.fighters[1].map(() => 0)];
    const knockouts: [number[], number[]] = [playback.fighters[0].map(() => 0), playback.fighters[1].map(() => 0)];
    for (const { strike } of playback.frames) {
        // A layout 5 event with no actor (none is written today, but the log allows one) credits nobody.
        if (strike.actor === NO_SLOT) continue;
        damage[strike.side][strike.actor] = (damage[strike.side][strike.actor] ?? 0) + strike.damage;
        if (strike.knockedOut) knockouts[strike.side][strike.actor] = (knockouts[strike.side][strike.actor] ?? 0) + 1;
    }
    const winner: 0 | 1 = attackerWon ? 0 : 1;
    let mvp: TeamBattleSummary['mvp'] = null;
    damage[winner].forEach((dealt, slot) => {
        if (dealt > 0 && (mvp === null || dealt > (damage[winner][mvp.slot] ?? 0))) mvp = { side: winner, slot };
    });
    const rounds = playback.frames.length > 0 ? (playback.frames[playback.frames.length - 1]?.strike.round ?? 0) + 1 : 0;
    return { attackerWon, rounds, damage, knockouts, mvp };
}

/**
 * One line for a strike, naming who hit whom and every rule that fired. `name` maps a fighter
 * to its display name; the default uses the pet id.
 */
export function describeStrike(strike: TeamStrikeView, name: (side: 0 | 1, slot: number) => string = (s, i) => `${s === 0 ? 'Attacker' : 'Defender'} ${i + 1}`): string {
    // Under layout 5, every event but a plain strike has its own sentence.
    const event = strike.effect ? describeEffect(strike.effect, strike, name) : null;
    if (event) return knockoutLine(event, strike, name);
    const enemy: 0 | 1 = strike.side === 0 ? 1 : 0;
    const actor = name(strike.side, strike.actor);
    const target = name(enemy, strike.target);
    const tags = [
        strike.isMagic ? 'magic' : null,
        strike.crit ? 'critical' : null,
        strike.combo > 0 ? `combo ×${strike.combo + 1}` : null,
        strike.exposed ? 'exposed' : null,
        strike.longShot ? 'long shot' : null,
        strike.furyTriggered ? 'fury' : null,
        strike.temperament ? 'in its element' : null,
    ].filter(Boolean);
    let line = `${actor} hits ${target} for ${strike.damage}${tags.length > 0 ? ` (${tags.join(', ')})` : ''}.`;
    if (strike.guarded) line += ` ${name(enemy, strike.victim)} takes the hit for ${target}.`;
    if (strike.secondChance) line += ` ${name(enemy, strike.victim)} survives on 1 HP.`;
    if (strike.knockedOut) line += ` ${name(enemy, strike.victim)} is knocked out.`;
    if (strike.healed !== null && strike.heal > 0) line += ` ${name(strike.side, strike.healed)} heals ${strike.heal}.`;
    if (strike.effect && strike.effect.flags & EVENT_FLAGS.dodged) line = `${actor} swings at ${target}, who dodges.`;
    return line;
}

/** An event's sentence, with the save or the knockout it ended on. */
function knockoutLine(line: string, strike: TeamStrikeView, name: (side: 0 | 1, slot: number) => string): string {
    const effect = strike.effect!;
    if (effect.victim === NO_SLOT) return line;
    const victim = name(effect.victimSide, effect.victim);
    if (effect.flags & EVENT_FLAGS.secondLife) return `${line} ${victim} rises again.`;
    if (strike.secondChance) return `${line} ${victim} survives on 1 HP.`;
    if (strike.knockedOut) return `${line} ${victim} is knocked out.`;
    return line;
}

/** A pet as the squad builder knows it, before any battle exists. */
export interface SquadPreviewPet {
    /** EVM pets fight under the Attributes 2.0 rules (SPD first); absent reads as Solana's. */
    chain?: PetChain | null;
    dna: bigint;
    rarity: number;
    level: number;
    skill: number;
    equipment?: readonly AttrBonus[];
    trained?: GeneSet | null;
    bond?: number | null;
}

/**
 * The order a squad acts in among itself. Under the Attributes 2.0 rules (an EVM pet) the
 * higher SPD acts first; then, as before, pets without Shell before Shell pets, then higher
 * INT, then Swift, then the lower slot. Returns slot indices. It orders one squad, which is
 * the part of the order the attacker controls.
 */
export function previewSquadTurnOrder(pets: readonly SquadPreviewPet[]): number[] {
    const stats = pets.map((pet) => {
        const attrs = battleStats(pet);
        applyBonus(attrs, bonusFromEquipment(pet.equipment));
        return attrs;
    });
    const ints = stats.map((s) => s.int);
    return pets
        .map((_pet, slot) => slot)
        .sort((a, b) => {
            const pa = pets[a]!;
            const pb = pets[b]!;
            const sa = stats[a]!.spd;
            const sb = stats[b]!.spd;
            if (sa !== null && sb !== null && sa !== sb) return sa > sb ? -1 : 1;
            const shell = Number(pa.skill === SKILL_SHELL) - Number(pb.skill === SKILL_SHELL);
            if (shell !== 0) return shell;
            const ia = ints[a]!;
            const ib = ints[b]!;
            if (ia !== ib) return ia > ib ? -1 : 1;
            const swift = Number(pb.skill === SKILL_SWIFT) - Number(pa.skill === SKILL_SWIFT);
            if (swift !== 0) return swift;
            return a - b;
        });
}

function fighterView(
    side: 0 | 1,
    slot: number,
    member: TeamBattleReceipt['snapshot']['attackers'][number],
    startHp: number,
): TeamFighterView {
    const { pet } = member;
    return {
        side,
        slot,
        petId: pet.petId.toString(),
        owner: pet.owner,
        dna: pet.dna.toString(),
        level: pet.level,
        rarity: pet.rarity,
        skill: pet.skill,
        tactic: member.tactic,
        col: member.col,
        row: member.row,
        x: side === 0 ? member.col : 5 - member.col,
        startHp,
    };
}

function toStrike(raw: Record<string, unknown>): TeamStrikeView {
    const n = (key: string) => Number(raw[key] ?? 0);
    const b = (key: string) => Boolean(raw[key]);
    const healed = raw.healed;
    return {
        round: n('round'),
        side: n('side') === 0 ? 0 : 1,
        actor: n('actor'),
        target: n('target'),
        victim: n('victim'),
        isMagic: b('isMagic'),
        crit: b('crit'),
        damage: n('damage'),
        elementMult: n('elementMult'),
        combo: n('combo'),
        longShot: b('longShot'),
        furyTriggered: b('furyTriggered'),
        temperament: b('temperament'),
        exposed: b('exposed'),
        guarded: b('guarded'),
        secondChance: b('secondChance'),
        knockedOut: b('knockedOut'),
        heal: n('heal'),
        healed: healed === null || healed === undefined || Number(healed) < 0 ? null : Number(healed),
        victimHpAfter: n('victimHpAfter'),
    };
}

/** True for combat log version 3's events, which carry a kind and the side they reached. */
function isEventLog(log: Record<string, unknown>[]): boolean {
    const first = log[0];
    return first !== undefined && typeof first.kind === 'number' && typeof first.victimSide === 'number';
}

function toEvent(raw: Record<string, unknown>): EffectEvent {
    const n = (key: string) => Number(raw[key] ?? 0);
    const big = (key: string) => BigInt((raw[key] as string | number | undefined) ?? 0);
    const healed = raw.healed;
    return {
        round: n('round'),
        kind: n('kind'),
        side: n('side') === 0 ? 0 : 1,
        actor: n('actor'),
        victimSide: n('victimSide') === 0 ? 0 : 1,
        target: n('target'),
        victim: n('victim'),
        flags: n('flags'),
        damage: big('damage'),
        absorbed: big('absorbed'),
        elementMult: n('elementMult'),
        combo: n('combo'),
        heal: big('heal'),
        healed: healed === null || healed === undefined || Number(healed) < 0 ? null : Number(healed),
        victimHpAfter: big('victimHpAfter'),
    };
}

/** A layout 5 event in the strike shape the team screens play, with the event attached. */
function eventToStrike(e: EffectEvent): TeamStrikeView {
    const flag = (bit: number) => (e.flags & bit) !== 0;
    return {
        round: e.round,
        side: e.side,
        actor: e.actor,
        target: e.target,
        victim: e.victim,
        isMagic: flag(EVENT_FLAGS.magic),
        crit: flag(EVENT_FLAGS.crit),
        damage: Number(e.damage),
        elementMult: e.elementMult,
        combo: e.combo,
        longShot: flag(EVENT_FLAGS.longShot),
        furyTriggered: flag(EVENT_FLAGS.fury),
        temperament: flag(EVENT_FLAGS.temperament),
        exposed: flag(EVENT_FLAGS.exposed),
        guarded: flag(EVENT_FLAGS.guarded),
        secondChance: flag(EVENT_FLAGS.secondChance),
        knockedOut: flag(EVENT_FLAGS.knockedOut),
        heal: Number(e.heal),
        healed: e.healed,
        victimHpAfter: Number(e.victimHpAfter),
        effect: playbackEffect(e),
    };
}
