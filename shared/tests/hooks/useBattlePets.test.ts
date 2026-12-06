// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const submit = vi.hoisted(() => vi.fn());
const submitState = vi.hoisted(() => ({ isPending: false, error: null as Error | null }));
// Clears the refusal as the real hook does, so a re-render shows it gone.
const clearError = vi.hoisted(() => vi.fn(() => { submitState.error = null; }));
const backendBattle = vi.hoisted(() => ({
    current: { data: undefined as unknown, isSettled: false, error: null as Error | null },
}));
const verified = vi.hoisted(() => ({
    current: { data: undefined as unknown, error: null as Error | null },
}));

vi.mock('../../src/hooks/battle/useSubmitBattleIntent', () => ({
    useSubmitBattleIntent: () => ({ submit, isPending: submitState.isPending, error: submitState.error, clearError }),
}));
vi.mock('../../src/hooks/battle/useBackendBattle', () => ({
    useBackendBattle: () => backendBattle.current,
}));
vi.mock('../../src/hooks/battle/useVerifiedBattleReceipt', () => ({
    useVerifiedBattleReceipt: () => verified.current,
}));

import { describeBattleStage, useBattlePets } from '../../src/hooks/battle/useBattlePets';

const ACCEPTED = { battleId: 'btl_0001' };

/** A receipt shaped as the protocol types it, with the attacker winning by default. */
function receipt(attackerWon = true) {
    return {
        seed: `0x${'0'.repeat(63)}5`,
        result: { attackerWon, rounds: 7, winnerHpRemaining: 42 },
        snapshot: { attacker: { petId: 1n }, defender: { petId: 2n } },
        progression: {
            attacker: { xpAwarded: attackerWon ? 100 : 25 },
            defender: { xpAwarded: attackerWon ? 25 : 100 },
        },
    };
}

function settledWith(state: string) {
    return { data: { state }, isSettled: true, error: null };
}

beforeEach(() => {
    vi.clearAllMocks();
    submitState.isPending = false;
    submitState.error = null;
    backendBattle.current = { data: undefined, isSettled: false, error: null };
    verified.current = { data: undefined, error: null };
    submit.mockResolvedValue(ACCEPTED);
});

describe('starting a battle', () => {
    it('submits a signed intent rather than sending a transaction', async () => {
        const { result } = renderHook(() => useBattlePets());

        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2', defenderOwner: '0xdef' });
        });

        expect(submit).toHaveBeenCalledWith({
            attackerPetId: '1',
            defenderPetId: '2',
            defenderOwner: '0xdef',
        });
    });

    it('passes the room through so spectators follow along', async () => {
        const { result } = renderHook(() => useBattlePets({ roomId: 'room_1' }));

        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });

        expect(submit).toHaveBeenCalledWith(expect.objectContaining({ roomId: 'room_1' }));
    });

    it('reports the battle id as the identifier, in place of a tx hash', async () => {
        const { result } = renderHook(() => useBattlePets());
        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });

        expect(result.current.hash).toBe('btl_0001');
    });

    it('stays idle when the submission was refused', async () => {
        submit.mockResolvedValue(null);
        const { result } = renderHook(() => useBattlePets());

        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });

        expect(result.current.hash).toBeUndefined();
        expect(result.current.phase).toBe('idle');
    });
});

