import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    getItemRarityColor,
    getItemRarityName,
    getRarityColor,
    getRarityName,
    isPetReadyAt,
} from '../../../src/utils/pets/cosmetics';

describe('getRarityName', () => {
    it("names an EVM pet's seven tiers", () => {
        expect([1, 2, 3, 4, 5, 6, 7].map((r) => getRarityName(r, 'evm'))).toEqual([
            'Common', 'Uncommon', 'Rare', 'Epic', 'Mythic', 'Legendary', 'Fable',
        ]);
    });

    it('reads the seven tiers when no chain is given', () => {
        expect(getRarityName(5)).toBe('Mythic');
        expect(getRarityName(7)).toBe('Fable');
    });

    it("keeps a Solana pet on the five-step scale, where 5 is Legendary", () => {
        expect(getRarityName(5, 'solana')).toBe('Legendary');
        expect(getRarityName(6, 'solana')).toBe('Unknown');
    });

    it('returns "Unknown" for unmapped tiers', () => {
        expect(getRarityName(0)).toBe('Unknown');
        expect(getRarityName(8)).toBe('Unknown');
    });
});

describe('getRarityColor', () => {
    it('gives each of the seven tiers its own colour', () => {
        const colours = [1, 2, 3, 4, 5, 6, 7].map((r) => getRarityColor(r, 'evm'));
        expect(new Set(colours).size).toBe(7);
        expect(colours[0]).toBe('#8B4513');
    });

    it("keeps Legendary's purple for Legendary on both scales", () => {
        expect(getRarityColor(6, 'evm')).toBe('#8A2BE2');
        expect(getRarityColor(5, 'solana')).toBe('#8A2BE2');
    });

    it('falls back to the common colour for unknown tiers', () => {
        expect(getRarityColor(0)).toBe('#8B4513');
        expect(getRarityColor(99)).toBe('#8B4513');
        expect(getRarityColor(-1)).toBe('#8B4513');
    });
});

describe('item rarity', () => {
    it("stays on the catalog's five-step scale", () => {
        expect(getItemRarityName(5)).toBe('Legendary');
        expect(getItemRarityName(6)).toBe('Unknown');
        expect(getItemRarityColor(5)).toBe('#8A2BE2');
        expect(getItemRarityColor(0)).toBe('#8B4513');
    });
});

describe('isPetReadyAt', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns true when readyAt (unix seconds) is in the past', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const nowSeconds = Date.now() / 1000;
        expect(isPetReadyAt(nowSeconds - 10)).toBe(true);
    });

    it('returns true exactly at the ready time', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const nowSeconds = Date.now() / 1000;
        expect(isPetReadyAt(nowSeconds)).toBe(true);
    });

    it('returns false when readyAt is in the future', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const nowSeconds = Date.now() / 1000;
        expect(isPetReadyAt(nowSeconds + 3600)).toBe(false);
    });
});
