import { describe, expect, it } from 'vitest';
import {
    battleStats,
    bondBonusPercent,
    emptyGenes,
    nextTierCut,
    petGrowth,
    planGeneSpend,
    roomFor,
} from '../../../src/utils/pets';

/**
 * The spec's worked example (docs/battle-protocol.md §F, "Attributes 2.0: ruleset layout 4"):
 * pairs 0 to 11 are 7, 62, 45, 30, 71, 18, 0, 0, 55, 73, 81, 39, so the birth genes are
 * HP 62, ATK 45, DEF 30, INT 71, MDEF 18 and SPD 55, total 281, birth tier 1.
 */
const DNA = 398173550000187130456207n;
const TRAINED = { hp: 3, atk: 12, def: 0, int: 6, mdef: 0, spd: 9 };

describe('petGrowth', () => {
    it('reads a pet with no progress row as having trained nothing, with every point its levels earned', () => {
        const growth = petGrowth({ dna: DNA, level: 21, rarity: 1 }, null);
        expect(growth.birth).toEqual({ hp: 62, atk: 45, def: 30, int: 71, mdef: 18, spd: 55 });
        expect(growth.trained).toEqual(emptyGenes());
        expect(growth.total).toBe(281);
        expect(growth.unspent).toBe(60);
        expect(growth.bond).toBe(0);
        expect(growth.tier).toBe(1);
        expect(growth.birthTier).toBe(1);
        expect(growth.nextCut).toBe(298);
    });

    it("takes the backend's trained points, unspent points, Bond and tier when it has a row", () => {
        const growth = petGrowth(
            { dna: DNA, level: 21, rarity: 1 },
            { trainedGenes: TRAINED, unspentGenePoints: 30, bond: 430, tier: 2 },
        );
        expect(growth.genes).toEqual({ hp: 65, atk: 57, def: 30, int: 77, mdef: 18, spd: 64 });
        expect(growth.total).toBe(311);
        expect(growth.unspent).toBe(30);
        expect(growth.tier).toBe(2);
        expect(growth.birthTier).toBe(1);
        expect(growth.bondPercent).toBe(2.1);
        expect(growth.nextCut).toBe(347);
    });

    it('gives a level 1 pet no points to spend', () => {
        expect(petGrowth({ dna: DNA, level: 1, rarity: 1 }).unspent).toBe(0);
    });
});

describe('Bond and tier helpers', () => {
    it('adds 0.1 percent for every 20 Bond, up to 5 at 1000', () => {
        expect(bondBonusPercent(0)).toBe(0);
        expect(bondBonusPercent(19)).toBe(0);
        expect(bondBonusPercent(20)).toBe(0.1);
        expect(bondBonusPercent(430)).toBe(2.1);
        expect(bondBonusPercent(1000)).toBe(5);
        expect(bondBonusPercent(5000)).toBe(5);
    });

    it('names the cut the next tier starts at, and none past Fable', () => {
        expect(nextTierCut(1)).toBe(298);
        expect(nextTierCut(6)).toBe(492);
        expect(nextTierCut(7)).toBeNull();
    });
});

describe('planGeneSpend', () => {
    const growth = petGrowth({ dna: DNA, level: 3, rarity: 1 }, null); // 6 points to spend

    it('accepts a spend within the points and under 99, and reports the tier it reaches', () => {
        const plan = planGeneSpend(growth, { ...emptyGenes(), spd: 4, atk: 2 });
        expect(plan.problem).toBeNull();
        expect(plan.spent).toBe(6);
        expect(plan.remaining).toBe(0);
        expect(plan.total).toBe(287);
        expect(plan.tier).toBe(1);
    });

    it('refuses nothing staged, more than the pet has, and a gene over 99', () => {
        expect(planGeneSpend(growth, emptyGenes()).problem).toMatch(/at least one/);
        expect(planGeneSpend(growth, { ...emptyGenes(), hp: 7 }).problem).toMatch(/Only 6 points/);
        const full = petGrowth({ dna: DNA, level: 40, rarity: 1 }, null);
        expect(planGeneSpend(full, { ...emptyGenes(), int: 29 }).problem).toMatch(/above 99/);
    });

    it('lets a stat take only what is left and what fits under 99', () => {
        const full = petGrowth({ dna: DNA, level: 40, rarity: 1 }, null); // 117 points
        expect(roomFor(full, emptyGenes(), 'int')).toBe(28);
        expect(roomFor(growth, { ...emptyGenes(), hp: 5 }, 'atk')).toBe(1);
    });
});

describe('battleStats', () => {
    it("gives an EVM pet the spec's worked example stats under layout 4", () => {
        const stats = battleStats({ chain: 'evm', dna: DNA, rarity: 1, level: 21, trained: TRAINED, bond: 430 });
        expect([stats.hp, stats.atk, stats.def, stats.int, stats.mdef, stats.spd, stats.element]).toEqual([
            528n,
            118n,
            89n,
            140n,
            77n,
            126n,
            1n,
        ]);
        expect(stats.tier).toBe(2);
    });

    it('keeps the older rule, with no SPD, for a Solana pet', () => {
        const stats = battleStats({ chain: 'solana', dna: 7934056188134207n, rarity: 3, level: 10 });
        expect(stats.spd).toBeNull();
        expect(stats.tier).toBe(3);
        expect(stats.hp).toBeGreaterThan(0n);
    });
});
