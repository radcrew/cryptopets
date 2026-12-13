import { describe, expect, it } from 'vitest';
import type { Pet } from '@shared/core';

import { TALL, WIDE } from '@components/shore/layout';
import { gaitOf } from '@components/shore/parts/gait';
import { makeClaims, startingPoints, strollFrom, walkwayOf } from '@components/shore/roam';

/** A steady stand-in for Math.random, so a stroll can be replayed. */
const seeded = (seed: number) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
};

describe('the paths pets walk on the Sky Islands', () => {
    for (const layout of [WIDE, TALL]) {
        const walkway = walkwayOf(layout.paths);

        it(`joins every point it names, on the ${layout.name} painting`, () => {
            for (const [a, b] of layout.paths.links) {
                expect(layout.paths.points[a], a).toBeDefined();
                expect(layout.paths.points[b], b).toBeDefined();
            }
            for (const point of walkway.rests) expect(walkway.next(point).length, point).toBeGreaterThan(0);
        });

        it(`walks only along its links, and stops only on a free resting point, on the ${layout.name} painting`, () => {
            const claims = makeClaims();
            claims.take(layout.paths.homes.arena![1], 'someone else');
            const random = seeded(7);
            for (const start of walkway.rests) {
                for (let n = 0; n < 20; n++) {
                    const route = strollFrom(walkway, start, (point) => claims.free(point, 'me'), random);
                    route.slice(1).forEach((point, i) => expect(walkway.next(route[i])).toContain(point));
                    const end = route[route.length - 1];
                    if (route.length > 1) {
                        expect(walkway.rests.has(end)).toBe(true);
                        expect(end).not.toBe(layout.paths.homes.arena![1]);
                    }
                }
            }
        });
    }

    it('stays put when there is nowhere free to go', () => {
        const walkway = walkwayOf(WIDE.paths);
        expect(strollFrom(walkway, 'ar1', () => false, seeded(3))).toEqual(['ar1']);
    });

    it('spreads the pets over the islands before doubling any up', () => {
        const starts = startingPoints(WIDE.paths, ['arena', 'hall', 'stones']);
        expect(starts.slice(0, 3)).toEqual([WIDE.paths.homes.arena![0], WIDE.paths.homes.hall![0], WIDE.paths.homes.stones![0]]);
        expect(new Set(starts).size).toBe(starts.length);
    });

    it('holds a resting point for one pet at a time', () => {
        const claims = makeClaims();
        claims.take('ar1', 'a');
        expect(claims.free('ar1', 'a')).toBe(true);
        expect(claims.free('ar1', 'b')).toBe(false);
        claims.leave('ar1', 'b');
        expect(claims.free('ar1', 'b')).toBe(false);
        claims.leave('ar1', 'a');
        expect(claims.free('ar1', 'b')).toBe(true);
    });
});

describe('gaitOf', () => {
    // DNA whose traits name the animal: body from speciesId (mod 8), animal from DNA pairs 6, 3 and 2.
    const pet = (body: number, animal: number) => {
        // animal = (species * 7 + pair3 * 3 + pair2) % 15, with species = speciesId here and pairs 3
        // and 2 chosen to land on `animal`.
        const pair2 = (((animal - body * 7) % 15) + 15) % 15;
        const dna = BigInt(body) * 100n ** 6n + BigInt(pair2) * 100n ** 2n;
        return { dna, rarity: 1, speciesId: body } as Pick<Pet, 'dna' | 'rarity' | 'speciesId'>;
    };

    it('lets each animal move the way its body does', () => {
        expect(gaitOf(pet(0, 10))).toBe('lumber'); // moose
        expect(gaitOf(pet(3, 10))).toBe('scurry'); // meerkat
        expect(gaitOf(pet(5, 7))).toBe('waddle'); // swan
        expect(gaitOf(pet(7, 10))).toBe('strut'); // velociraptor
        expect(gaitOf(pet(4, 13))).toBe('crawl'); // komodo dragon
        expect(gaitOf(pet(0, 9))).toBe('flop'); // walrus
        expect(gaitOf(pet(2, 0))).toBe('trot'); // fox
    });
});
