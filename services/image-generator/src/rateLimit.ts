/**
 * A token bucket per client address, on the routes that can start a generation.
 *
 * Those routes read the chain on every request and, on a miss, buy an inference.
 * Nothing bounded how fast one caller could ask, so a script walking token ids could
 * spend the day's allowance and the RPC provider's patience in a minute. The bucket
 * is generous on purpose: a gallery opening fifty pets at once is the normal case
 * and must never notice it.
 *
 * Per process and in memory, like the in-flight dedupe: with several instances a
 * caller gets each instance's allowance, which is still a bound.
 */

export interface RateLimitOptions {
    /** Requests allowed at once. */
    burst: number;
    /** Sustained requests per minute. */
    perMinute: number;
    now?: () => number;
    /** Bound on remembered clients. */
    maxClients?: number;
}

export interface RateLimiter {
    /** Takes one token for `client`. Returns 0 when the request may go ahead, or the
     *  milliseconds until it could. */
    take(client: string): number;
}

export const createRateLimiter = (options: RateLimitOptions): RateLimiter => {
    const now = options.now ?? Date.now;
    const maxClients = options.maxClients ?? 10_000;
    const perMs = options.perMinute / 60_000;
    const buckets = new Map<string, { tokens: number; at: number }>();

    const refill = (bucket: { tokens: number; at: number }, at: number): number =>
        Math.min(options.burst, bucket.tokens + (at - bucket.at) * perMs);

    return {
        take(client: string): number {
            const at = now();
            const bucket = buckets.get(client) ?? { tokens: options.burst, at };
            const tokens = refill(bucket, at);
            if (tokens < 1) {
                buckets.set(client, { tokens, at });
                return Math.ceil((1 - tokens) / perMs);
            }
            buckets.set(client, { tokens: tokens - 1, at });

            // A client whose bucket has refilled is indistinguishable from one never seen, so
            // forgetting it loses nothing; this keeps a crawl from many addresses bounded.
            if (buckets.size > maxClients) {
                for (const [key, value] of buckets) {
                    if (refill(value, at) >= options.burst) buckets.delete(key);
                }
                // Still over: the oldest entries go, which at worst hands a client a fresh bucket.
                for (const key of buckets.keys()) {
                    if (buckets.size <= maxClients) break;
                    buckets.delete(key);
                }
            }
            return 0;
        },
    };
};
