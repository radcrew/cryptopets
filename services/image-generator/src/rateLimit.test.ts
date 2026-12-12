import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rateLimit.js';

const clock = () => {
    let at = 0;
    return { now: () => at, advance: (ms: number) => { at += ms; } };
};

describe('createRateLimiter', () => {
    it('lets a burst through, then slows the client to the sustained rate', () => {
        const time = clock();
        const limiter = createRateLimiter({ burst: 3, perMinute: 60, now: time.now });

        expect([limiter.take('a'), limiter.take('a'), limiter.take('a')]).toEqual([0, 0, 0]);
        expect(limiter.take('a')).toBe(1_000);

        time.advance(1_000);
        expect(limiter.take('a')).toBe(0);
        expect(limiter.take('a')).toBeGreaterThan(0);
    });

    it('gives every client its own bucket', () => {
        const limiter = createRateLimiter({ burst: 1, perMinute: 1, now: () => 0 });

        expect(limiter.take('a')).toBe(0);
        expect(limiter.take('a')).toBeGreaterThan(0);
        expect(limiter.take('b')).toBe(0);
    });

    it('refills no higher than the burst, however long a client was away', () => {
        const time = clock();
        const limiter = createRateLimiter({ burst: 2, perMinute: 60, now: time.now });
        limiter.take('a');

        time.advance(60 * 60 * 1000);
        expect([limiter.take('a'), limiter.take('a')]).toEqual([0, 0]);
        expect(limiter.take('a')).toBeGreaterThan(0);
    });

    it('stays bounded when many addresses ask, without punishing any of them', () => {
        const limiter = createRateLimiter({ burst: 1, perMinute: 1, now: () => 0, maxClients: 10 });
        for (let i = 0; i < 100; i++) expect(limiter.take(`client-${i}`)).toBe(0);
    });
});
