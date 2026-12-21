// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

import TimeTint from '@components/game/time-tint';
import { timeOfDay } from '@hooks/useTimeOfDay';

afterEach(() => vi.useRealTimers());

describe('timeOfDay', () => {
    // On the islands' own clock (skyLight): the night painting from 20:00 to 06:00.
    it('matches the paintings: night from eight to six, dawn and dusk the first and last two hours of day', () => {
        expect(timeOfDay(5)).toBe('night');
        expect(timeOfDay(6)).toBe('dawn');
        expect(timeOfDay(7)).toBe('dawn');
        expect(timeOfDay(8)).toBe('day');
        expect(timeOfDay(12)).toBe('day');
        expect(timeOfDay(17)).toBe('day');
        expect(timeOfDay(18)).toBe('dusk');
        expect(timeOfDay(19)).toBe('dusk');
        expect(timeOfDay(20)).toBe('night');
        expect(timeOfDay(0)).toBe('night');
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

    it('washes a page at night, but not a painting that already shows the night', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 10, 28, 23, 0));
        const page = render(<TimeTint />).container.firstElementChild as HTMLElement;
        const home = render(<TimeTint paintedNight />).container.firstElementChild as HTMLElement;
        expect(page.className).toContain('night');
        expect(page.className).not.toContain('paintedNight');
        expect(home.className).toContain('paintedNight');
    });
});
