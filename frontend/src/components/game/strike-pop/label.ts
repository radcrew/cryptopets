import { effectLabel, eventStaging, type PlaybackEffect } from '@shared/core';

/**
 * The one word that pops above a strike's damage number, or null for a plain hit.
 *
 * Takes the flags both combat logs share (duel `StrikeLogEntry`, team `TeamStrikeLogEntry`),
 * each optional because a duel has no guards or combos. When several apply, the most
 * dramatic wins: a critical hit is the headline even when it was also super effective.
 */
export type StrikeFlags = {
    crit: boolean;
    elementMult: number;
    furyTriggered?: boolean;
    rebirthTriggered?: boolean;
    secondChance?: boolean;
    guarded?: boolean;
    exposed?: boolean;
    combo?: number;
    longShot?: boolean;
};

export const strikeLabel = (s: StrikeFlags): string | null => {
    if (s.crit) return 'Critical';
    if (s.guarded) return 'Guarded';
    if (s.exposed) return 'Exposed';
    if (s.rebirthTriggered) return 'Rebirth';
    if (s.secondChance) return 'Second chance';
    if (s.furyTriggered) return 'Fury';
    if (s.combo && s.combo > 0) return `Combo ×${s.combo + 1}`;
    if (s.longShot) return 'Long shot';
    if (s.elementMult === 115) return 'Element edge';
    if (s.elementMult === 85) return 'Resisted';
    return null;
};

/** What a pop is given about its entry; the effect is there under ruleset layout 5. */
export type PopFacts = StrikeFlags & { damage: bigint | number; heal: bigint | number; effect?: PlaybackEffect };

/** The number a pop shows: the damage dealt, the health restored as +N, or nothing for a status. */
export const popNumber = (s: PopFacts): string => {
    const staging = eventStaging(s.effect);
    if (staging === 'heal') return `+${s.heal}`;
    if (staging === 'status') return '';
    return s.damage.toString();
};

/** The word a pop shows: what an item made of the event first, then the strike's own. */
export const popLabel = (s: PopFacts): string | null => effectLabel(s.effect) ?? strikeLabel(s);
