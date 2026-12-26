import { useCallback, useEffect, useState } from 'react';
import { describeEffect, type DuelPlaybackEntry, effectLabel, eventStaging } from '../../utils/effectsPlayback';

/** Time each strike stays on screen before the next one plays. */
const STRIKE_INTERVAL_MS = 700;

/** When each strike's blow lands, and how long the last strike stays on screen. */
export interface LiveBattleTiming {
    /**
     * Milliseconds from a strike beginning to its blow landing. HP, the history and the flavor
     * line follow the landed strikes, so they change with the blow rather than as the attacker
     * sets off. 0, the default, lands each strike the moment it begins.
     */
    impactMs?: number;
    /**
     * Milliseconds the last strike stays on screen before `done`: room for the killing blow, the
     * fall and the winner's cheer. 0, the default, reports done the moment the last strike begins.
     */
    tailMs?: number;
    /**
     * Milliseconds an entry that is not a strike stays on screen before the next begins: under
     * ruleset layout 5, a burn's tick, a heal or a lost turn, which nobody winds up for. Unset, it
     * takes a strike's time.
     */
    quickMs?: number;
}

export interface LiveBattleAnimationState {
    /** Fighter (pet1) HP as a 0-100 percentage after the strikes landed so far; 100 until the
     *  first lands. Never 0 while the pet still has HP. */
    hp1Percent: number;
    hp2Percent: number;
    /** One-line flavor text for the most recent landed strike, or null before anything has landed. */
    flourish: string | null;
    /** True once every log entry has played and the last one's tail has run, or immediately
     *  true when there's nothing to animate (Solana, or an EVM deployment with no GameConfig
     *  wired up). */
    done: boolean;
    /** Every strike landed so far, oldest first — the persistent mechanical-log feed
     *  (as opposed to `flourish`, which is only the latest strike). */
    history: DuelPlaybackEntry[];
    /** The strike playing now, from the moment it begins (before its blow lands), or null before
     *  the first. Stays on the last strike once the log has played, so a scene's ending holds. */
    strike: DuelPlaybackEntry | null;
    /** How many strikes have begun, so a scene can key the playing strike's show on it. */
    strikeCount: number;
    /** Restarts the same log from the first strike — for a "Watch Again" action on the
     *  result screen. A no-op when there's nothing to animate. */
    replay: () => void;
}

/**
 * Plays a combat-sim log (@cryptopets/protocol's combat engine, via the verified receipt's
 * `liveReplay`) one strike at a time, exposing HP percentages and a flavor
 * line for the fighting scene. Presentation only, and renderer-agnostic: it returns
 * numbers and strings, so the web and mobile battle scenes share it. See the frontend's
 * useBattlePanel.ts for the gate that keeps the result card off this animation and the
 * reconciliation check against the authoritative on-chain result.
 *
 * `timing` is the renderer's to give, since only it knows how its strikes are drawn: when a
 * blow lands after its strike begins, and how long the ending needs before a result can
 * replace it. Without it every strike lands at once and the last one reports done as it begins.
 */
export function useLiveBattleAnimation(
    log: DuelPlaybackEntry[] | null,
    startHp1: bigint | null,
    startHp2: bigint | null,
    active: boolean,
    timing: LiveBattleTiming = {},
): LiveBattleAnimationState {
    const impactMs = timing.impactMs ?? 0;
    const tailMs = timing.tailMs ?? 0;
    const quickMs = timing.quickMs ?? STRIKE_INTERVAL_MS;
    // Strikes begun, and strikes whose blow has landed. The two differ only by the impact delay.
    const [index, setIndex] = useState(0);
    const [landed, setLanded] = useState(0);
    const replay = useCallback(() => {
        setIndex(0);
        setLanded(0);
    }, []);

    // A new battle's log arrives as a new array reference — restart from the top.
    useEffect(() => {
        setIndex(0);
        setLanded(0);
    }, [log]);

    const length = log?.length ?? 0;
    // With a tail, one step past the last strike: the time it stays on screen.
    const end = tailMs > 0 ? length + 1 : length;

    useEffect(() => {
        if (!active || !log || index >= end) return;
        // The entry playing now sets how long it stays: a strike its full time, any other event less.
        const playing = index > 0 ? log[index - 1] : undefined;
        const step = playing && eventStaging(playing.effect) !== 'strike' ? quickMs : STRIKE_INTERVAL_MS;
        const timer = setTimeout(() => setIndex((i) => i + 1), index < log.length ? step : tailMs);
        return () => clearTimeout(timer);
    }, [active, log, index, end, tailMs, quickMs]);

    const begun = Math.min(index, length);
    useEffect(() => {
        if (impactMs <= 0 || landed >= begun) return;
        const timer = setTimeout(() => setLanded(begun), impactMs);
        return () => clearTimeout(timer);
    }, [begun, landed, impactMs]);

    if (!log || log.length === 0 || startHp1 == null || startHp2 == null) {
        return {
            hp1Percent: 100,
            hp2Percent: 100,
            flourish: null,
            done: true,
            history: [],
            strike: null,
            strikeCount: 0,
            replay,
        };
    }

    const hit = impactMs > 0 ? Math.min(landed, begun) : begun;
    const current = hit > 0 ? log[hit - 1] : null;
    return {
        hp1Percent: current ? percentOf(current.hp1After, startHp1) : 100,
        hp2Percent: current ? percentOf(current.hp2After, startHp2) : 100,
        flourish: current ? describeStrike(current) : null,
        done: index >= end,
        history: log.slice(0, hit),
        strike: begun > 0 ? log[begun - 1] : null,
        strikeCount: begun,
        replay,
    };
}

