import { afterEach, describe, expect, it } from 'vitest';

import { progressSeed, reachedBy, setCreditedChain, trainingCredited } from '@features/training-credit/coverage';

afterEach(() => {
    setCreditedChain(null);
});

describe('reachedBy', () => {
    // A pet passes each place on its chain's curve once and in order, so a training is in a
    // state read at or after the place it left the pet.
    it('counts a training as reached at its own mark and past it, and not before', () => {
        const training = { level: 5, xp: 20 };
        expect(reachedBy({ level: 5, xp: 20 }, training)).toBe(true);
        expect(reachedBy({ level: 5, xp: 21 }, training)).toBe(true);
        expect(reachedBy({ level: 6, xp: 0 }, training)).toBe(true);
        expect(reachedBy({ level: 5, xp: 19 }, training)).toBe(false);
        expect(reachedBy({ level: 4, xp: 390 }, training)).toBe(false);
    });
});

describe('progressSeed', () => {
    const chain = { level: 40, xp: 1_250 };

    it("starts at the chain's level with fresh XP and no mark while the credit does not run", () => {
        expect(trainingCredited('eip155:84532')).toBe(false);
        expect(progressSeed('eip155:84532', chain)).toEqual({ level: 40, xp: 0, seedChainLevel: null, seedChainXp: null });
    });

    it("starts at the chain's level and XP, and marks them, while the credit runs for that chain only", () => {
        setCreditedChain('eip155:84532');
        expect(progressSeed('eip155:84532', chain)).toEqual({ level: 40, xp: 1_250, seedChainLevel: 40, seedChainXp: 1_250 });
        // Another chain's pets keep their own seeding, Solana's included.
        expect(progressSeed('solana:devnet', chain)).toEqual({ level: 40, xp: 0, seedChainLevel: null, seedChainXp: null });
    });
});
