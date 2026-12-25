import { describe, expect, it } from 'vitest';

import {
    addGenes,
    birthGenes,
    DEFAULT_TIER_CUTS,
    emptyGenes,
    GENE_TOTAL_MAX,
    genePointsEarned,
    geneTotal,
    tierFor,
} from '../../src/progression';

/** Builds a 24-digit DNA from its twelve pairs, pair 0 first (the lowest two digits). */
function dnaFromPairs(pairs: number[]): bigint {
    return pairs.reduce((dna, pair, i) => dna + BigInt(pair) * 100n ** BigInt(i), 0n);
}

describe('birthGenes', () => {
    it('reads pairs 1 to 5 and pair 8, ignoring element, looks, range, potential and temperament', () => {
        //                   el  hp atk def int mdef look look spd range pot temp
        const dna = dnaFromPairs([7, 11, 22, 33, 44, 55, 66, 77, 88, 91, 92, 93]);
        expect(birthGenes(dna)).toEqual({ hp: 11, atk: 22, def: 33, int: 44, mdef: 55, spd: 88 });
    });

    it('reads a maximal pet as 99 in every stat', () => {
        const dna = dnaFromPairs(Array(12).fill(99));
        expect(geneTotal(birthGenes(dna))).toBe(GENE_TOTAL_MAX);
    });
});

describe('genePointsEarned', () => {
    it('earns nothing at level 1 and three for each level after', () => {
        expect(genePointsEarned(1)).toBe(0);
        expect(genePointsEarned(2)).toBe(3);
        expect(genePointsEarned(100)).toBe(297);
    });

    it('never goes negative for a level under 1', () => {
        expect(genePointsEarned(0)).toBe(0);
    });
});

describe('tierFor', () => {
    it('matches DnaLib.tierFor at every cut with the default cuts', () => {
        expect(tierFor(0)).toBe(1);
        expect(tierFor(297)).toBe(1);
        expect(tierFor(298)).toBe(2);
        expect(tierFor(346)).toBe(2);
        expect(tierFor(347)).toBe(3);
        expect(tierFor(390)).toBe(4);
        expect(tierFor(430)).toBe(5);
        expect(tierFor(459)).toBe(6);
        expect(tierFor(491)).toBe(6);
        expect(tierFor(492)).toBe(7);
        expect(tierFor(GENE_TOTAL_MAX)).toBe(7);
    });

    it('takes retuned cuts', () => {
        expect(tierFor(100, [50, 100, 150, 200, 250, 300])).toBe(3);
    });

    it('refuses a cut list of the wrong length', () => {
        expect(() => tierFor(100, DEFAULT_TIER_CUTS.slice(1))).toThrow();
    });
});

describe('addGenes', () => {
    it('adds trained points to birth genes stat by stat', () => {
        const birth = { hp: 10, atk: 20, def: 30, int: 40, mdef: 50, spd: 60 };
        const trained = { ...emptyGenes(), atk: 5, spd: 39 };
        expect(addGenes(birth, trained)).toEqual({ hp: 10, atk: 25, def: 30, int: 40, mdef: 50, spd: 99 });
    });
});
