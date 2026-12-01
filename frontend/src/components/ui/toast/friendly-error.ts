/** An error as a player should read it: a title, a sentence or two, and how serious it is. */
export type FriendlyError = {
    title: string;
    message: string;
    /** A declined request is news rather than a failure: the player chose it. */
    tone: 'error' | 'info';
};

const DECLINED = /user rejected|user denied|rejected the request|request rejected|denied transaction|cancelled by user/i;
const OFFLINE = /network ?error|failed to fetch|load failed|err_network|econnrefused|timed? ?out/i;

/** Short enough to read, and not a stack trace, an address or a dump of data. */
const readable = (text: string) =>
    text.length > 0 && text.length <= 200 && !/\n\s+at\s|0x[0-9a-f]{40}|[{}[\]]/i.test(text);

/**
 * Puts an error in plain words. A wallet request the player declined, a session that has ended,
 * too many tries, a server that cannot be reached or stumbled: each has its own wording. Anything
 * else shows what the server said, when that is something a player can read, and `fallback`
 * when it is not.
 */
export function friendlyError(error: unknown, fallback = 'That did not work. Please try again.'): FriendlyError {
    const e = (error ?? {}) as {
        message?: string;
        code?: string;
        response?: { status?: number; data?: { error?: unknown; message?: unknown } };
    };
    const raw = typeof error === 'string' ? error : (e.message ?? '');
    const status = e.response?.status;

    if (DECLINED.test(raw)) {
        return { tone: 'info', title: 'Request declined', message: 'You declined the request in your wallet, so nothing happened.' };
    }
    if (status === 401 || status === 403) {
        return { tone: 'error', title: 'Sign in again', message: 'Your session has ended. Sign in with your wallet again, then try once more.' };
    }
    if (status === 429) {
        return { tone: 'error', title: 'Too many tries', message: 'That was tried too often in a short time. Wait a moment, then try again.' };
    }
    if (!status && (OFFLINE.test(raw) || e.code === 'ERR_NETWORK' || e.code === 'ECONNABORTED')) {
        return { tone: 'error', title: "Can't reach the island", message: 'The game server could not be reached. Check your connection and try again.' };
    }
    if (status !== undefined && status >= 500) {
        return { tone: 'error', title: 'The server stumbled', message: 'The game server had a problem. Try again in a moment.' };
    }
    const said = e.response?.data?.error ?? e.response?.data?.message;
    const text = typeof said === 'string' && said ? said : raw;
    return { tone: 'error', title: 'Something went wrong', message: readable(text) ? text : fallback };
}
