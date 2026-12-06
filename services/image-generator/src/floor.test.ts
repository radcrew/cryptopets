import { describe, expect, it } from 'vitest';

import { cleanUnderneath, removeFloor, removeStrandedGround } from './floor.js';

type Rgb = readonly [number, number, number];

const SIZE = 200;
const TEAL: Rgb = [30, 140, 150];
const INK: Rgb = [20, 16, 40];
const LAVENDER: Rgb = [150, 140, 220];
const ORANGE: Rgb = [230, 120, 40];
const WHITE: Rgb = [255, 255, 255];

/** A cut-out: what `at` paints is the pet, everything else transparent, as the cut-out leaves it. */
const cutOut = (at: (x: number, y: number) => Rgb | null): Uint8Array => {
    const d = new Uint8Array(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const colour = at(x, y);
            if (!colour) continue;
            const i = (y * SIZE + x) * 4;
            d[i] = colour[0];
            d[i + 1] = colour[1];
            d[i + 2] = colour[2];
            d[i + 3] = 255;
        }
    }
    return d;
};
const alpha = (d: Uint8Array, x: number, y: number) => d[(y * SIZE + x) * 4 + 3]!;

/** White ground shut in between a pet's legs, under its body, open below where the floor was. */
const between = (x: number, y: number) => x >= 84 && x < 116 && y >= 140 && y < 180;

/** The oval of floor the model paints under a pet: centred at 100, 178, 70 across and 8 deep. */
const onFloor = (x: number, y: number) => ((x - 100) / 70) ** 2 + ((y - 178) / 8) ** 2 <= 1;
/** A pet standing on it: a body, two legs outlined in ink, their feet on the floor. */
const pet = (x: number, y: number): Rgb | null => {
    if (x >= 60 && x < 140 && y >= 60 && y < 140) return TEAL;
    for (const left of [72, 116]) {
        if (x >= left && x < left + 12 && y >= 140 && y < 180) return x === left || x === left + 11 ? INK : TEAL;
    }
    return null;
};

describe('removeFloor', () => {
    it('takes the oval of floor under a pet and keeps its legs and feet', () => {
        const d = cutOut((x, y) => pet(x, y) ?? (onFloor(x, y) ? LAVENDER : null));
        expect(removeFloor(d, SIZE, SIZE).removed).toBeGreaterThan(1000);
        // The floor's tips and its middle between the feet are gone.
        expect(alpha(d, 35, 178)).toBe(0);
        expect(alpha(d, 165, 178)).toBe(0);
        expect(alpha(d, 100, 182)).toBe(0);
        // The legs, down to where they stand, and the body stay.
        expect(alpha(d, 78, 175)).toBe(255);
        expect(alpha(d, 122, 175)).toBe(255);
        expect(alpha(d, 100, 100)).toBe(255);
    });

    it('reads the floor at its tips, so claws covering its middle are never taken for it', () => {
        // Big dark claws across the middle of the floor's lowest rows: sampled there, the floor's
        // colour would be the claws'.
        const claws = (x: number, y: number) => x >= 70 && x < 130 && y >= 172 && y < 187;
        const d = cutOut((x, y) => (claws(x, y) ? INK : pet(x, y) ?? (onFloor(x, y) ? LAVENDER : null)));
        removeFloor(d, SIZE, SIZE);
        expect(alpha(d, 100, 180)).toBe(255);
        expect(alpha(d, 72, 184)).toBe(255);
        expect(alpha(d, 35, 178)).toBe(0);
    });

    it('finds the floor from its other tip when a tail lies on the ground at one end', () => {
        // Lying on the ground past the floor's left tip, and touching it.
        const tail = (x: number, y: number) => x >= 4 && x < 40 && y >= 176 && y < 187;
        const d = cutOut((x, y) => (tail(x, y) ? ORANGE : pet(x, y) ?? (onFloor(x, y) ? LAVENDER : null)));
        expect(removeFloor(d, SIZE, SIZE).removed).toBeGreaterThan(500);
        expect(alpha(d, 165, 178)).toBe(0);
        expect(alpha(d, 10, 180)).toBe(255);
    });

    it('leaves a pet with no floor alone, a tail lying on the ground and all', () => {
        const d = cutOut((x, y) => pet(x, y) ?? (x >= 100 && x < 175 && y >= 172 && y < 180 ? ORANGE : null));
        const before = new Uint8Array(d);
        expect(removeFloor(d, SIZE, SIZE)).toMatchObject({ removed: 0 });
        expect(d).toEqual(before);
    });

    it('leaves a flat-bottomed body alone: a floor narrows to a tip, a body does not', () => {
        const d = cutOut((x, y) => (x >= 40 && x < 160 && y >= 40 && y < 160 ? [175, 175, 175] : null));
        expect(removeFloor(d, SIZE, SIZE)).toMatchObject({ removed: 0 });
    });

    it('takes nothing from an empty picture', () => {
        expect(removeFloor(new Uint8Array(SIZE * SIZE * 4), SIZE, SIZE)).toMatchObject({ removed: 0 });
    });
});

describe('removeStrandedGround', () => {
    it('takes flat white ground left between the legs, open underneath', () => {
        const d = cutOut((x, y) => pet(x, y) ?? (between(x, y) ? WHITE : null));
        expect(removeStrandedGround(d, SIZE, SIZE)).toBeGreaterThan(1000);
        expect(alpha(d, 100, 160)).toBe(0);
        expect(alpha(d, 78, 160)).toBe(255);
    });

    it('keeps a white belly, which its own outline closes underneath', () => {
        const d = cutOut((x, y) => {
            if (x >= 60 && x < 140 && y >= 60 && y < 150) {
                const rim = x < 63 || x >= 137 || y >= 147;
                const belly = x >= 70 && x < 130 && y >= 100 && y < 147;
                return rim ? INK : belly ? WHITE : TEAL;
            }
            return null;
        });
        expect(removeStrandedGround(d, SIZE, SIZE)).toBe(0);
    });

    it('keeps small white parts: a tusk or an eye\'s highlight', () => {
        const d = cutOut((x, y) => {
            if (x >= 100 && x < 106 && y >= 150 && y < 170) return WHITE;
            return x >= 60 && x < 140 && y >= 60 && y < 170 ? TEAL : null;
        });
        expect(removeStrandedGround(d, SIZE, SIZE)).toBe(0);
    });
});

describe('cleanUnderneath', () => {
    it('takes the floor first, so ground the floor shut in is open underneath and goes too', () => {
        const d = cutOut((x, y) => pet(x, y) ?? (between(x, y) ? WHITE : onFloor(x, y) ? LAVENDER : null));
        const taken = cleanUnderneath(d, SIZE, SIZE);
        expect(taken.floor).toBeGreaterThan(1000);
        expect(taken.ground).toBeGreaterThan(500);
        expect(alpha(d, 100, 160)).toBe(0);
        expect(alpha(d, 100, 100)).toBe(255);
    });
});

