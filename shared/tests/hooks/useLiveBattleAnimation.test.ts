// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { EVENT_KINDS, type StrikeLogEntry } from '@cryptopets/protocol';
import {
    useLiveBattleAnimation,
    describeMechanicalLogEntry,
} from '../../src/hooks/battle/useLiveBattleAnimation';

function entry(overrides: Partial<StrikeLogEntry>): StrikeLogEntry {
    return {
        round: 0,
        attacker: 1,
        isMagic: false,
        crit: false,
        damage: 10n,
        heal: 0n,
        elementMult: 100,
        furyTriggered: false,
        rebirthTriggered: false,
        hp1After: 90n,
        hp2After: 100n,
        ...overrides,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe('useLiveBattleAnimation', () => {
    it('reports done=true and full HP with no log to animate', () => {
        const { result } = renderHook(() => useLiveBattleAnimation(null, null, null, true));
        expect(result.current).toEqual({
            hp1Percent: 100,
            hp2Percent: 100,
            flourish: null,
            done: true,
            history: [],
            strike: null,
            strikeCount: 0,
            replay: expect.any(Function),
        });
    });

    it('starts at full HP before any strike has played', () => {
        const log = [entry({ hp1After: 90n, hp2After: 80n })];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true));
        expect(result.current.hp1Percent).toBe(100);
        expect(result.current.hp2Percent).toBe(100);
        expect(result.current.flourish).toBeNull();
        expect(result.current.done).toBe(false);
    });

    it('plays one strike per interval and reports done once the log is exhausted', () => {
        const log = [
            entry({ attacker: 1, hp1After: 100n, hp2After: 80n }),
            entry({ attacker: 2, hp1After: 90n, hp2After: 80n }),
        ];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true));
        expect(result.current.done).toBe(false);
        expect(result.current.history).toEqual([]);

        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.hp2Percent).toBe(80);
        expect(result.current.done).toBe(false);
        expect(result.current.history).toEqual([log[0]]);

        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.hp1Percent).toBe(90);
        expect(result.current.done).toBe(true);
        expect(result.current.history).toEqual(log);

        // No further strikes to play; advancing time further changes nothing.
        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.done).toBe(true);
        expect(result.current.history).toEqual(log);
    });

    it('does not advance while inactive', () => {
        const log = [entry({}), entry({})];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, false));
        act(() => { vi.advanceTimersByTime(5000); });
        expect(result.current.done).toBe(false);
        expect(result.current.flourish).toBeNull();
    });

    it('describes a critical hit with element advantage', () => {
        const log = [entry({ crit: true, elementMult: 115, isMagic: true })];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true));
        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.flourish).toBe(
            'Your pet lands a magic strike — critical hit! (element advantage)',
        );
    });

    it('describes an opponent strike with Fury and Rebirth flags', () => {
        const log = [entry({ attacker: 2, furyTriggered: true, rebirthTriggered: true })];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true));
        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.flourish).toBe(
            'The opponent lands a physical strike (Fury!) — Rebirth saved a killing blow!',
        );
    });

    it('clamps a percentage that would exceed 100 (heal overshoot guard)', () => {
        const log = [entry({ hp1After: 150n, hp2After: 100n })]; // shouldn't happen, but must not render >100%
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true));
        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.hp1Percent).toBe(100);
    });

    it('replay() restarts the same log from the top and plays it again', () => {
        const log = [
            entry({ attacker: 1, hp1After: 100n, hp2After: 80n }),
            entry({ attacker: 2, hp1After: 90n, hp2After: 80n }),
        ];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true));

        act(() => { vi.advanceTimersByTime(700); });
        act(() => { vi.advanceTimersByTime(700); }); // play the whole log out
        expect(result.current.done).toBe(true);
        expect(result.current.hp1Percent).toBe(90);

        act(() => { result.current.replay(); });
        expect(result.current.done).toBe(false);
        expect(result.current.hp1Percent).toBe(100); // back to full, nothing played yet
        expect(result.current.history).toEqual([]);

        act(() => { vi.advanceTimersByTime(700); });
        act(() => { vi.advanceTimersByTime(700); }); // plays through again, same log reference
        expect(result.current.done).toBe(true);
        expect(result.current.history).toEqual(log);
    });

    it('never shows a pet still standing at 0%', () => {
        // 1 HP of 500 is 0.2%, which whole-number division floors to 0: a pet reading 0
        // while it fights on.
        const log = [entry({ hp1After: 1n, hp2After: 0n })];
        const { result } = renderHook(() => useLiveBattleAnimation(log, 500n, 100n, true));
        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.hp1Percent).toBe(1);
        expect(result.current.hp2Percent).toBe(0);
    });

    describe('with the renderer timing', () => {
        const log = [
            entry({ attacker: 1, hp1After: 100n, hp2After: 80n }),
            entry({ attacker: 2, hp1After: 0n, hp2After: 80n }),
        ];
        const timing = { impactMs: 260, tailMs: 1500 };

        it('starts each strike at once, but moves HP, the log and the flourish only on its impact', () => {
            const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true, timing));

            act(() => { vi.advanceTimersByTime(700); });
            // The strike is playing: the attacker is on its way, nothing has landed.
            expect(result.current.strike).toBe(log[0]);
            expect(result.current.strikeCount).toBe(1);
            expect(result.current.hp2Percent).toBe(100);
            expect(result.current.history).toEqual([]);
            expect(result.current.flourish).toBeNull();

            act(() => { vi.advanceTimersByTime(259); });
            expect(result.current.hp2Percent).toBe(100);

            act(() => { vi.advanceTimersByTime(1); });
            expect(result.current.hp2Percent).toBe(80);
            expect(result.current.history).toEqual([log[0]]);
            expect(result.current.flourish).not.toBeNull();
        });

        it('keeps the last strike on screen for its tail before reporting done', () => {
            const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true, timing));

            act(() => { vi.advanceTimersByTime(700); });
            act(() => { vi.advanceTimersByTime(700); });
            // The killing blow has begun: it is the strike on screen, and the fight is not over.
            expect(result.current.strike).toBe(log[1]);
            expect(result.current.done).toBe(false);

            act(() => { vi.advanceTimersByTime(260); });
            expect(result.current.hp1Percent).toBe(0);
            expect(result.current.done).toBe(false);

            act(() => { vi.advanceTimersByTime(1239); });
            expect(result.current.done).toBe(false);

            act(() => { vi.advanceTimersByTime(1); });
            expect(result.current.done).toBe(true);
            // The ending holds: the last strike stays the one on screen, and the whole log is in.
            expect(result.current.strike).toBe(log[1]);
            expect(result.current.strikeCount).toBe(2);
            expect(result.current.history).toEqual(log);
        });

        it('starts a replay with nothing landed', () => {
            const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true, timing));
            for (let i = 0; i < 4; i++) act(() => { vi.advanceTimersByTime(1500); });
            expect(result.current.done).toBe(true);

            act(() => { result.current.replay(); });
            expect(result.current.strike).toBeNull();
            expect(result.current.history).toEqual([]);
            expect(result.current.hp1Percent).toBe(100);
            expect(result.current.done).toBe(false);
        });
    });

    it('restarts from the top when a new log array is provided', () => {
        const log1 = [entry({ hp1After: 50n, hp2After: 100n })];
        const { result, rerender } = renderHook(
            ({ log }: { log: StrikeLogEntry[] }) => useLiveBattleAnimation(log, 100n, 100n, true),
            { initialProps: { log: log1 } },
        );
        act(() => { vi.advanceTimersByTime(700); });
        expect(result.current.hp1Percent).toBe(50);
        expect(result.current.done).toBe(true);

        const log2 = [entry({ hp1After: 100n, hp2After: 60n })];
        rerender({ log: log2 });
        expect(result.current.hp2Percent).toBe(100); // reset to full before the new log's first strike plays
        expect(result.current.done).toBe(false);
    });
});

