import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
    createGenerationGate,
    gateFor,
    GenerationPausedError,
    GenerationUnavailableError,
    nextMidnightUtc,
} from './generationGate.js';
import { MemoryImageStore } from './store.js';
import { WorkersAiError } from './workersAi.js';

const NOON = Date.UTC(2026, 6, 29, 12, 0, 0);

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    warn.mockRestore();
});

const clock = (start = NOON) => {
    let at = start;
    return { now: () => at, advance: (ms: number) => { at += ms; } };
};

const quota = (retryAfterMs?: number) =>
    new WorkersAiError('Workers AI returned 429', {
        kind: 'quota',
        status: 429,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });

describe('nextMidnightUtc', () => {
    it('is the start of the next UTC day, when the free allowance resets', () => {
        expect(new Date(nextMidnightUtc(NOON)).toISOString()).toBe('2026-07-30T00:00:00.000Z');
        expect(new Date(nextMidnightUtc(Date.UTC(2026, 11, 31, 23, 59))).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    });

    it('moves on a whole day from exactly midnight', () => {
        expect(nextMidnightUtc(Date.UTC(2026, 6, 29))).toBe(Date.UTC(2026, 6, 30));
    });
});

describe('createGenerationGate', () => {
    it('is open until something says otherwise', () => {
        const gate = createGenerationGate();
        expect(() => gate.check()).not.toThrow();
        expect(gate.state()).toEqual({ status: 'open' });
    });

    // Three retries a few seconds apart bought three refusals per view until midnight.
    it('pauses until the next midnight UTC after a 429 that names no wait', () => {
        const time = clock();
        const gate = createGenerationGate(time.now);
        gate.record(quota());

        const error = (() => {
            try {
                gate.check();
                return undefined;
            } catch (e) {
                return e;
            }
        })();
        expect(error).toBeInstanceOf(GenerationPausedError);
        expect((error as GenerationPausedError).retryAfterMs).toBe(12 * 60 * 60 * 1000);
        expect(gate.state()).toEqual({ status: 'paused', until: '2026-07-30T00:00:00.000Z' });

        time.advance(12 * 60 * 60 * 1000);
        expect(() => gate.check()).not.toThrow();
    });

    it('pauses for the Retry-After the upstream sent, when it sent one', () => {
        const time = clock();
        const gate = createGenerationGate(time.now);
        gate.record(quota(90_000));

        expect(() => gate.check()).toThrow(GenerationPausedError);
        time.advance(90_000);
        expect(() => gate.check()).not.toThrow();
    });

    it('never shortens a pause already running', () => {
        const time = clock();
        const gate = createGenerationGate(time.now);
        gate.record(quota());
        gate.record(quota(1_000));

        time.advance(2_000);
        expect(() => gate.check()).toThrow(GenerationPausedError);
    });

    it.each([401, 403, 404, 410])('latches a %i until restart, with a fixed reason', (status) => {
        const time = clock();
        const gate = createGenerationGate(time.now);
        gate.record(new WorkersAiError(`Workers AI returned ${status}: upstream text`, { kind: 'misconfigured', status }));

        time.advance(365 * 24 * 60 * 60 * 1000);
        expect(() => gate.check()).toThrow(GenerationUnavailableError);
        const state = gate.state();
        expect(state.status).toBe('misconfigured');
        expect(JSON.stringify(state)).not.toContain('upstream text');
    });

    it('ignores every other failure, so any error can be passed through it', () => {
        const gate = createGenerationGate();
        gate.record(new Error('boom'));
        gate.record(new WorkersAiError('500', { kind: 'upstream', status: 500, retryable: true }));
        gate.record(new WorkersAiError('400 NSFW', { kind: 'refused', status: 400 }));

        expect(gate.state()).toEqual({ status: 'open' });
    });
});

describe('gateFor', () => {
    it('uses the gate it is given', () => {
        const gate = createGenerationGate();
        expect(gateFor({ gate, store: new MemoryImageStore() })).toBe(gate);
    });

    it('keeps one default gate per store, so one test\'s quota does not pause the next', () => {
        const a = new MemoryImageStore();
        expect(gateFor({ store: a })).toBe(gateFor({ store: a }));
        expect(gateFor({ store: a })).not.toBe(gateFor({ store: new MemoryImageStore() }));
    });
});
