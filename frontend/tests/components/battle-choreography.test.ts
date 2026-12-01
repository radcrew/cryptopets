import { describe, expect, it } from 'vitest';
import type { StrikeLogEntry, TeamStrikeView } from '@shared/core';

import { choreograph, choreographTeam, IMPACT_MS, showLength } from '@components/game/battle-stage/choreography';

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

    it('always settles before the next strike begins: 700 ms later in a duel, 650 in a team battle', () => {
        for (const crit of [false, true])
            for (const rebirthTriggered of [false, true]) {
                const show = choreograph(entry({ crit, rebirthTriggered }));
                expect(showLength(show)).toBeLessThan(650);
                expect(showLength(show)).toBeGreaterThan(IMPACT_MS);
            }
    });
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

describe('choreographTeam', () => {
    it('stages a team strike by the same rules as a duel', () => {
        // The same show, less the two sides a duel's strike also names.
        const duel: Partial<ReturnType<typeof choreograph>> = { ...choreograph(entry({ damage: 12n })) };
        delete duel.attacker;
        delete duel.victim;
        expect(choreographTeam(teamStrike())).toEqual(duel);
    });

    it('shakes the map on a knockout, and plays a second chance as Rebirth', () => {
        const knockout = choreographTeam(teamStrike({ knockedOut: true }));
        expect(knockout.shake).toBeGreaterThan(0);
        expect(knockout.sparks).toBeGreaterThan(choreographTeam(teamStrike()).sparks);
        expect(choreographTeam(teamStrike({ secondChance: true })).rebirth).toBe(true);
    });

    it('reads a lifelink heal off the plain numbers a team log carries', () => {
        expect(choreographTeam(teamStrike({ heal: 4 })).heal).toBe(true);
        expect(choreographTeam(teamStrike({ damage: 0 })).landed).toBe(false);
    });
});
