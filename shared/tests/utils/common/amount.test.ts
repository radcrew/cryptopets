import { describe, expect, it } from 'vitest';

import { formatCoinAmount } from '../../../src/utils/common/amount';

const ETH = 18;
const SOL = 9;

describe('formatCoinAmount', () => {
    it('cuts a stray wei off a price, keeping four significant digits below one coin', () => {
        // A breed fee plus an oracle fee of 19_200_000_000_001 wei.
        expect(formatCoinAmount(519_200_000_000_001n, ETH)).toBe('0.0005192');
        expect(formatCoinAmount(15_000_000_000_001n, ETH)).toBe('0.000015');
    });

    it('rounds half up, and carries into the next digit', () => {
        expect(formatCoinAmount(123_456_000_000_000n, ETH)).toBe('0.0001235');
        expect(formatCoinAmount(999_960_000_000_000n, ETH)).toBe('0.001');
        expect(formatCoinAmount(999_960_000_000_000_000n, ETH)).toBe('1');
    });

    it('says round prices as they are, with no trailing zeros', () => {
        expect(formatCoinAmount(500_000_000_000_000n, ETH)).toBe('0.0005');
        expect(formatCoinAmount(20_000_000n, SOL)).toBe('0.02');
        expect(formatCoinAmount(2_000_000_000n, SOL)).toBe('2');
        expect(formatCoinAmount(0n, ETH)).toBe('0');
    });

    it('keeps whole coins in full and four places after them', () => {
        expect(formatCoinAmount(1_234_567_000_000_000_000n, ETH)).toBe('1.2346');
        expect(formatCoinAmount(12_345_000_000_000_000_000n, ETH)).toBe('12.345');
    });

    it('keeps a wei that is all there is', () => {
        expect(formatCoinAmount(1n, ETH)).toBe('0.000000000000000001');
        expect(formatCoinAmount(-1_500_000_000_000_000n, ETH)).toBe('-0.0015');
    });
});
