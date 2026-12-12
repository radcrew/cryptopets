import { describe, expect, it, vi } from 'vitest';
import type { StrikeLogEntry, TeamStrikeView } from '@shared/core';

import {
    ARCHETYPE_DELIVERY,
    choreograph,
    choreographTeam,
    deliveryOf,
    FIRE_MS,
    IMPACT_MS,
    showLength,
    type Delivery,
    type StrikeShow,
} from '@components/game/battle-stage/choreography';
import { lungeOnPage, shootOnPage, type StrikeLine } from '@components/game/battle-stage/page-strike';

const entry = (over: Partial<StrikeLogEntry> = {}): StrikeLogEntry => ({
    round: 1,
    attacker: 1,
    isMagic: false,
    crit: false,
    damage: 10n,
    heal: 0n,
    elementMult: 100,
    furyTriggered: false,
    rebirthTriggered: false,
    hp1After: 90n,
    hp2After: 80n,
    ...over,
});

const teamStrike = (over: Partial<TeamStrikeView> = {}): TeamStrikeView => ({
    round: 0,
    side: 0,
    actor: 0,
    target: 1,
    victim: 1,
    isMagic: false,
    crit: false,
    damage: 12,
    elementMult: 100,
    combo: 0,
    longShot: false,
    furyTriggered: false,
    temperament: false,
    exposed: false,
    guarded: false,
    secondChance: false,
    knockedOut: false,
    heal: 0,
    healed: null,
    victimHpAfter: 40,
    ...over,
});

const RANGES: Delivery[] = ['melee', 'reach', 'ranged'];

describe('how a blow is delivered', () => {
    // Decided per strike, from whether it was a spell, the same pet lunged one turn and shot the
    // next, which looked like a fault. A pet fights its archetype's way on every strike.
    it("fights each duel pet its archetype's way on every strike, spell or weapon", () => {
        const styles = { fighter: 'melee', enemy: 'ranged' } as const;
        for (const isMagic of [false, true]) {
            expect(choreograph(entry({ attacker: 1, isMagic }), styles).delivery).toBe('melee');
            expect(choreograph(entry({ attacker: 2, isMagic }), styles).delivery).toBe('ranged');
        }
        // A spell still looks like one.
        expect(choreograph(entry({ isMagic: true }), styles).style).toBe('magic');
        expect(choreograph(entry()).delivery).toBe('melee');
    });

    it('gives the casters a ranged style, Cunning a reach, and the rest melee', () => {
        expect(ARCHETYPE_DELIVERY).toEqual(['melee', 'melee', 'melee', 'reach', 'melee', 'ranged', 'ranged', 'melee']);
        expect(deliveryOf(5)).toBe('ranged'); // Sage
        expect(deliveryOf(6)).toBe('ranged'); // Rebirth
        expect(deliveryOf(3)).toBe('reach'); // Cunning
        expect(deliveryOf(0)).toBe('melee'); // Tank
        expect(deliveryOf(undefined)).toBe('melee');
        expect(deliveryOf(99)).toBe('melee');
    });

    it("strikes a team battle's blow as the attacker fights, spell or weapon", () => {
        for (const range of RANGES) {
            expect(choreographTeam(teamStrike(), range).delivery).toBe(range);
            expect(choreographTeam(teamStrike({ isMagic: true }), range).delivery).toBe(range);
        }
    });

    it('fires a long shot from afar when the range is not known, since only a Ranged pet makes one', () => {
        expect(choreographTeam(teamStrike()).delivery).toBe('melee');
        expect(choreographTeam(teamStrike({ longShot: true })).delivery).toBe('ranged');
    });
});

describe("a blow's power", () => {
    it('grows with an element advantage and shrinks with a disadvantage', () => {
        const plain = choreograph(entry()).power;
        expect(plain).toBe(1);
        expect(choreograph(entry({ elementMult: 115 })).power).toBeGreaterThan(plain);
        expect(choreograph(entry({ elementMult: 85 })).power).toBeLessThan(plain);
    });

    it('grows again on a critical hit and a knockout', () => {
        const advantage = choreograph(entry({ elementMult: 115 })).power;
        const crit = choreograph(entry({ elementMult: 115, crit: true })).power;
        expect(crit).toBeGreaterThan(advantage);
        expect(choreographTeam(teamStrike({ crit: true, knockedOut: true })).power).toBeGreaterThan(choreographTeam(teamStrike({ crit: true })).power);
    });

    it('fizzles smaller than any landed blow when the blow did no damage', () => {
        const fizzle = choreograph(entry({ damage: 0n, crit: true, elementMult: 115 })).power;
        expect(fizzle).toBeLessThan(choreograph(entry({ elementMult: 85 })).power);
    });
});

