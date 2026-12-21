/** An error as a player should read it: a title, a sentence or two, and how serious it is. */
export type FriendlyError = {
    title: string;
    message: string;
    /** A declined request is news rather than a failure: the player chose it. */
    tone: 'error' | 'info';
};

const DECLINED =
    /user rejected|user denied|rejected the request|request rejected|denied transaction|cancelled by user|transaction cancelled|cancelled in your wallet|user cancelled/i;
const OFFLINE = /network ?error|failed to fetch|load failed|err_network|econnrefused|timed? ?out/i;
const NO_FUNDS = /insufficient funds|insufficient lamports|exceeds the balance of the account|not enough sol/i;

/**
 * Where a chain's refusal says why: viem's "reverted with the following reason", a node's
 * "execution reverted: …", Hardhat's "reverted with reason string '…'", and an Anchor error's
 * "Error Message: …".
 */
const REVERT_REASONS = [
    /reverted with reason string '([^']+)'/i,
    /reverted with the following reason:\s*([^\n]+)/i,
    /execution reverted:\s*([^\n]+)/i,
    /Error Message:\s*([^\n]+?)\.?\s*$/im,
];

/**
 * Short enough to read, and not a stack trace, an address, a dump of data, or a Solana program's
 * error number ("custom program error: 0x1770"), which says nothing to a player.
 */
const readable = (text: string) =>
    text.length > 0 &&
    text.length <= 200 &&
    !/\n\s+at\s|0x[0-9a-f]{40}|[{}[\]]|custom program error|simulation failed/i.test(text);

type ErrorLike = {
    message?: string;
    shortMessage?: string;
    reason?: unknown;
    code?: string | number;
    cause?: unknown;
    response?: { status?: number; data?: { error?: unknown; message?: unknown } };
};

/**
 * The error and the ones it wraps. A wallet library reports a revert as an error about the call
 * whose cause is the revert, sometimes two levels down, so the reason is found by walking the
 * causes rather than reading the outer message. Bounded, in case a cause points back at itself.
 */
const chainOf = (error: unknown): ErrorLike[] => {
    const out: ErrorLike[] = [];
    let at: unknown = error;
    while (at && typeof at === 'object' && out.length < 6 && !out.includes(at as ErrorLike)) {
        out.push(at as ErrorLike);
        at = (at as ErrorLike).cause;
    }
    return out;
};

/** The reason a contract or program gave for refusing, if any error in the chain says one. */
const revertReason = (errors: ErrorLike[], texts: string[]): string | null => {
    for (const e of errors) {
        if (typeof e.reason === 'string' && e.reason.trim()) return e.reason.trim();
    }
    for (const text of texts) {
        for (const pattern of REVERT_REASONS) {
            const found = pattern.exec(text)?.[1]?.trim();
            if (found) return found;
        }
    }
    return null;
};

/** "Train cooldown active" as a sentence: a capital, and a full stop. */
const sentence = (text: string) => {
    const s = text.charAt(0).toUpperCase() + text.slice(1);
    return /[.!?]$/.test(s) ? s : `${s}.`;
};

/**
 * Puts an error in plain words. A wallet request the player declined, a session that has ended,
 * too many tries, a server that cannot be reached or stumbled: each has its own wording. A
 * transaction the chain refused keeps the chain's reason ("Train cooldown active"), and one the
 * wallet could not pay for says so. Anything else shows what the server said, when that is
 * something a player can read, and `fallback` when it is not.
 */
export function friendlyError(error: unknown, fallback = 'That did not work. Please try again.'): FriendlyError {
    const errors = chainOf(error);
    const e = (errors[0] ?? {}) as ErrorLike;
    const raw = typeof error === 'string' ? error : (e.message ?? '');
    const texts = [
        ...(typeof error === 'string' ? [error] : []),
        ...errors.flatMap((x) => [x.shortMessage, x.message].filter((t): t is string => typeof t === 'string')),
    ];
    const status = e.response?.status;

    // 4001 is the wallet standard's code for a request the user rejected (EIP-1193), and
    // ethers names it ACTION_REJECTED; either can arrive with a message that says neither.
    if (texts.some((t) => DECLINED.test(t)) || errors.some((x) => x.code === 4001 || x.code === 'ACTION_REJECTED')) {
        return { tone: 'info', title: 'Request declined', message: 'You declined the request in your wallet, so nothing happened.' };
    }
    if (status === 401 || status === 403) {
        return { tone: 'error', title: 'Sign in again', message: 'Your session has ended. Sign in with your wallet again, then try once more.' };
    }
    if (status === 429) {
        return { tone: 'error', title: 'Too many tries', message: 'That was tried too often in a short time. Wait a moment, then try again.' };
    }
    if (status === undefined) {
        if (texts.some((t) => NO_FUNDS.test(t))) {
            return { tone: 'error', title: 'Not enough funds', message: 'Your wallet does not hold enough to pay for this, fees included.' };
        }
        const reason = revertReason(errors, texts);
        if (reason && readable(reason)) {
            return { tone: 'error', title: 'The transaction was refused', message: sentence(reason) };
        }
    }
    if (!status && (OFFLINE.test(raw) || e.code === 'ERR_NETWORK' || e.code === 'ECONNABORTED')) {
        return { tone: 'error', title: "Can't reach the island", message: 'The game server could not be reached. Check your connection and try again.' };
    }
    if (status !== undefined && status >= 500) {
        return { tone: 'error', title: 'The server stumbled', message: 'The game server had a problem. Try again in a moment.' };
    }
    const said = e.response?.data?.error ?? e.response?.data?.message;
    const text = typeof said === 'string' && said ? said : (e.shortMessage ?? raw);
    return { tone: 'error', title: 'Something went wrong', message: readable(text) ? text : fallback };
}
