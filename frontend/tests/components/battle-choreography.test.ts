import { describe, expect, it } from 'vitest';
import type { StrikeLogEntry } from '@shared/core';

import { choreograph, IMPACT_MS, showLength } from '@components/game/battle-stage/choreography';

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

describe('choreograph', () => {
    it("sends the fighter at the enemy on its own strikes, and the enemy at the fighter on its", () => {
        expect(choreograph(entry({ attacker: 1 }))).toMatchObject({ attacker: 'fighter', victim: 'enemy' });
        expect(choreograph(entry({ attacker: 2 }))).toMatchObject({ attacker: 'enemy', victim: 'fighter' });
    });

    it('holds the frame and shakes the camera only on a critical hit', () => {
        expect(choreograph(entry())).toMatchObject({ freezeMs: 0, shake: 0, zoom: 1 });
        const crit = choreograph(entry({ crit: true }));
        expect(crit.freezeMs).toBeGreaterThan(0);
        expect(crit.shake).toBeGreaterThan(0);
        expect(crit.zoom).toBeGreaterThan(1);
        expect(crit.sparks).toBeGreaterThan(choreograph(entry()).sparks);
    });

    it('throws more sparks with an element advantage and fewer with a disadvantage', () => {
        const plain = choreograph(entry()).sparks;
        expect(choreograph(entry({ elementMult: 115 })).sparks).toBeGreaterThan(plain);
        expect(choreograph(entry({ elementMult: 85 })).sparks).toBeLessThan(plain);
    });

    it('stages a spell in its own colours', () => {
        expect(choreograph(entry({ isMagic: true })).style).toBe('magic');
        expect(choreograph(entry({ isMagic: true })).palette).not.toEqual(choreograph(entry()).palette);
    });

    it('only puffs when a blow does no damage', () => {
        expect(choreograph(entry({ damage: 0n }))).toMatchObject({ landed: false, sparks: 6 });
    });

    it('reads a heal, Fury and Rebirth off the log, Rebirth holding the frame longest', () => {
        const show = choreograph(entry({ heal: 3n, furyTriggered: true, rebirthTriggered: true }));
        expect(show).toMatchObject({ heal: true, fury: true, rebirth: true });
        expect(show.freezeMs).toBeGreaterThan(choreograph(entry({ crit: true })).freezeMs);
    });

    it('always settles before the next strike begins, 700 ms later', () => {
        for (const crit of [false, true])
            for (const rebirthTriggered of [false, true]) {
                const show = choreograph(entry({ crit, rebirthTriggered }));
                expect(showLength(show)).toBeLessThan(700);
                expect(showLength(show)).toBeGreaterThan(IMPACT_MS);
            }
    });
});
