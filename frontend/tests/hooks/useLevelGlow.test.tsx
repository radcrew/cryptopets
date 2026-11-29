// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Pet } from '@shared/core';

import { useLevelGlow } from '@hooks/useLevelGlow';

const pet = (level: number) => ({ id: '7', chain: 'evm', level }) as Pet;
const seen = () => JSON.parse(localStorage.getItem('cp.levels.seen') ?? '{}');

beforeEach(() => localStorage.clear());

describe('useLevelGlow', () => {
    it('records a pet the first time without glowing, then glows once it rises until acknowledged', () => {
        const { result, rerender } = renderHook(({ pets }) => useLevelGlow(pets, true), {
            initialProps: { pets: [pet(3)] },
        });
        expect(result.current.hasRisen(pet(3))).toBe(false);
        expect(seen()).toEqual({ 'evm:7': 3 });

        const risen = [pet(4)];
        rerender({ pets: risen });
        expect(result.current.hasRisen(risen[0])).toBe(true);

        act(() => result.current.acknowledge(risen[0]));
        expect(result.current.hasRisen(risen[0])).toBe(false);
        expect(seen()).toEqual({ 'evm:7': 4 });
    });

    it("records nothing until progression settles, so the chain's frozen level is never taken for the last one seen", () => {
        const { result, rerender } = renderHook(({ pets, settled }) => useLevelGlow(pets, settled), {
            initialProps: { pets: [pet(1)], settled: false },
        });
        expect(seen()).toEqual({});

        // The real level arrives with progression: a first sighting, not a level-up.
        const real = [pet(9)];
        rerender({ pets: real, settled: true });
        expect(result.current.hasRisen(real[0])).toBe(false);
        expect(seen()).toEqual({ 'evm:7': 9 });
    });

    it('works without storage, leaving a level-up unmarked rather than failing', () => {
        const original = Storage.prototype.getItem;
        Storage.prototype.getItem = () => {
            throw new Error('blocked');
        };
        try {
            const { result } = renderHook(() => useLevelGlow([pet(2)], true));
            expect(result.current.hasRisen(pet(2))).toBe(false);
        } finally {
            Storage.prototype.getItem = original;
        }
    });
});