describe('showLength', () => {
    it('settles every delivery and every kind of blow before the next strike: 650 ms in a team battle', () => {
        const shows: StrikeShow[] = [];
        for (const range of RANGES)
            for (const isMagic of [false, true])
                for (const crit of [false, true])
                    for (const secondChance of [false, true])
                        for (const knockedOut of [false, true])
                            for (const elementMult of [85, 100, 115])
                                for (const damage of [0, 12])
                                    shows.push(choreographTeam(teamStrike({ isMagic, crit, secondChance, knockedOut, elementMult, damage, heal: crit ? 3 : 0 }), range));
        for (const isMagic of [false, true])
            for (const crit of [false, true])
                for (const rebirthTriggered of [false, true]) shows.push(choreograph(entry({ isMagic, crit, rebirthTriggered })));

        expect(new Set(shows.map((s) => s.delivery))).toEqual(new Set(RANGES));
        for (const show of shows) {
            expect(showLength(show)).toBeLessThan(650);
            expect(showLength(show)).toBeGreaterThan(IMPACT_MS);
        }
    });
});

describe('a strike played on the page', () => {
    /** A strike from the left toward a victim 300 px to the right. */
    const line: StrikeLine = { from: { x: 0, y: 0 }, to: { x: 300, y: 0 }, ux: 1, uy: 0, reach: 90 };

    /** How far each keyframe moves the attacker toward its victim, in pixels. */
    const toward = (delivery: Delivery) => {
        const attacker = document.createElement('div');
        const animate = vi.fn();
        attacker.animate = animate;
        lungeOnPage(attacker, line, { ...choreograph(entry()), delivery });
        const frames = animate.mock.calls[0]![0] as { transform: string }[];
        return frames.map((frame) => Number(/translate\((-?[\d.]+)px/.exec(frame.transform)?.[1] ?? 0));
    };

    it('fires a shot without lunging: the attacker only rears back and recoils', () => {
        const moves = toward('ranged');
        expect(Math.max(...moves)).toBe(0);
        expect(Math.min(...moves)).toBeLessThan(0);
    });

    it('lunges a long weapon less far than a short one, and both toward the victim', () => {
        const reach = Math.max(...toward('reach'));
        expect(reach).toBeGreaterThan(0);
        expect(reach).toBeLessThan(Math.max(...toward('melee')));
    });
});

describe('a shot fired on the page, where the stage cannot draw one', () => {
    const line: StrikeLine = { from: { x: 100, y: 100 }, to: { x: 400, y: 100 }, ux: 1, uy: 0, reach: 90 };

    it('flies a glowing ball in the attacker\'s element from it toward the victim, gone once the blow lands', () => {
        vi.useFakeTimers();
        try {
            const frame = document.createElement('div');
            document.body.append(frame);
            const shot = shootOnPage(frame, line, 0)!;
            expect(document.body.contains(shot)).toBe(true);
            expect(shot.style.boxShadow).toContain('#ff7a2e'); // Fire
            vi.advanceTimersByTime(IMPACT_MS + 40);
            expect(document.body.contains(shot)).toBe(false);
            frame.remove();
        } finally {
            vi.useRealTimers();
        }
    });

    it('leaves only once the attacker has reared back', () => {
        const frame = document.createElement('div');
        const animate = vi.fn();
        const make = document.createElement.bind(document);
        const spy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
            const el = make(tag);
            (el as unknown as { animate: typeof animate }).animate = animate;
            return el;
        });
        try {
            shootOnPage(frame, line, undefined);
            const frames = animate.mock.calls[0]![0] as { opacity: number; offset: number }[];
            expect(frames[1]).toMatchObject({ opacity: 0, offset: FIRE_MS / IMPACT_MS });
            expect(frames.at(-1)).toMatchObject({ opacity: 1, offset: 1 });
        } finally {
            spy.mockRestore();
            document.querySelectorAll('[data-page-shot]').forEach((el) => el.remove());
        }
    });
});
