/**
 * The service's memory of upstream failures that concern every pet at once, so each
 * is paid for once rather than on every view.
 *
 * - **Quota.** A 429 means the account is over its allowance. On Workers AI's free
 *   plan that allowance is daily and resets at midnight UTC, so asking again before
 *   then buys the same refusal, and with a cold gallery open it buys it once per pet
 *   per view. The gate closes until the Retry-After the upstream sent or, without
 *   one, the next midnight UTC, and every request that would generate is answered
 *   at once with 503 and that Retry-After instead of queueing.
 * - **Misconfiguration.** A 401, 403, 404 or 410 means the deployment is wrong: a bad
 *   token, a missing permission, a model that has been retired. Waiting fixes none of
 *   those, so the gate latches shut until the process restarts, and `/ready` reports
 *   it, which is how a bad deploy is meant to be caught.
 *
 * A refusal of one pet's prompt is not here: it says nothing about any other pet, so
 * it is remembered per pet instead (pipeline.ts).
 */

import { WorkersAiError } from './workersAi.js';

/** Generation is paused for the whole service until `retryAfterMs` from now. */
export class GenerationPausedError extends Error {
    constructor(readonly retryAfterMs: number) {
        super(`Image generation is paused for ${Math.ceil(retryAfterMs / 1000)}s`);
        this.name = 'GenerationPausedError';
    }
}

/** Generation is off until an operator fixes the deployment and restarts it. */
export class GenerationUnavailableError extends Error {
    constructor(readonly reason: string) {
        super(`Image generation is unavailable: ${reason}`);
        this.name = 'GenerationUnavailableError';
    }
}

export type GateState =
    | { status: 'open' }
    | { status: 'paused'; until: string }
    | { status: 'misconfigured'; reason: string };

export interface GenerationGate {
    /** Throws GenerationPausedError or GenerationUnavailableError when generation
     *  should not be attempted now. */
    check(): void;
    /** Feeds a failure in. Anything that is not a quota or configuration failure is
     *  ignored, so it is safe to pass every error through. */
    record(error: unknown): void;
    /** For /ready and logs. */
    state(): GateState;
}

/** The next midnight UTC strictly after `ms`, which is when the free allowance resets. */
export const nextMidnightUtc = (ms: number): number => {
    const date = new Date(ms);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
};

/** Fixed descriptions, so the latch never carries upstream text to a caller. */
const REASONS: Record<number, string> = {
    401: 'the Workers AI token was rejected (401)',
    403: 'the Workers AI token lacks permission for this model (403)',
    404: 'the configured model or account was not found (404)',
    410: 'the configured model has been retired (410)',
};

export const createGenerationGate = (now: () => number = Date.now): GenerationGate => {
    let pausedUntil = 0;
    let misconfigured: string | undefined;

    return {
        check(): void {
            if (misconfigured) throw new GenerationUnavailableError(misconfigured);
            const left = pausedUntil - now();
            if (left > 0) throw new GenerationPausedError(left);
        },

        record(error: unknown): void {
            if (!(error instanceof WorkersAiError)) return;
            if (error.kind === 'misconfigured') {
                misconfigured ??= REASONS[error.status ?? 0] ?? `Workers AI refused the configuration (${error.status})`;
                return;
            }
            if (error.kind === 'quota') {
                const at = now();
                const until = error.retryAfterMs === undefined ? nextMidnightUtc(at) : at + error.retryAfterMs;
                pausedUntil = Math.max(pausedUntil, until);
                console.warn(`workers ai quota reached: generation paused until ${new Date(pausedUntil).toISOString()}`);
            }
        },

        state(): GateState {
            if (misconfigured) return { status: 'misconfigured', reason: misconfigured };
            if (pausedUntil > now()) return { status: 'paused', until: new Date(pausedUntil).toISOString() };
            return { status: 'open' };
        },
    };
};

/** One gate per store when the caller passes none, for the same reason in-flight work is
 *  scoped per store (pipeline.ts): tests build many stores, and a quota failure in one test
 *  must not pause the next. buildDeps passes one gate, shared by pets and items. */
const defaultGates = new WeakMap<object, GenerationGate>();

export const gateFor = (deps: { gate?: GenerationGate; store: object }): GenerationGate => {
    if (deps.gate) return deps.gate;
    let gate = defaultGates.get(deps.store);
    if (!gate) {
        gate = createGenerationGate();
        defaultGates.set(deps.store, gate);
    }
    return gate;
};
