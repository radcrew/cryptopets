/**
 * The words both battle screens, the duel and the team battle, use for a fight that stopped and
 * for the signature that starts one. One place, so the two screens say the same thing about the
 * same moment.
 *
 * The server records why a battle stopped (`failureReason`), and that reason is written for
 * whoever operates the game: an engine mismatch, a drand round that never came, a battle left in
 * `accepted` for so many seconds. A player is told what it means for them and what to do next;
 * the raw reason goes to the console only (`logBattleFailure`).
 */

/** Whether the reason mentions any of these, ignoring case. */
const mentions = (reason: string | null, ...words: string[]) =>
    reason !== null && words.some((word) => reason.toLowerCase().includes(word));

/** What a battle that ended in a failed state means to the player, by state and reason. */
export function describeBattleFailure(state: string | null, reason: string | null): string {
    switch (state) {
        case 'rejected':
            // Acceptance refuses a fight whose defender no longer stands behind it: consent or
            // a defence plan withdrawn, narrowed or re-signed between the list and the fight.
            return mentions(reason, 'authoriz', 'consent', 'revoked', 'covered', 'plan', 'defen')
                ? "The fight could not start because the rival's defence changed. Pick another rival."
                : 'The fight could not start. Pick another rival or try again.';
        case 'forfeited':
            return mentions(reason, 'drand', 'round')
                ? 'The Pulse did not beat in time, so the fight was called off. Try again.'
                : 'The fight timed out before it could be settled. Try again.';
        case 'expired':
            return 'The fight timed out before it could be settled. Try again.';
        case 'verification_failed':
            return "This fight's record did not check out, so it was not counted.";
        case 'signing_failed':
            return "This fight's record could not be sealed, so it was not counted. Try again.";
        default:
            return 'The fight stopped before it could finish. Try again.';
    }
}

/**
 * A team battle that was settled and signed, whose combat log then failed this browser's check.
 * The fight did finish, so it is not called unfinished; it is not shown, because what would play
 * is not provably the fight that was signed.
 */
export const RECORD_UNCHECKED =
    "The fight finished, but its record did not pass your browser's check, so it is not shown.";

/** The raw reason a battle stopped, for whoever is debugging. Never shown to the player. */
export function logBattleFailure(battleId: string | null | undefined, state: string | null, reason: string | null) {
    if (reason) console.error('[battle] the battle stopped', { battleId, state, reason });
}

/**
 * What the screen says while a challenge is being signed. With a battle session approved the
 * session key signs it and no wallet prompt appears, so asking the player to confirm in their
 * wallet would send them looking for a prompt that is not there.
 */
export const signingLine = (sessionActive: boolean) =>
    sessionActive ? 'Signing the challenge with your battle session…' : 'Confirm the challenge in your wallet…';
