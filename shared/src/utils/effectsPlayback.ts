import {
    EVENT_FLAGS,
    EVENT_KINDS,
    type EffectEvent,
    type EffectsOutcome,
    NO_SLOT,
    type SimResult,
    type StrikeLogEntry,
} from '@cryptopets/protocol';

/**
 * Playback for battles under ruleset layout 5, the Pulse Armory (docs/battle-protocol.md §F, "Item
 * effects: ruleset layout 5"), platform-neutral so the web app and mobile show one fight alike.
 *
 * A layout 5 fight is a log of events (combat log version 3), not of strikes: a burn ticks at the
 * start of a round, thorns answer a blow, a medic heals a teammate. The screens already play the
 * duel's strike log and the team's strike frames, so each event is carried into those shapes with
 * what it is attached (`effect`), and `eventStaging` says how a screen should show it: only a
 * strike is an attack, and everything else happens to a pet where it stands.
 *
 * Nothing here simulates. The events come from the replay the receipt's checks ran, or from a
 * served log that hashed to the receipt, so this only changes how they are drawn.
 */

/** The event kinds and flags, re-exported so a screen can name one without the protocol package. */
export { EVENT_FLAGS, EVENT_KINDS } from '@cryptopets/protocol';

/** What a layout 5 event adds to an entry a screen plays. */
export interface PlaybackEffect {
    /** The event's kind (`EVENT_KINDS`). */
    kind: number;
    /** Every flag that fired (`EVENT_FLAGS`). */
    flags: number;
    /** Damage a shield took instead of HP. */
    absorbed: number;
    /** The side and slot of the pet the event reached; slot `NO_SLOT` when it reached none. */
    victimSide: 0 | 1;
    victim: number;
}

/** A duel strike log entry, with the effect it came from under layout 5. */
export type DuelPlaybackEntry = StrikeLogEntry & { effect?: PlaybackEffect };

/** A duel's fight, as the duel screens play it. */
export interface DuelPlayback {
    result: SimResult;
    log: DuelPlaybackEntry[];
    startHp1: bigint;
    startHp2: bigint;
}

/**
 * How a screen shows an event:
 * - `strike`: an attack, made the attacker's own way (a strike or an extra strike).
 * - `spill`: a strike's damage carried on to another pet (an area or volley hit, or the share a
 *   guardian took over), which lands where that pet stands rather than as a second attack.
 * - `aura`: damage with no blow behind it (a burn, decay or blast).
 * - `return`: damage sent back by what was struck (thorns, a spell mirror, a whole reflection).
 * - `heal`: health restored (regeneration, a medic, lifesteal).
 * - `status`: nothing changes hands (a cleanse, a lost turn, a fizzled spell).
 */
export type EventStaging = 'strike' | 'spill' | 'aura' | 'return' | 'heal' | 'status';

const STAGING: Record<number, EventStaging> = {
    [EVENT_KINDS.strike]: 'strike',
    [EVENT_KINDS.extraStrike]: 'strike',
    [EVENT_KINDS.area]: 'spill',
    [EVENT_KINDS.volley]: 'spill',
    [EVENT_KINDS.guardian]: 'spill',
    [EVENT_KINDS.burn]: 'aura',
    [EVENT_KINDS.decay]: 'aura',
    [EVENT_KINDS.blast]: 'aura',
    [EVENT_KINDS.thorns]: 'return',
    [EVENT_KINDS.spellMirror]: 'return',
    [EVENT_KINDS.reflect]: 'return',
    [EVENT_KINDS.regeneration]: 'heal',
    [EVENT_KINDS.medic]: 'heal',
    [EVENT_KINDS.lifesteal]: 'heal',
    [EVENT_KINDS.cleanse]: 'status',
    [EVENT_KINDS.lostTurn]: 'status',
    [EVENT_KINDS.fizzle]: 'status',
};

/** How to show an entry; one without an effect is a strike from an earlier layout. */
export const eventStaging = (effect: PlaybackEffect | undefined): EventStaging =>
    effect ? (STAGING[effect.kind] ?? 'status') : 'strike';

