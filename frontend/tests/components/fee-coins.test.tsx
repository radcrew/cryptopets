// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import FeeCoins from '@components/game/fee-coins';

describe('FeeCoins', () => {
    it('says the exact amount, with the coins left to the eye', () => {
        const { container } = render(<FeeCoins label="Mint cost" amount="0.0015 ETH" />);
        expect(container.textContent).toBe('Mint cost:0.0015 ETH');
        expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });
});
