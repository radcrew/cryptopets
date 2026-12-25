import { describe, expect, it } from 'vitest';

import { effectiveBond, growthOf, planAllocation, trainedColumns } from '@features/progression/genes';

const ZERO = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };
const BIRTH = { hp: 50, atk: 50, def: 50, int: 50, mdef: 50, spd: 50 };

/** A 24-digit DNA from its twelve pairs, pair 0 first. */
function dnaFromPairs(pairs: number[]): string {
    return pairs.reduce((dna, pair, i) => dna + BigInt(pair) * 100n ** BigInt(i), 0n).toString();
}

describe('planAllocation', () => {
    it('spends points freely across stats up to what the level has earned', () => {
        // Level 4 earns 9 points.
        const plan = planAllocation({ level: 4, birth: BIRTH, trained: ZERO, points: { ...ZERO, atk: 6, spd: 3 } });
        expect(plan).toEqual({ ...ZERO, atk: 6, spd: 3 });
    });

    it('adds to what was already trained rather than replacing it', () => {
        const plan = planAllocation({ level: 4, birth: BIRTH, trained: { ...ZERO, atk: 6 }, points: { ...ZERO, atk: 2 } });
        expect(plan).toEqual({ ...ZERO, atk: 8 });
    });

    it('refuses to spend more than the level has earned', () => {
        expect(planAllocation({ level: 4, birth: BIRTH, trained: { ...ZERO, hp: 6 }, points: { ...ZERO, def: 4 } })).toBe(
            'not-enough-points',
        );
        expect(planAllocation({ level: 1, birth: BIRTH, trained: ZERO, points: { ...ZERO, hp: 1 } })).toBe('not-enough-points');
    });

    it('refuses a stat that would pass 99 counting its birth gene', () => {
        const birth = { ...BIRTH, int: 95 };
        expect(planAllocation({ level: 10, birth, trained: ZERO, points: { ...ZERO, int: 5 } })).toBe('gene-over-max');
        expect(planAllocation({ level: 10, birth, trained: ZERO, points: { ...ZERO, int: 4 } })).toEqual({ ...ZERO, int: 4 });
    });

    it('refuses an empty or negative spend', () => {
        expect(planAllocation({ level: 10, birth: BIRTH, trained: ZERO, points: ZERO })).toBe('nothing-to-spend');
        expect(planAllocation({ level: 10, birth: BIRTH, trained: ZERO, points: { ...ZERO, hp: 3, atk: -1 } })).toBe(
            'nothing-to-spend',
        );
    });
});

describe('effectiveBond', () => {
    it('keeps Bond for the owner who earned it, in any spelling of the address', () => {
        expect(effectiveBond(400, '0xAbC0000000000000000000000000000000000001', '0xabc0000000000000000000000000000000000001')).toBe(
            400,
        );
    });

    it('reads 0 after a sale, and when nobody has earned any', () => {
        expect(effectiveBond(400, '0xabc0000000000000000000000000000000000001', '0xdef0000000000000000000000000000000000002')).toBe(0);
        expect(effectiveBond(400, null, '0xdef0000000000000000000000000000000000002')).toBe(0);
    });
});

describe('growthOf', () => {
    const owner = '0xabc0000000000000000000000000000000000001';

    it('counts unspent points from the greater of the row and roster levels', () => {
        const view = growthOf(
            { level: 3, bond: 0, bondOwner: null, ...trainedColumns({ ...ZERO, atk: 4 }) },
            { dna: dnaFromPairs(Array(12).fill(10)), owner, level: 5 },
        );
        // Level 5 earns 12; 4 are spent.
        expect(view.unspentGenePoints).toBe(8);
        expect(view.trained).toEqual({ ...ZERO, atk: 4 });
    });

    it('raises the tier as trained points carry the gene total past a cut', () => {
        // Six genes of 49 is 294, under the Uncommon cut of 298.
        const dna = dnaFromPairs([0, 49, 49, 49, 49, 49, 0, 0, 49, 0, 0, 0]);
        const born = growthOf({ level: 10, bond: 0, bondOwner: null, ...trainedColumns(ZERO) }, { dna, owner, level: 10 });
        expect(born.tier).toBe(1);
        const raised = growthOf(
            { level: 10, bond: 0, bondOwner: null, ...trainedColumns({ ...ZERO, spd: 4 }) },
            { dna, owner, level: 10 },
        );
        expect(raised.tier).toBe(2);
    });

    it('shows Bond only to the owner who earned it', () => {
        const dna = dnaFromPairs(Array(12).fill(10));
        const row = { level: 1, bond: 250, bondOwner: owner, ...trainedColumns(ZERO) };
        expect(growthOf(row, { dna, owner, level: 1 }).bond).toBe(250);
        expect(growthOf(row, { dna, owner: '0xdef0000000000000000000000000000000000002', level: 1 }).bond).toBe(0);
    });
});
