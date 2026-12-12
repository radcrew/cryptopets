import type { StrikeLogEntry, TeamStrikeView } from '@shared/core';

export type Side = 'fighter' | 'enemy';

/** How a blow reaches its victim: a lunge to strike it up close, a shorter lunge with a long
 *  sweep that reaches across to it, or a shot fired from where the attacker stands. */
export type Delivery = 'melee' | 'reach' | 'ranged';

/** How one strike is staged: how hard it lands, what it sheds, and what else it sets off. */
export type StrikeShow = {
    style: 'physical' | 'magic';
    /** How the blow reaches its victim. A spell is always cast from afar. */
    delivery: Delivery;
    /** False for a blow that did no damage: it lands with a puff rather than a burst. */
    landed: boolean;
    /** How big the impact is drawn, 1 for a plain blow: an element advantage and a critical hit
     *  make it bigger, a disadvantage smaller, and a blow that did no damage only fizzles. */
    power: number;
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
    /** Health drawn back: motes rise from the attacker. */
    heal: boolean;
    /** Fury flared on the attacker as it struck. */
    fury: boolean;
    /** A killing blow held at 1 HP (a duel's Rebirth, a team's second chance): a pillar of gold. */
    rebirth: boolean;
};

/** A duel's strike also says which of the two pets struck. */
export type DuelShow = StrikeShow & { attacker: Side; victim: Side };

/** The attacker leans back... */
export const WIND_UP_MS = 110;
/** ...lunges... */
export const LUNGE_MS = 150;
/** ...and the blow lands this long after the strike begins. */
export const IMPACT_MS = WIND_UP_MS + LUNGE_MS;
/** A shot leaves its attacker this long after the strike begins, as the attacker rears back to
 *  its fullest, and flies until the impact. */
export const FIRE_MS = 90;
/** How long a shooter's kick back takes as it lets fly. */
export const RECOIL_MS = 80;
/** A long weapon's lunge goes this share of the way a short one's does; its sweep reaches the
 *  rest. */
export const REACH_LUNGE = 0.55;
/** After the impact (and any hold), the time both pets take to settle back. */
export const RECOVER_MS = 240;
/** The struck pet is knocked back, held and wobbles back into place this long after the impact,
 *  whatever the hold: a longer hold leaves less time for the wobble, so a hard blow never runs
 *  into the next strike. */
export const SETTLE_MS = 370;

/** A pet knocked out glitches, its signal breaking up, for this long before it falls. */
export const GLITCH_MS = 240;
/** How long its fall takes, from the glitch's end until it lies still. */
export const FLOP_MS = 520;
/** From the start of a knockout until its K.O. tag stands over the fallen pet: the glitch, the
 *  fall and the tag slamming down as it lands. */
export const KNOCKOUT_MS = GLITCH_MS + FLOP_MS + 320;

/** Steel and ember for a weapon's blow, violet and frost for a spell, gold on a critical hit. */
const PHYSICAL = [0xffd27a, 0xff8a5c, 0xfff3d6] as const;
const MAGIC = [0xb58cff, 0x7dd6ff, 0xf2e8ff] as const;
const CRIT = 0xfff3b0;

/** The motes of a heal, Fury's flare and Rebirth's pillar. */
export const HEAL_COLOR = 0x74e3ad;
export const FURY_COLORS = [0xff5a4a, 0xff8a5c] as const;
export const REBIRTH_COLORS = [0xffd25a, 0xfff3b0] as const;

/** What both combat logs say about a strike, in the duel log's terms. */
type StrikeFacts = {
    isMagic: boolean;
    crit: boolean;
    damage: bigint | number;
    heal: bigint | number;
    elementMult: number;
    fury: boolean;
    rebirth: boolean;
    /** A team battle's blow that put its victim out of the fight. */
    knockout?: boolean;
    /** How far the attacker's weapon reaches, where the log knows it; a duel's never does. */
    range?: Delivery;
};

