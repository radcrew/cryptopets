// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

import TimeTint from '@components/game/time-tint';
import { timeOfDay } from '@hooks/useTimeOfDay';

afterEach(() => vi.useRealTimers());

describe('timeOfDay', () => {
    it('gives dawn and dusk four hours each, starting on the hour', () => {
        expect(timeOfDay(4)).toBe('night');
        expect(timeOfDay(5)).toBe('dawn');
        expect(timeOfDay(8)).toBe('dawn');
        expect(timeOfDay(9)).toBe('night');
        expect(timeOfDay(16)).toBe('night');
        expect(timeOfDay(17)).toBe('dusk');
        expect(timeOfDay(20)).toBe('dusk');
        expect(timeOfDay(21)).toBe('night');
    });

    it('keeps the middle of the day and the small hours as night, the island itself', () => {
        expect(timeOfDay(0)).toBe('night');
        expect(timeOfDay(12)).toBe('night');
        expect(timeOfDay(23)).toBe('night');
    });
});

describe('TimeTint', () => {
    it('lights the scene for the hour on the player clock, out of reach of the pointer', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 10, 28, 18, 30));
        const { container } = render(<TimeTint />);
        const tint = container.firstElementChild as HTMLElement;
        expect(tint).toHaveAttribute('data-time', 'dusk');
        expect(tint).toHaveAttribute('aria-hidden', 'true');
    });
});
