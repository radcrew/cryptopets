// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

import { transitionNameForPath } from '@constants/places';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

afterEach(() => {
    navigate.mockClear();
    Reflect.deleteProperty(document, 'startViewTransition');
    document.body.innerHTML = '';
});

describe('useIsleNavigate', () => {
    it('navigates plainly where the browser has no view transitions', () => {
        const { result } = renderHook(() => useIsleNavigate());
        result.current('/battle');
        expect(navigate).toHaveBeenCalledWith('/battle');
    });

    it('moves inside a view transition where the browser has them, options and all', () => {
        const start = vi.fn((update: () => Promise<void>) => {
            void update();
            return {} as ViewTransition;
        });
        Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true });
        // The new page is already showing, so the transition need not wait for it.
        document.body.innerHTML = '<main data-page="/battle"></main>';

        const { result } = renderHook(() => useIsleNavigate());
        result.current('/battle', { state: { petId: '7' } });

        expect(start).toHaveBeenCalledOnce();
        expect(navigate).toHaveBeenCalledWith('/battle', { state: { petId: '7' } });
    });
});

describe('transitionNameForPath', () => {
    it('names a page after its building on the Shore, so one can grow into the other', () => {
        expect(transitionNameForPath('/battle')).toBe('place-arena');
        expect(transitionNameForPath('/leaderboard')).toBe('place-hall');
        expect(transitionNameForPath('/breed')).toBe('place-nest');
    });

    it('gives team battles to the Arena, whose second mode they are', () => {
        expect(transitionNameForPath('/team-battle')).toBe('place-arena');
    });

    it('leaves a page with no building unnamed', () => {
        expect(transitionNameForPath('/levelup')).toBeUndefined();
        expect(transitionNameForPath('/main')).toBeUndefined();
    });
});