/**
 * HP as a whole percentage of the starting HP. A pet still standing never reads 0: a sliver
 * of HP rounds up to 1, so the number agrees with the fight that it is still in it.
 */
function percentOf(hp: bigint, startHp: bigint): number {
    if (startHp <= 0n || hp <= 0n) return 0;
    const pct = (hp * 100n) / startHp;
    return Number(pct > 100n ? 100n : pct < 1n ? 1n : pct);
}

/** Persistent mechanical-log line for one strike — round number, named attacker/defender,
 *  and damage, as opposed to `describeStrike`'s punchier unnamed one-off flourish text. */
export function describeMechanicalLogEntry(
    entry: DuelPlaybackEntry,
    fighterName: string,
    opponentName: string,
): string {
    // Under layout 5, every event but a plain strike has its own sentence.
    const named = (side: 0 | 1) => (side === 0 ? fighterName : opponentName);
    const event = entry.effect ? describeEffect(entry.effect, { ...entry, side: entry.attacker === 1 ? 0 : 1, actor: 0, target: 0 }, named) : null;
    if (event) return `Round ${entry.round} — ${event}`;
    const attacker = entry.attacker === 1 ? fighterName : opponentName;
    const defender = entry.attacker === 1 ? opponentName : fighterName;
    const verb = entry.isMagic ? 'casts on' : 'strikes';
    const damage = entry.damage > 0n ? `${entry.damage} dmg` : 'no damage';
    const tags: string[] = [];
    if (entry.crit) tags.push('Crit!');
    if (entry.elementMult === 115) tags.push('Element adv.');
    if (entry.elementMult === 85) tags.push('Element disadv.');
    if (entry.furyTriggered) tags.push('Fury!');
    if (entry.rebirthTriggered) tags.push('Rebirth!');
    if (entry.heal > 0n) tags.push(`+${entry.heal} HP leeched`);
    // What an item made of the blow under layout 5: a dodge, a stun, a second life.
    const itemTag = effectLabel(entry.effect);
    if (itemTag) tags.push(itemTag);
    const base = `Round ${entry.round} — ${attacker} ${verb} ${defender} for ${damage}`;
    return tags.length ? `${base} (${tags.join(', ')})` : base;
}

function describeStrike(entry: DuelPlaybackEntry): string {
    const event = entry.effect
        ? describeEffect(entry.effect, { ...entry, side: entry.attacker === 1 ? 0 : 1, actor: 0, target: 0 }, (side) => (side === 0 ? 'Your pet' : 'The opponent'))
        : null;
    if (event) return event;
    const who = entry.attacker === 1 ? 'Your pet' : 'The opponent';
    const parts = [`${who} lands ${entry.isMagic ? 'a magic strike' : 'a physical strike'}`];
    if (entry.crit) parts.push('— critical hit!');
    if (entry.elementMult === 115) parts.push('(element advantage)');
    if (entry.elementMult === 85) parts.push('(element disadvantage)');
    if (entry.furyTriggered) parts.push('(Fury!)');
    if (entry.rebirthTriggered) parts.push('— Rebirth saved a killing blow!');
    return parts.join(' ');
}
