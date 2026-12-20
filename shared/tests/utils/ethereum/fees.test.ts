import { describe, expect, it } from 'vitest';

import { levelUpCost, trainCost } from '../../../src/utils/ethereum/fees';

describe('levelUpCost', () => {
    it('charges the base fee at level 1, as PetCore does', () => {
        expect(levelUpCost(1_000n, 1)).toBe(1_000n);
    });

    it('scales by (100 + (level - 1)²) / 100', () => {
        expect(levelUpCost(1_000n, 11)).toBe(2_000n);
        expect(levelUpCost(1_000n, 4)).toBe(1_090n);
    });

    it('rounds down, as integer division on the contract does', () => {
        expect(levelUpCost(1n, 4)).toBe(1n);
    });

    it('treats a level below 1 as level 1', () => {
        expect(levelUpCost(1_000n, 0)).toBe(1_000n);
    });
});

describe('trainCost', () => {
    it('scales by (100 + 2 × level) / 100, as GameLogic does', () => {
        expect(trainCost(1_000n, 1)).toBe(1_020n);
        expect(trainCost(1_000n, 100)).toBe(3_000n);
    });

    it('rounds down, as integer division on the contract does', () => {
        expect(trainCost(1n, 1)).toBe(1n);
    });
});
