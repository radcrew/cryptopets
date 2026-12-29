import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pet } from '@shared/core';

import { TALL, WIDE, type Point } from '@components/shore/layout';
import { gaitOf } from '@components/shore/parts/gait';
import { footprintOf } from '@components/shore/parts/shore-pet';
import { Crowd, placeWalkers, startingPoints, strollFrom, walkwayOf, type Footprint, type Walk } from '@components/shore/roam';

/** A steady stand-in for Math.random, so a stroll can be replayed. */
const seeded = (seed: number) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
};

type Box = { l: number; r: number; t: number; b: number };
const roomOf = (a: Point, b: Point, f: Footprint): Box => ({
    l: Math.min(a[0], b[0]) - f.half,
    r: Math.max(a[0], b[0]) + f.half,
    t: Math.min(a[1], b[1]) - f.above,
    b: Math.max(a[1], b[1]) + f.below,
});
const meet = (p: Box, q: Box) => p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;

const WALKER_NAMES = [['CrossBred'], ['Sparring'], ['Yasu', 'Bell'], ['Offspring'], ['Jason'], ['warrior'], ['Strong'], ['Leon']];

afterEach(() => {
    vi.useRealTimers();
});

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
            const taken = layout.paths.homes.arena![1];
            const random = seeded(7);
            for (const start of walkway.rests) {
                for (let n = 0; n < 20; n++) {
                    const route = strollFrom(walkway, start, (point) => point !== taken, random);
                    route.slice(1).forEach((point, i) => expect(walkway.next(route[i])).toContain(point));
                    const end = route[route.length - 1];
                    if (route.length > 1) {
                        expect(walkway.rests.has(end)).toBe(true);
                        expect(end).not.toBe(taken);
                    }
                }
            }
        });

        // The pets never meet: not where they start, not walking, not waiting for one another.
        it(`never lets two pets meet, on the ${layout.name} painting`, () => {
            vi.useFakeTimers();
            const scale = layout === WIDE ? 1 : 0.5;
            const feet = WALKER_NAMES.map((names) => footprintOf(names, 64, scale));
            const starts = placeWalkers(walkway, startingPoints(layout.paths, ['arena', 'hall', 'stones', 'training', 'market', 'nest']), feet);
            const crowd = new Crowd(walkway, false, seeded(11));
            const rooms = new Map<number, Box>();
            const last = new Map<number, Point>();
            let steps = 0;
            starts.forEach((start, i) => {
                if (!start) return;
                crowd.join(String(i), start, feet[i], 40, (walk: Walk) => {
                    // While a step plays the pet is anywhere between where it was and where it goes.
                    rooms.set(i, roomOf(last.get(i) ?? walk.at, walk.at, feet[i]));
                    if (walk.walking) steps += 1;
                    last.set(i, walk.at);
                });
            });
            expect(rooms.size).toBeGreaterThan(3);
            for (let t = 0; t < 300_000; t += 100) {
                vi.advanceTimersByTime(100);
                const placed = [...rooms.entries()];
                for (const [i, a] of placed) for (const [j, b] of placed) if (i < j) expect(meet(a, b), `${i} and ${j} at ${t}ms`).toBe(false);
            }
            // And they did walk: hundreds of steps in five minutes.
            expect(steps).toBeGreaterThan(200);
        });
    }

    // A hidden tab holds its timers back while the steps' transitions run on, and the pets slid
    // about the islands on return; out of sight, they stand still instead.
    it('stands everyone still while paused, and sets them walking again after', () => {
        vi.useFakeTimers();
        const walkway = walkwayOf(WIDE.paths);
        const feet = WALKER_NAMES.map((names) => footprintOf(names, 64, 1));
        const starts = placeWalkers(walkway, startingPoints(WIDE.paths, ['arena', 'hall', 'stones', 'training', 'market', 'nest']), feet);
        const crowd = new Crowd(walkway, false, seeded(5));
        const latest = new Map<number, Walk>();
        let steps = 0;
        starts.forEach((start, i) => {
            if (!start) return;
            crowd.join(String(i), start, feet[i], 40, (walk: Walk) => {
                latest.set(i, walk);
                if (walk.walking) steps += 1;
            });
        });
        vi.advanceTimersByTime(20_000);
        expect(steps).toBeGreaterThan(0);

        crowd.setPaused(true);
        // Each stands at the end of its step, at once, not walking.
        for (const walk of latest.values()) expect(walk).toMatchObject({ walking: false, seconds: 0 });
        const before = steps;
        vi.advanceTimersByTime(120_000);
        expect(steps).toBe(before);

        crowd.setPaused(false);
        vi.advanceTimersByTime(20_000);
        expect(steps).toBeGreaterThan(before);
    });

    it('stays put when there is nowhere free to go', () => {
        const walkway = walkwayOf(WIDE.paths);
        expect(strollFrom(walkway, 'ar1', () => false, seeded(3))).toEqual(['ar1']);
    });

    it('spreads the pets over the islands before doubling any up', () => {
        const starts = startingPoints(WIDE.paths, ['arena', 'hall', 'stones']);
        expect(starts.slice(0, 3)).toEqual([WIDE.paths.homes.arena![0], WIDE.paths.homes.hall![0], WIDE.paths.homes.stones![0]]);
        expect(new Set(starts).size).toBe(starts.length);
    });

    it('starts pets apart, and keeps one off the islands when there is no room left for it', () => {
        const walkway = walkwayOf(WIDE.paths);
        const huge: Footprint = { half: 900, above: 500, below: 500 };
        expect(placeWalkers(walkway, ['ar1', 'ar2', 'ar3'], [huge, huge])).toEqual(['ar1', null]);
        const small = footprintOf(['Yasu'], 64, 1);
        const placed = placeWalkers(walkway, ['ar1', 'ar2', 'ar3', 'ar4'], [small, small, small]);
        expect(placed.filter(Boolean)).toHaveLength(3);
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
        expect(gaitOf(pet(6, 2))).toBe('waddle'); // duck
        expect(gaitOf(pet(7, 10))).toBe('strut'); // velociraptor
        expect(gaitOf(pet(4, 13))).toBe('crawl'); // komodo dragon
        expect(gaitOf(pet(0, 9))).toBe('flop'); // walrus
        expect(gaitOf(pet(0, 5))).toBe('swim'); // whale
        expect(gaitOf(pet(2, 0))).toBe('trot'); // fox
    });
});