describe('phases', () => {
    it.each([
        ['committed', 'awaiting-vrf'],
        ['seeded', 'awaiting-vrf'],
        ['computed', 'resolving'],
        ['verified', 'resolving'],
        ['verification_failed', 'error'],
        ['forfeited', 'error'],
        ['rejected', 'error'],
        ['expired', 'error'],
    ])('maps %s to %s', (state, expected) => {
        backendBattle.current = { data: { state }, isSettled: false, error: null };
        const { result } = renderHook(() => useBattlePets());
        expect(result.current.phase).toBe(expected);
    });

    it('treats an expired battle as over: not pending, no receipt to look for, and said in words', async () => {
        // The backend expires a battle orphaned in `accepted`. Left out, it read as one still
        // starting: Start Battle stayed disabled and the overlay waited for good.
        const { result, rerender } = renderHook(() => useBattlePets());
        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });
        expect(result.current.isPending).toBe(true);

        backendBattle.current = { data: { state: 'expired' }, isSettled: true, error: null };
        rerender();

        expect(result.current.phase).toBe('error');
        expect(result.current.isPending).toBe(false);
        expect(describeBattleStage('expired')).toBe('This battle expired before it could start.');
    });

    it('treats the wait for the committed drand round as awaiting-vrf', () => {
        // The backend-mode analogue of the old VRF wait, so the existing UI copy
        // ("Awaiting randomness…") stays accurate.
        backendBattle.current = { data: { state: 'committed' }, isSettled: false, error: null };
        const { result } = renderHook(() => useBattlePets());
        expect(result.current.isAwaitingVrf).toBe(true);
    });

    it('reports error when the submission itself failed', () => {
        submitState.error = new Error('daily-cap-reached');
        const { result } = renderHook(() => useBattlePets());
        expect(result.current.phase).toBe('error');
        expect(result.current.error?.message).toBe('daily-cap-reached');
    });
});

describe('the verified result', () => {
    it('produces no outcome until every check passes', () => {
        // The whole point: an unverified receipt animates nothing.
        backendBattle.current = settledWith('signed');
        verified.current = { data: { verified: false, receipt: receipt(), outcome: null, checks: [] }, error: null };

        const { result } = renderHook(() => useBattlePets());

        expect(result.current.result).toBeNull();
        expect(result.current.liveReplay).toBeNull();
    });

    it('maps a verified receipt onto the result the UI renders', () => {
        backendBattle.current = settledWith('signed');
        verified.current = {
            data: { verified: true, receipt: receipt(true), outcome: { log: [] }, checks: [] },
            error: null,
        };

        const { result } = renderHook(() => useBattlePets());

        expect(result.current.result).toEqual({
            requestId: 0n,
            winnerId: 1n,
            loserId: 2n,
            vrfSeed: 5n,
            firstWins: true,
            rounds: 7,
            winnerHpRemaining: 42,
            xpWin: 100,
            xpLoss: 25,
        });
    });

    it('swaps winner and loser when the defender won', () => {
        backendBattle.current = settledWith('signed');
        verified.current = {
            data: { verified: true, receipt: receipt(false), outcome: { log: [] }, checks: [] },
            error: null,
        };

        const { result } = renderHook(() => useBattlePets());

        expect(result.current.result).toMatchObject({ firstWins: false, winnerId: 2n, loserId: 1n, xpWin: 100 });
    });

    it('animates the verified replay, which is the same computation as the result', () => {
        backendBattle.current = settledWith('signed');
        const outcome = { log: [{ round: 1 }] };
        verified.current = { data: { verified: true, receipt: receipt(), outcome, checks: [] }, error: null };

        const { result } = renderHook(() => useBattlePets());

        expect(result.current.liveReplay).toBe(outcome);
        expect(result.current.phase).toBe('resolved');
    });

    it('fires onSuccess once when the verified result lands', async () => {
        const onSuccess = vi.fn();
        backendBattle.current = settledWith('signed');
        verified.current = {
            data: { verified: true, receipt: receipt(), outcome: { log: [] }, checks: [] },
            error: null,
        };

        const { result, rerender } = renderHook(() => useBattlePets({ onSuccess }));
        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });
        rerender();
        rerender();

        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ firstWins: true }));
    });

    it('fires onSuccess after the render that produced the result, so the caller can read what it rendered beside it', async () => {
        // The battle panel keeps the replay it rendered in a ref, assigned after this hook
        // returns, and compares it with the result for the mismatch check. Fired during this
        // hook's render, onSuccess always saw the previous render's replay: null.
        const seen: unknown[] = [];
        const replayRef: { current: unknown } = { current: null };
        const { result, rerender } = renderHook(() => {
            const battle = useBattlePets({ onSuccess: () => seen.push(replayRef.current) });
            replayRef.current = battle.liveReplay;
            return battle;
        });
        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });

        const outcome = { log: [{ round: 1 }] };
        backendBattle.current = settledWith('signed');
        verified.current = { data: { verified: true, receipt: receipt(), outcome, checks: [] }, error: null };
        rerender();

        expect(seen).toEqual([outcome]);
    });

    it('fails the battle, naming the check, when the receipt does not verify', () => {
        // Not thrown by the query, since a failed check is an answer. Left out of `error`, the
        // overlay sat on "Receipt signed. Checking it…" for good with Start Battle disabled.
        backendBattle.current = settledWith('signed');
        const checks = [
            { check: 'operator-signature', ok: true },
            { check: 'combat-replay', ok: false, detail: 'rounds differ' },
        ];
        verified.current = { data: { verified: false, receipt: receipt(), outcome: null, checks }, error: null };

        const { result, rerender } = renderHook(() => useBattlePets());

        expect(result.current.phase).toBe('error');
        expect(result.current.isPending).toBe(false);
        expect(result.current.error?.message).toMatch(/combat replay check/);
        // Shown as written rather than rewritten into a generic failure by the chain adapter.
        expect((result.current.error as { isBattleRejection?: boolean }).isBattleRejection).toBe(true);
        // One identity for one answer, so effects keyed on the error do not re-run every render.
        const first = result.current.error;
        rerender();
        expect(result.current.error).toBe(first);
    });

    it('exposes the individual checks, so a UI can show why a result is trusted', () => {
        backendBattle.current = settledWith('signed');
        const checks = [{ check: 'beacon-signature', ok: true }];
        verified.current = { data: { verified: true, receipt: receipt(), outcome: { log: [] }, checks }, error: null };

        const { result } = renderHook(() => useBattlePets());

        expect(result.current.checks).toBe(checks);
    });
});