const EVENT_WORDS: Record<number, string> = {
    [EVENT_KINDS.extraStrike]: 'Extra strike',
    [EVENT_KINDS.area]: 'Splash',
    [EVENT_KINDS.volley]: 'Volley',
    [EVENT_KINDS.guardian]: 'Guardian',
    [EVENT_KINDS.burn]: 'Burn',
    [EVENT_KINDS.decay]: 'Decay',
    [EVENT_KINDS.blast]: 'Blast',
    [EVENT_KINDS.thorns]: 'Thorns',
    [EVENT_KINDS.spellMirror]: 'Mirrored',
    [EVENT_KINDS.reflect]: 'Reflected',
    [EVENT_KINDS.regeneration]: 'Regenerate',
    [EVENT_KINDS.medic]: 'Medic',
    [EVENT_KINDS.lifesteal]: 'Lifesteal',
    [EVENT_KINDS.cleanse]: 'Cleansed',
    [EVENT_KINDS.lostTurn]: 'Stunned',
    [EVENT_KINDS.fizzle]: 'Fizzled',
};

/**
 * The word an event pops with, or null when the strike's own label says enough. A save or a
 * status the blow set off comes first, since it is what changed the fight; then what kind of
 * event it was.
 */
export function effectLabel(effect: PlaybackEffect | undefined): string | null {
    if (!effect) return null;
    const f = effect.flags;
    if (f & EVENT_FLAGS.dodged) return 'Dodged';
    if (f & EVENT_FLAGS.secondLife) return 'Second life';
    if (f & EVENT_FLAGS.lastStand) return 'Last stand';
    if (f & EVENT_FLAGS.execute) return 'Execute';
    if (eventStaging(effect) === 'strike') {
        if (f & EVENT_FLAGS.stun) return 'Stun';
        if (f & EVENT_FLAGS.silence) return 'Silenced';
        if (f & EVENT_FLAGS.blockDoubled) return 'Blocked';
        if (f & EVENT_FLAGS.armourBreak) return 'Armour break';
        if (f & EVENT_FLAGS.healCut) return 'Wounded';
        if (f & EVENT_FLAGS.burn) return 'Ignite';
        if (f & EVENT_FLAGS.slow) return 'Slowed';
    }
    return EVENT_WORDS[effect.kind] ?? null;
}

/** What an event attaches to the entry a screen plays. */
export const playbackEffect = (e: EffectEvent): PlaybackEffect => ({
    kind: e.kind,
    flags: e.flags,
    absorbed: Number(e.absorbed),
    victimSide: e.victimSide,
    victim: e.victim,
});

/**
 * A layout 5 duel as the duel screens play it: one entry per event, `attacker` the side the event
 * came from, and both pets' HP after it. HP follows the event's own record of the pet it reached,
 * and a strike's Lifelink heal is added to the striker up to its starting HP, as the engine tops it.
 */
export function duelPlaybackFromEffects(outcome: EffectsOutcome): DuelPlayback {
    const start = [outcome.startHp[0][0] ?? 0n, outcome.startHp[1][0] ?? 0n];
    const hp = [...start];
    const log = outcome.log.map((e): DuelPlaybackEntry => {
        const effect = playbackEffect(e);
        if (e.victim !== NO_SLOT) hp[e.victimSide] = e.victimHpAfter;
        if (eventStaging(effect) === 'strike' && e.healed !== null && e.heal > 0n) {
            const healed = hp[e.side]! + e.heal;
            hp[e.side] = healed > start[e.side]! ? start[e.side]! : healed;
        }
        return {
            round: e.round,
            attacker: e.side === 0 ? 1 : 2,
            isMagic: (e.flags & EVENT_FLAGS.magic) !== 0,
            crit: (e.flags & EVENT_FLAGS.crit) !== 0,
            damage: e.damage,
            heal: e.heal,
            elementMult: e.elementMult,
            furyTriggered: (e.flags & EVENT_FLAGS.fury) !== 0,
            rebirthTriggered: (e.flags & EVENT_FLAGS.secondChance) !== 0,
            hp1After: hp[0]!,
            hp2After: hp[1]!,
            effect,
        };
    });
    return {
        result: { firstWins: outcome.result.attackerWins, rounds: outcome.result.rounds, winnerHpRemaining: outcome.result.winnerHpRemaining },
        log,
        startHp1: start[0]!,
        startHp2: start[1]!,
    };
}