/**
 * Stages one strike. Everything here is read off the log, so a replay of the same log plays the
 * same show, and the show never claims more than the log says: a critical hit holds the frame
 * and shakes the camera, a knockout shakes it too, an element advantage throws off more sparks
 * and a bigger impact and a disadvantage fewer and a smaller one, and a blow that did no damage
 * only puffs. How the blow reaches the victim is the attacker's own way of fighting (`range`),
 * the same on every strike: a spell or a weapon changes the colours and the burst, not whether the
 * pet lunges or shoots. Up close where it is not known.
 */
const stage = (s: StrikeFacts): StrikeShow => {
    const landed = Number(s.damage) > 0;
    const element = s.elementMult === 115 ? 1.3 : s.elementMult === 85 ? 0.7 : 1;
    const base = (s.crit ? 44 : 22) * (s.knockout ? 1.3 : 1);
    const colours = s.isMagic ? MAGIC : PHYSICAL;
    return {
        style: s.isMagic ? 'magic' : 'physical',
        delivery: s.range ?? 'melee',
        landed,
        // Grown with the sparks, but by their square root, so a critical hit's burst is bigger
        // without swallowing the pets around it.
        power: landed ? Math.sqrt((base / 22) * element) : 0.5,
        freezeMs: s.rebirth ? 140 : s.crit ? 90 : s.knockout ? 60 : 0,
        shake: s.crit ? 9 : s.rebirth || s.knockout ? 6 : 0,
        zoom: s.crit || s.rebirth || s.knockout ? 1.05 : 1,
        sparks: landed ? Math.round(base * element) : 6,
        palette: s.crit ? [...colours, CRIT] : colours,
        heal: Number(s.heal) > 0,
        fury: s.fury,
        rebirth: s.rebirth,
    };
};

/**
 * How each skill archetype fights, indexed like the archetypes, which are also a pet's body
 * (`PetVisualTraits.body`): Tank, Shell, Swift, Fury and Bloodlust close in, Cunning strikes from
 * a step away with a long sweep, and Sage and Rebirth, the casters, fire from where they stand.
 * A pet always fights its own way: deciding it per strike, from whether the strike was a spell,
 * had the same pet lunge one turn and shoot the next, which looked like a fault.
 */
export const ARCHETYPE_DELIVERY: readonly Delivery[] = ['melee', 'melee', 'melee', 'reach', 'melee', 'ranged', 'ranged', 'melee'];

/** How a pet of archetype `body` fights; up close when its archetype is not known. */
export const deliveryOf = (body: number | undefined): Delivery =>
    (body === undefined ? undefined : ARCHETYPE_DELIVERY[body]) ?? 'melee';

/** Stages a duel's strike: the pet that struck, the one it struck, and how. A duel has no range of
 *  its own, so each side fights its archetype's way (`styles`, from `deliveryOf`). */
export const choreograph = (entry: StrikeLogEntry, styles: Partial<Record<Side, Delivery>> = {}): DuelShow => {
    const attacker: Side = entry.attacker === 1 ? 'fighter' : 'enemy';
    return {
        attacker,
        victim: attacker === 'fighter' ? 'enemy' : 'fighter',
        ...stage({ ...entry, fury: entry.furyTriggered, rebirth: entry.rebirthTriggered, range: styles[attacker] }),
    };
};

/**
 * Stages a team battle's strike; which tiles are involved is on the strike itself. `range` is how
 * the attacker fights: its own range once team rules give pets one (Attributes 2.0 brings Range
 * later; today every pet is fielded at Melee and neither the snapshot nor the playback carries
 * one), and its archetype's way until then (`deliveryOf`). Without either, a long shot, which only
 * a Ranged pet can make, is fired from afar and any other blow is struck up close.
 */
export const choreographTeam = (strike: TeamStrikeView, range?: Delivery): StrikeShow =>
    stage({
        ...strike,
        fury: strike.furyTriggered,
        rebirth: strike.secondChance,
        knockout: strike.knockedOut,
        range: range ?? (strike.longShot ? 'ranged' : 'melee'),
    });

/**
 * How long a strike's show runs, start to settle: until the attacker is home and the struck pet
 * has stopped wobbling. Always shorter than the gap between strikes: 700 ms in a duel, 650 ms in
 * a team battle.
 */
export const showLength = (show: StrikeShow) => IMPACT_MS + Math.max(show.freezeMs + RECOVER_MS, SETTLE_MS);