describe('reset', () => {
    it('clears the battle so a new one can start', async () => {
        const { result } = renderHook(() => useBattlePets());
        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });
        expect(result.current.hash).toBe('btl_0001');

        act(() => result.current.reset());

        expect(result.current.hash).toBeUndefined();
        expect(result.current.phase).toBe('idle');
    });

    it('clearErrors is the same reset', () => {
        const { result } = renderHook(() => useBattlePets());
        expect(result.current.clearErrors).toBe(result.current.reset);
    });

    it('clears the last refusal too, so the next attempt does not open showing it', () => {
        submitState.error = new Error('daily-cap-reached');
        const { result, rerender } = renderHook(() => useBattlePets());
        expect(result.current.error?.message).toBe('daily-cap-reached');

        act(() => result.current.clearErrors());
        rerender();

        expect(clearError).toHaveBeenCalled();
        expect(result.current.error).toBeNull();
        expect(result.current.phase).toBe('idle');
    });
});

describe('a failed read of the battle state', () => {
    it('is a reconnect to report, not a failed battle, while there is a battle to follow', async () => {
        // The poll keeps going and its next answer clears this. As an error it closed the
        // overlay mid-fight and re-enabled Start Battle, then the next poll carried on.
        const { result, rerender } = renderHook(() => useBattlePets());
        await act(async () => {
            await result.current.mutate({ petId1: '1', petId2: '2' });
        });
        backendBattle.current = { data: { state: 'committed' }, isSettled: false, error: new Error('Network Error') };
        rerender();

        expect(result.current.error).toBeNull();
        expect(result.current.reconnecting).toBe(true);
        expect(result.current.phase).toBe('awaiting-vrf');
        expect(result.current.isPending).toBe(true);

        backendBattle.current = { data: { state: 'computed' }, isSettled: false, error: null };
        rerender();
        expect(result.current.reconnecting).toBe(false);
    });
});
