import type { DuelPlaybackEntry, TeamStrikeView } from '@shared/core';

import {
    choreograph,
    choreographTeam,
    IMPACT_MS,
    KNOCKOUT_MS,
    showLength,
    type StrikeShow,
} from '@components/game/battle-stage/choreography';
import { prefersStill } from '@components/game/battle-stage/page-strike';

/** How long a knocked-out pet's knockout plays once the blow that put it there has settled: its
 *  glitch, its fall and its K.O. tag slamming down. */
const FALL_MS = KNOCKOUT_MS;
/** A beat of the winner's cheer, seen before the result replaces the fight. */
const CHEER_BEAT_MS = 700;
/** Under reduced motion nothing falls or hops, so the last blow needs only long enough to read. */
const STILL_TAIL_MS = 700;

/**
 * How long the last strike stays on screen before the result replaces the fight, counted from
 * the moment it begins: its whole show (`showLength`), the loser's fall, and a beat of the
 * winner's cheer. Without it the result arrived in the same render as the killing blow, so the
 * blow, its damage number, the fall and the cheer were never seen.
 */
export const finishTail = (show: StrikeShow | null): number => {
    if (!show) return 0;
    return prefersStill() ? STILL_TAIL_MS : showLength(show) + FALL_MS + CHEER_BEAT_MS;
};

/**
 * How long after a strike begins its blow lands: the impact the damage number waits for, or at
 * once under reduced motion, where the stage lands every blow at once too. Health and the log
 * move on it, so they change with the damage number rather than as the attacker sets off.
 */
export const impactDelay = (): number => (prefersStill() ? 0 : IMPACT_MS);

/** A duel's playback timing for `useLiveBattleAnimation`: each blow on its impact, the last held. */
/**
 * How long an event that is not a strike stays on screen: a burn's tick, a heal or a lost turn,
 * which nobody winds up for. Its effect lands at the impact, as a blow's does, and the rest is
 * time to read its pop, since a fight with items has many more of them than blows.
 */
export const QUICK_STEP_MS = 500;

export const duelTiming = (log: readonly DuelPlaybackEntry[] | null): { impactMs: number; tailMs: number; quickMs: number } => {
    const last = log && log.length > 0 ? log[log.length - 1] : undefined;
    return { impactMs: impactDelay(), tailMs: finishTail(last ? choreograph(last) : null), quickMs: QUICK_STEP_MS };
};

/** How long a team battle's last strike stays on screen before its result. */
export const teamFinishTail = (last: TeamStrikeView | undefined): number =>
    finishTail(last ? choreographTeam(last) : null);