/** The parts of an entry a sentence about it needs, in either log's terms. */
export interface EffectFacts {
    /** The side the event came from, and its actor's slot (`NO_SLOT` for none). */
    side: 0 | 1;
    actor: number;
    target: number;
    damage: bigint | number;
    heal: bigint | number;
}

const CLEARED: [number, string][] = [
    [EVENT_FLAGS.stun, 'its stun'],
    [EVENT_FLAGS.slow, 'its slow'],
    [EVENT_FLAGS.burn, 'its burn'],
];

/**
 * One sentence for an event that is not a plain strike, or null for a plain strike, which its
 * screen already words with its own tags. `name` gives a fighter's display name by side and slot.
 */
export function describeEffect(effect: PlaybackEffect, facts: EffectFacts, name: (side: 0 | 1, slot: number) => string): string | null {
    const enemy: 0 | 1 = facts.side === 0 ? 1 : 0;
    const actor = facts.actor === NO_SLOT ? 'An effect' : name(facts.side, facts.actor);
    const victim = effect.victim === NO_SLOT ? 'nobody' : name(effect.victimSide, effect.victim);
    const damage = `${facts.damage}`;
    const shield = effect.absorbed > 0 ? ` (${effect.absorbed} on its shield)` : '';
    switch (effect.kind) {
        case EVENT_KINDS.extraStrike:
            return `${actor} strikes again: ${victim} takes ${damage}${shield}.`;
        case EVENT_KINDS.area:
            return `${actor}'s blow spills onto ${victim} for ${damage}${shield}.`;
        case EVENT_KINDS.volley:
            return `${actor}'s volley hits ${victim} for ${damage}${shield}.`;
        case EVENT_KINDS.guardian:
            return `${victim} takes ${damage} of the blow meant for ${name(enemy, facts.target)}${shield}.`;
        case EVENT_KINDS.burn:
            return `${victim} burns for ${damage}.`;
        case EVENT_KINDS.decay:
            return `${victim} decays for ${damage}.`;
        case EVENT_KINDS.blast:
            return `${victim} is caught in a blast for ${damage}.`;
        case EVENT_KINDS.thorns:
            return `${actor}'s thorns hit ${victim} for ${damage}.`;
        case EVENT_KINDS.spellMirror:
            return `${actor} sends part of the spell back at ${victim} for ${damage}.`;
        case EVENT_KINDS.reflect:
            return `${actor} sends the whole strike back at ${victim} for ${damage}.`;
        case EVENT_KINDS.regeneration:
            return `${victim} regenerates ${facts.heal} HP.`;
        case EVENT_KINDS.medic:
            return `${actor} patches up ${victim} for ${facts.heal} HP.`;
        case EVENT_KINDS.lifesteal:
            return `${victim} drinks ${facts.heal} HP from the blow.`;
        case EVENT_KINDS.cleanse: {
            const what = CLEARED.filter(([bit]) => effect.flags & bit).map(([, word]) => word);
            return `${victim} shakes off ${what.length > 0 ? what.join(' and ') : 'what held it'}.`;
        }
        case EVENT_KINDS.lostTurn:
            return `${victim} is stunned and loses its turn.`;
        case EVENT_KINDS.fizzle:
            return `${actor}'s spell fizzles.`;
        default:
            return null;
    }
}

/**
 * The pet an entry happens to, where its impact and its pop belong: the one it reached, or, for
 * an event that reached nobody (a fizzled spell), the pet it came from. Without an effect, a
 * strike from an earlier layout, it is the struck enemy.
 */
export function eventSpot(e: { side: 0 | 1; actor: number; victim: number; effect?: PlaybackEffect }): { side: 0 | 1; slot: number } {
    if (!e.effect) return { side: e.side === 0 ? 1 : 0, slot: e.victim };
    if (e.effect.victim === NO_SLOT) return { side: e.side, slot: e.actor };
    return { side: e.effect.victimSide, slot: e.effect.victim };
}