describe('describeMechanicalLogEntry', () => {
    it('names the attacker/defender and shows damage', () => {
        const line = describeMechanicalLogEntry(entry({ round: 3, damage: 18n }), 'Rex', 'Blaze');
        expect(line).toBe('Round 3 — Rex strikes Blaze for 18 dmg');
    });

    it('flips attacker/defender for the opponent and uses the magic verb', () => {
        const line = describeMechanicalLogEntry(
            entry({ round: 1, attacker: 2, isMagic: true, damage: 5n }),
            'Rex',
            'Blaze',
        );
        expect(line).toBe('Round 1 — Blaze casts on Rex for 5 dmg');
    });

    it('appends crit/element/fury/rebirth/leech tags', () => {
        const line = describeMechanicalLogEntry(
            entry({
                round: 2,
                damage: 20n,
                crit: true,
                elementMult: 115,
                furyTriggered: true,
                rebirthTriggered: true,
                heal: 4n,
            }),
            'Rex',
            'Blaze',
        );
        expect(line).toBe(
            'Round 2 — Rex strikes Blaze for 20 dmg (Crit!, Element adv., Fury!, Rebirth!, +4 HP leeched)',
        );
    });

    it('shows "no damage" when the strike dealt none', () => {
        const line = describeMechanicalLogEntry(entry({ round: 1, damage: 0n }), 'Rex', 'Blaze');
        expect(line).toBe('Round 1 — Rex strikes Blaze for no damage');
    });
});

/** Ruleset layout 5: an event that is not a blow stays on screen a shorter while. */
describe('pacing layout 5 events', () => {
    const burn = { ...entry({ attacker: 2, damage: 6n, hp1After: 84n }), effect: { kind: EVENT_KINDS.burn, flags: 0, absorbed: 0, victimSide: 0 as const, victim: 0 } };
    const log = [entry({}), burn, entry({ hp2After: 80n })];

    it('moves on after quickMs when the entry playing is not a strike, and after a full beat otherwise', () => {
        const { result } = renderHook(() => useLiveBattleAnimation(log, 100n, 100n, true, { quickMs: 300 }));
        act(() => vi.advanceTimersByTime(700));
        expect(result.current.strikeCount).toBe(1);
        // The first entry is a strike: a full beat before the burn begins.
        act(() => vi.advanceTimersByTime(699));
        expect(result.current.strikeCount).toBe(1);
        act(() => vi.advanceTimersByTime(1));
        expect(result.current.strikeCount).toBe(2);
        // The burn is not: the next strike begins quickMs later.
        act(() => vi.advanceTimersByTime(300));
        expect(result.current.strikeCount).toBe(3);
    });

    it('words a burn as what it is, not as a strike', () => {
        expect(describeMechanicalLogEntry(burn, 'Rex', 'Sly')).toBe('Round 0 — Rex burns for 6.');
    });
});
