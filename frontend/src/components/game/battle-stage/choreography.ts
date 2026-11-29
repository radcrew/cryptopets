import type { StrikeLogEntry } from '@shared/core';

export type Side = 'fighter' | 'enemy';

/** How one strike from the combat log is staged: who moves, how hard it lands, what it sheds. */
export type StrikeShow = {
    attacker: Side;
    victim: Side;
    style: 'physical' | 'magic';
    /** False for a blow that did no damage: it lands with a puff rather than a burst. */
    landed: boolean;
    /** How long the frame holds at the moment of impact, in milliseconds (a hit-stop). */
    freezeMs: number;
    /** How far the camera shakes on impact, in pixels; 0 for a plain push. */
    shake: number;
    /** How far the camera pushes in toward the victim; 1 for not at all. */
    zoom: number;
    /** Particles thrown off at the victim. */
    sparks: number;
    /** The particles' colours, as 0xRRGGBB. */
    palette: readonly number[];
    /** Bloodlust drew health back: motes rise from the attacker. */
    heal: boolean;
    /** Fury flared on the attacker as it struck. */
    fury: boolean;
    /** Rebirth held a killing blow: a pillar of gold on the victim. */
    rebirth: boolean;
};

/** The attacker leans back... */
export const WIND_UP_MS = 110;
/** ...lunges... */
export const LUNGE_MS = 150;
/** ...and the blow lands this long after the strike begins. */
export const IMPACT_MS = WIND_UP_MS + LUNGE_MS;
/** After the impact (and any hold), the time both pets take to settle back. */
export const RECOVER_MS = 280;

/** Steel and ember for a weapon's blow, violet and frost for a spell, gold on a critical hit. */
const PHYSICAL = [0xffd27a, 0xff8a5c, 0xfff3d6] as const;
const MAGIC = [0xb58cff, 0x7dd6ff, 0xf2e8ff] as const;
const CRIT = 0xfff3b0;

/** The motes of a heal, Fury's flare and Rebirth's pillar. */
export const HEAL_COLOR = 0x74e3ad;
export const FURY_COLORS = [0xff5a4a, 0xff8a5c] as const;
export const REBIRTH_COLORS = [0xffd25a, 0xfff3b0] as const;

/**
 * Stages one strike from the combat log. Everything here is read off the entry itself, so a
 * replay of the same log plays the same show, and the show never claims more than the log
 * says: a critical hit holds the frame and shakes the camera, an element advantage throws off
 * more sparks and a disadvantage fewer, and a blow that did no damage only puffs.
 */
export const choreograph = (entry: StrikeLogEntry): StrikeShow => {
    const attacker: Side = entry.attacker === 1 ? 'fighter' : 'enemy';
    const magic = entry.isMagic;
    const landed = entry.damage > 0n;
    const element = entry.elementMult === 115 ? 1.3 : entry.elementMult === 85 ? 0.7 : 1;
    const base = entry.crit ? 44 : 22;
    const colours = magic ? MAGIC : PHYSICAL;
    return {
        attacker,
        victim: attacker === 'fighter' ? 'enemy' : 'fighter',
        style: magic ? 'magic' : 'physical',
        landed,
        freezeMs: entry.rebirthTriggered ? 140 : entry.crit ? 90 : 0,
        shake: entry.crit ? 9 : entry.rebirthTriggered ? 6 : 0,
        zoom: entry.crit || entry.rebirthTriggered ? 1.05 : 1,
        sparks: landed ? Math.round(base * element) : 6,
        palette: entry.crit ? [...colours, CRIT] : colours,
        heal: entry.heal > 0n,
        fury: entry.furyTriggered,
        rebirth: entry.rebirthTriggered,
    };
};

/** How long a strike's show runs, start to settle. Always shorter than the gap between strikes. */
export const showLength = (show: StrikeShow) => IMPACT_MS + show.freezeMs + RECOVER_MS;
