import { describe, expect, it } from 'vitest';

import { barAt, MAX_MS, MIN_MS, SETTLE_MS } from '@components/game/title-screen/boot-progress';

const read = (elapsed: number, loaded: number, settledFor = 0) => ({ elapsed, loaded, settledFor });

describe("the title screen's loading bar", () => {
    it('fills no further than what has loaded', () => {
        expect(barAt(0, 0, read(MIN_MS, 0.5)).progress).toBeCloseTo(0.5);
        // Carrying on from the splash's bar, the rest is what the islands need.
        expect(barAt(0, 0.4, read(MIN_MS, 0.5)).progress).toBeCloseTo(0.7);
    });

    it('fills no faster than its least time, so it reads as a bar rather than a flash', () => {
        expect(barAt(0, 0, read(MIN_MS / 4, 1)).progress).toBeCloseTo(0.25);
    });

    it('never goes back when a page asks for another picture', () => {
        expect(barAt(0.6, 0, read(MIN_MS, 0.3)).progress).toBe(0.6);
    });

    it('is done once everything has stayed loaded a moment, and not 100% before that', () => {
        expect(barAt(0, 0, read(MIN_MS, 1, SETTLE_MS - 1))).toEqual({ progress: 0.99, ready: false });
        expect(barAt(0.99, 0, read(MIN_MS, 1, SETTLE_MS))).toEqual({ progress: 1, ready: true });
    });

    // A picture that never arrives must not keep a player out.
    it('gives up waiting after its longest time', () => {
        expect(barAt(0.5, 0, read(MAX_MS, 0.5))).toEqual({ progress: 1, ready: true });
    });
});
