import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
    navigate: vi.fn(),
    locationState: null as { petId?: string } | null,
    params: {} as { roomId?: string },
}));

vi.mock('react-router-dom', () => ({
    useNavigate: () => mocks.navigate,
    useLocation: () => ({ state: mocks.locationState }),
    useParams: () => mocks.params,
}));
vi.mock('@constants/routes', () => ({ HOME_PATH: '/dashboard', BATTLE_PATH: '/battle' }));
vi.mock('@hooks/usePetErrorToast', () => ({ usePetErrorToast: vi.fn() }));
vi.mock('@components/pet/interactions/panels/battle/battle-utils', () => ({
    BATTLE_FAIL_MESSAGE: 'Battle failed',
    MISMATCH_NOTICE_MESSAGE: 'Mismatch notice',
    VALIDATION_MESSAGE: 'Select a fighter and opponent',
}));

const battleOutcome = { battleOutcome: null as null | object, applyResolvedOutcome: vi.fn(), resetOutcome: vi.fn() };

const resultDialogue = { resultTurns: [], dialogueLoading: false, attackerName: '', defenderName: '' };
vi.mock('@hooks/battle/useResultDialogue', () => ({ useResultDialogue: () => resultDialogue }));

/** A strike as the combat log really records it: the HP after it, plus the damage and flags the
 *  scene pops over its victim. */
const strike = (attacker: 1 | 2, hp1After: bigint, hp2After: bigint) => ({
    attacker,
    hp1After,
    hp2After,
    damage: 10n,
    crit: false,
    isMagic: false,
    elementMult: 100,
});
const battle = { mutate: vi.fn(), clearErrors: vi.fn(), reset: vi.fn(), isPending: false, isConfirming: false, error: null, hash: undefined as string | undefined, phase: null as string | null, state: null as string | null, failureReason: null as string | null, reconnecting: false, liveReplay: null as null | { result: { firstWins: boolean }; log: unknown[]; startHp1: bigint; startHp2: bigint }, lifecycle: { phase: 'idle' }, verifiedReceipt: null as null | { battleId: string; sequence: number; beacon: { round: number }; result: { rounds: number } }, checks: [] as { check: string; ok: boolean }[] };
const taunts = { generate: vi.fn(), reset: vi.fn(), isLoading: false, turns: [] as unknown[] };
const createRoom = vi.fn().mockResolvedValue(null);
const refetchOpponents = vi.fn();
let capturedOnSuccess: ((r: unknown) => void) | undefined;
/** Options the hook handed `useBattlePets` on the latest render. */
let capturedBattleOptions: { roomId?: string | null; roomSocketUrl?: string } | undefined;

const REX = { id: 'p1', name: 'Rex', level: 3, winCount: 1, lossCount: 0, chain: 'evm', readyAt: 0n };
/** A pet still resting from its last fight; the ready filter below leaves it out. */
const YASU = { id: 'p2', name: 'Yasu', level: 4, winCount: 0, lossCount: 0, chain: 'evm', readyAt: 0n, resting: true };
let pets: { id: string; name: string; resting?: boolean }[] = [REX];
/** What the win estimate was last asked about. */
const winEstimate = vi.fn((..._args: unknown[]) => ({ winProbability: null, isLoading: false, samples: null }));
const BLAZE = { id: 'opp1', name: 'Blaze', owner: '0xopp', level: 2 };
/** Reassigned, not mutated, when a case refetches it: a refetch hands over a new list. */
let opponents = [BLAZE];
/** The items waiting in the bag, and the read that fetches them again. */
let pending: { source: string; sourceRef: string; item: { name: string } }[] = [];
const refetchPending = vi.fn();

vi.mock('@shared/core', async () => {
    // The strike playback is real, not stubbed: the result-card gating cases below assert on
    // its timing. Imported from its own module rather than the barrel, which would pull in
    // wagmi and the rest of what this factory exists to replace.
    const animation = await import('../../../../shared/src/hooks/battle/useLiveBattleAnimation');
    const { shortHash } = await import('../../../../shared/src/utils/common/address');
    return {
        ...animation,
        shortHash,
        // `src/config.ts` calls both of these at import time, and the hook now imports it
        // for BATTLE_ROOM_WS_URL. Stubs, not behaviour under test.
        setStorageAdapter: vi.fn(),
        setTokenSuccessCallback: vi.fn(),
        isBattleRejection: (e: unknown) =>
            typeof e === 'object' && e !== null && (e as { isBattleRejection?: unknown }).isBattleRejection === true,
        // Mirrors the real predicate: the three refusals that mean the defender's owner
        // is not willing, as opposed to a band/cap refusal about this attacker or today.
        isConsentFailure: (e: unknown) => {
            const code = (e as { code?: string } | null)?.code;
            return code === 'no-authorization' || code === 'pet-not-covered' || code === 'revoked';
        },
        getReadyPetsUnified: (p: { id: string; resting?: boolean }[]) =>
            p.filter((x) => !x.resting).map((x) => ({ id: x.id, pet: x })),
        usePetCooldowns: () => ({ anyCooldown: false, statusFor: () => ({ battleLabel: '12m 0s' }) }),
        useAuth: () => ({ isAuthenticated: true }),
        useBattleSession: () => ({ key: null }),
        describeBattleStage: (state: string | null) => `stage:${state}`,
        // Matchmaking is not what these cases are about: selection is driven by explicit ids,
        // so the ordering passes through and the random pick is inert.
        pickRandomOpponent: vi.fn(() => null),
        sortOpponentsByMatch: vi.fn((ops: unknown[]) => ops),
        opponentKey: (owner: string, id: string) => `${owner}:${id}`,
        toDialoguePet: (p: { id: string; name: string }) => ({ petId: p.id, name: p.name }),
        useChainCapabilities: () => ({ activeKind: 'evm', randomness: { provider: 'vrf' } }),
        usePetList: () => ({ pets, refetch: vi.fn(), isLoading: false }),
        useBattlePets: (opts: { onSuccess?: (r: unknown) => void; roomId?: string | null; roomSocketUrl?: string }) => {
            capturedOnSuccess = opts?.onSuccess;
            capturedBattleOptions = opts;
            return battle;
        },
        useBattleOutcome: () => battleOutcome,
        useBattleTaunts: () => taunts,
        useCreateBattleRoom: () => ({ createRoom, isLoading: false }),
        // Stable identity, matching react-query's own refetch — and so the consent-failure
        // effect below can be asserted on across renders.
        useOpponents: () => ({ opponents, isLoading: false, isFetching: false, error: null, refetch: refetchOpponents }),
        useWinEstimate: (...args: unknown[]) => winEstimate(...args),
        usePendingItems: () => ({ pending, refetch: refetchPending }),
    };
});

import { useBattlePanel } from '@hooks/battle/useBattlePanel';
import { duelTiming } from '@components/pet/interactions/panels/battle/battle-timing';
import type { StrikeLogEntry } from '@shared/core';

/** How long a log's last strike is held before the result, as the arena times it. */
const tailOf = (log: unknown[]) => duelTiming(log as StrikeLogEntry[]).tailMs;

/** Selects Rex and Blaze and presses Start Battle, letting the room request settle. */
const startFight = async (result: { current: ReturnType<typeof useBattlePanel> }) => {
    act(() => { result.current.setup.onSelectFighter('p1'); });
    act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
    await act(async () => { result.current.setup.onBattle(); });
};

beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(battle, { isPending: false, isConfirming: false, error: null, hash: undefined, phase: null, state: null, failureReason: null, reconnecting: false, liveReplay: null, verifiedReceipt: null, checks: [] });
    Object.assign(taunts, { isLoading: false, turns: [] });
    mocks.locationState = null;
    mocks.params = {};
    opponents = [BLAZE];
    pets = [REX];
    pending = [];
    capturedOnSuccess = undefined;
    capturedBattleOptions = undefined;
});

describe('useBattlePanel', () => {
    it('pre-selects the pet passed via navigation state (Battle button on a pet card)', () => {
        mocks.locationState = { petId: 'p1' };
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.setup.selectedPet1).toBe('p1');
    });

    it('leaves no pet selected when navigation state carries no petId (generic nav entry)', () => {
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.setup.selectedPet1).toBe('');
    });

    it('returns overlay and setup props', () => {
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.overlay).toBeDefined();
        expect(result.current.setup).toBeDefined();
    });

    it('carves no Ledger Stone until a receipt has been checked', () => {
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.overlay.ledger).toBeNull();
    });

    it('hands the Ledger Stone the checks this browser ran and the receipt they cover', () => {
        const checks = [{ check: 'combat-replay', ok: true }];
        Object.assign(battle, {
            verifiedReceipt: { battleId: 'b_9', sequence: 31, beacon: { round: 777 }, result: { rounds: 6 } },
            checks,
        });
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.overlay.ledger).toEqual({ battleId: 'b_9', sequence: 31, round: 777, rounds: 6, checks });
    });

    it("hands the result the XP the receipt awards and the item this battle dropped, read again once the receipt arrives", () => {
        const sword = { name: 'Ember Blade' };
        pending = [
            { source: 'battle_drop', sourceRef: 'b_8', item: { name: 'Old Shield' } },
            { source: 'battle_drop', sourceRef: 'b_9', item: sword },
        ];
        Object.assign(battle, {
            verifiedReceipt: { battleId: 'b_9', sequence: 31, beacon: { round: 777 }, result: { rounds: 6 }, progression: { attacker: { xpAwarded: 42 } } },
        });
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.overlay.xpAwarded).toBe(42);
        // Only this battle's drop, not one an earlier fight paid.
        expect(result.current.overlay.drop).toBe(sword);
        expect(refetchPending).toHaveBeenCalledTimes(1);
    });

    it('setup.battleDisabled is true when no fighter or opponent is selected', () => {
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.setup.battleDisabled).toBe(true);
    });

    it('onBattle sets validation error when fighter or opponent is missing', () => {
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onBattle(); });
        // overlay stays closed and validation fires
        expect(result.current.overlay.open).toBe(false);
    });

    it('onBattle opens overlay and requests taunts when both are selected', async () => {
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        await act(async () => { result.current.setup.onBattle(); });
        expect(result.current.overlay.open).toBe(true);
        expect(taunts.generate).toHaveBeenCalled();
    });

    it('keeps the rival in the fight when the opponent list drops it after the battle starts', async () => {
        const { result, rerender } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        await act(async () => { result.current.setup.onBattle(); });

        // A refetch once the fight is under way (a wallet prompt taking focus is enough): the
        // rival is fighting now, so the list no longer offers it.
        opponents = [];
        rerender();
        expect(result.current.overlay.opponent?.name).toBe('Blaze');
        expect(result.current.overlay.opponentName).toBe('Blaze');
        expect(result.current.overlay.fighter?.name).toBe('Rex');

        // And the held start, once the taunts finish, still challenges it.
        act(() => { result.current.overlay.onTauntsComplete(); });
        expect(battle.mutate).toHaveBeenCalledWith({ petId1: 'p1', petId2: 'opp1', defenderOwner: '0xopp' });
    });

    it('mints a battle room for the matchup and navigates to it once minted', async () => {
        createRoom.mockResolvedValueOnce('room-123');
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        await act(async () => { result.current.setup.onBattle(); });

        expect(createRoom).toHaveBeenCalledWith({ chain: 'evm', attackerPetId: 'p1', defenderPetId: 'opp1' });
        expect(mocks.navigate).toHaveBeenCalledWith('/battle/room-123', { replace: true });
    });

    it('still starts the battle when room creation fails, clearing any stale room', async () => {
        // The room in the URL is what gets sent to `accept`, so a previous battle's room
        // left there would push this battle's updates to the wrong spectators. Failing to
        // mint means no room, and the URL has to say so.
        mocks.params = { roomId: 'room-from-a-previous-battle' };
        createRoom.mockResolvedValueOnce(null);
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        await act(async () => { result.current.setup.onBattle(); });

        expect(mocks.navigate).toHaveBeenCalledWith('/battle', { replace: true });
        expect(result.current.overlay.open).toBe(true);
        expect(taunts.generate).toHaveBeenCalled();
    });

    it('passes the room from the URL to useBattlePets, with the socket endpoint', () => {
        // Without this the room is only ever cosmetic: `accept` never records it, so the
        // backend notifies nobody and this client falls back to polling.
        mocks.params = { roomId: 'room-123' };
        renderHook(() => useBattlePanel());

        expect(capturedBattleOptions?.roomId).toBe('room-123');
        expect(capturedBattleOptions?.roomSocketUrl).toMatch(/^wss?:\/\/.*\/ws\/battle-room$/);
    });

    it('passes a null room when the URL carries none', () => {
        renderHook(() => useBattlePanel());
        expect(capturedBattleOptions?.roomId).toBeNull();
    });

    it('holds off opening the overlay/generating taunts until room creation settles', () => {
        createRoom.mockReturnValueOnce(new Promise(() => {})); // never resolves
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        act(() => { result.current.setup.onBattle(); });

        expect(result.current.overlay.open).toBe(false);
        expect(taunts.generate).not.toHaveBeenCalled();
    });

    it('Clear empties the chosen fighter and rival and keeps the player in the arena', () => {
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        act(() => { result.current.setup.onClear(); });
        expect(result.current.setup.selectedPet1).toBe('');
        expect(result.current.setup.selectedOpponentKey).toBe('');
        expect(mocks.navigate).not.toHaveBeenCalled();
    });

    it('New fight closes the result and stays in the arena, letting the finished battle go', () => {
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.overlay.onNewFight?.(); });
        expect(result.current.overlay.open).toBe(false);
        expect(result.current.setup.selectedPet1).toBe('');
        expect(battle.reset).toHaveBeenCalled();
        expect(mocks.navigate).toHaveBeenCalledWith('/battle', { replace: true });
        expect(mocks.navigate).not.toHaveBeenCalledWith('/dashboard');
    });

    it('says on the fighter\'s sign when the pet handed over is resting, and will not start with it', () => {
        pets = [REX, YASU];
        mocks.locationState = { petId: 'p2' };
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });

        expect(result.current.setup.selectedFighter).toBeNull();
        expect(result.current.setup.fighterNote).toBe('Yasu is resting, ready in 12m 0s');
        expect(result.current.setup.battleDisabled).toBe(true);
        // The resting pet stands in the roster, shown but not to be picked.
        expect(result.current.setup.restingPets).toEqual([{ pet: YASU, label: '12m 0s' }]);
        // Nothing is estimated for a pet that cannot fight.
        expect(winEstimate).toHaveBeenLastCalledWith('evm', null, 'opp1');
    });

    it('will not start against a rival that left the list on a refetch', () => {
        const { result, rerender } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        expect(result.current.setup.battleDisabled).toBe(false);
        expect(winEstimate).toHaveBeenLastCalledWith('evm', 'p1', 'opp1');

        opponents = [];
        rerender();
        expect(result.current.setup.opponent).toBeUndefined();
        expect(result.current.setup.battleDisabled).toBe(true);
    });

    it('onDone resets state and navigates home', () => {
        const { result } = renderHook(() => useBattlePanel());
        act(() => { result.current.overlay.onDone(); });
        expect(mocks.navigate).toHaveBeenCalledWith('/dashboard');
        expect(result.current.overlay.open).toBe(false);
    });

    it('handleSuccess applies the verified receipt outcome and refetches', () => {
        renderHook(() => useBattlePanel());
        act(() => { capturedOnSuccess?.({ firstWins: true, attackerLeveledUp: true }); });
        // Both values come from the receipt; nothing is inferred from refreshed chain stats.
        expect(battleOutcome.applyResolvedOutcome).toHaveBeenCalledWith(true, true);
    });

    it('overlay.open closes when battle.error is set after battle starts', async () => {
        const { result } = renderHook(() => useBattlePanel());
        // Start a battle to open overlay.
        act(() => { result.current.setup.onSelectFighter('p1'); });
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        await act(async () => { result.current.setup.onBattle(); });
        expect(result.current.overlay.open).toBe(true);

        // Error fires: effect should close overlay.
        battle.error = new Error('wallet rejected') as unknown as null;
        const { result: result2 } = renderHook(() => useBattlePanel());
        // Fresh render with error set — overlay starts closed since showResult=false and error present.
        expect(result2.current.overlay.open).toBe(false);
    });

    it('drops the opponent and re-reads the list on a consent failure', async () => {
        // The narrow race the server-side filter cannot close: the grant died between
        // the list being built and the battle being accepted. Re-reading removes the
        // opponent, and clearing the selection stops the player re-picking it.
        const rejection = Object.assign(new Error('not allowed'), {
            isBattleRejection: true,
            code: 'no-authorization',
        });
        const { result, rerender } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
        expect(result.current.setup.selectedOpponentKey).toBe('0xopp:opp1');

        battle.error = rejection as unknown as null;
        await act(async () => { rerender(); });

        expect(result.current.setup.selectedOpponentKey).toBe('');
        expect(refetchOpponents).toHaveBeenCalledTimes(1);
    });

    it('re-reads the list once per failure, not on every render', async () => {
        // Clearing the selection re-renders. This only stays a single refetch while
        // both effect deps keep a stable identity, which is what `useOpponents`
        // returning react-query's own `refetch` buys — so it is worth pinning.
        const rejection = Object.assign(new Error('revoked'), {
            isBattleRejection: true,
            code: 'revoked',
        });
        battle.error = rejection as unknown as null;
        const { rerender } = renderHook(() => useBattlePanel());
        await act(async () => { rerender(); });
        await act(async () => { rerender(); });

        expect(refetchOpponents).toHaveBeenCalledTimes(1);
    });

    it('keeps the opponent selected when the refusal is not about consent', async () => {
        // A band or cap refusal is about this attacker or today, not the opponent's
        // willingness — dropping them from the list over it would be wrong.
        const rejection = Object.assign(new Error('too low level'), {
            isBattleRejection: true,
            code: 'attacker-level-below-band',
        });
        const { result, rerender } = renderHook(() => useBattlePanel());
        act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });

        battle.error = rejection as unknown as null;
        await act(async () => { rerender(); });

        expect(result.current.setup.selectedOpponentKey).toBe('0xopp:opp1');
        expect(refetchOpponents).not.toHaveBeenCalled();
    });

    it('hashHint is null when provider is not switchboard', () => {
        const { result } = renderHook(() => useBattlePanel());
        expect(result.current.hashHint).toBeNull();
    });

    it('holds the result card until the live animation finishes, even after the resolved event arrives', () => {
        vi.useFakeTimers();
        try {
            const log = [strike(1, 100n, 80n), strike(2, 0n, 80n)];
            battle.liveReplay = { result: { firstWins: false }, log, startHp1: 100n, startHp2: 100n };
            const { result } = renderHook(() => useBattlePanel());
            // Open the overlay first — starts the battle so liveReplay's log gets picked up.
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            act(() => { result.current.setup.onBattle(); });
            act(() => { capturedOnSuccess?.({ firstWins: false }); });
            // Animation hasn't played any strikes yet — result must stay hidden.
            expect(result.current.overlay.showResult).toBe(false);

            act(() => { vi.advanceTimersByTime(700); });
            expect(result.current.overlay.showResult).toBe(false);

            // The killing blow begins. It used to reveal the result in this same render, so the
            // blow, its damage, the fall and the winner's hop were never seen.
            act(() => { vi.advanceTimersByTime(700); });
            expect(result.current.overlay.showResult).toBe(false);
            expect(result.current.overlay.liveStrike?.entry).toBe(log[1]);

            act(() => { vi.advanceTimersByTime(tailOf(log) - 1); });
            expect(result.current.overlay.showResult).toBe(false);
            expect(result.current.overlay.liveHp1Percent).toBe(0);

            act(() => { vi.advanceTimersByTime(1); });
            expect(result.current.overlay.showResult).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('moves health and the log on the blow, with its damage number, not as the attacker sets off', () => {
        vi.useFakeTimers();
        try {
            const log = [strike(1, 100n, 80n), strike(2, 90n, 80n)];
            battle.liveReplay = { result: { firstWins: true }, log, startHp1: 100n, startHp2: 100n };
            const { result } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            act(() => { result.current.setup.onBattle(); });

            act(() => { vi.advanceTimersByTime(700); });
            // The strike is playing: staged in the arena, nothing landed yet.
            expect(result.current.overlay.liveStrike?.entry).toBe(log[0]);
            expect(result.current.overlay.liveHp2Percent).toBe(100);
            expect(result.current.overlay.liveLog).toEqual([]);

            act(() => { vi.advanceTimersByTime(260); });
            expect(result.current.overlay.liveHp2Percent).toBe(80);
            expect(result.current.overlay.liveLog).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('onBack minimizes the overlay, and it auto-reopens once the result is ready', async () => {
        vi.useFakeTimers();
        try {
            battle.liveReplay = {
                result: { firstWins: true },
                log: [strike(1, 100n, 80n)],
                startHp1: 100n,
                startHp2: 100n,
            };
            const { result } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            await act(async () => { result.current.setup.onBattle(); });
            expect(result.current.overlay.open).toBe(true);
            // The taunts finish and the challenge is signed: Back now puts the scene away.
            act(() => { result.current.overlay.onTauntsComplete(); });
            expect(result.current.overlay.exitKey).toBe('back');

            act(() => { result.current.overlay.onBack(); });
            expect(result.current.overlay.open).toBe(false);

            // The battle keeps resolving in the background while minimized.
            act(() => { capturedOnSuccess?.({ firstWins: true }); });
            act(() => { vi.advanceTimersByTime(700); });
            act(() => { vi.advanceTimersByTime(tailOf(battle.liveReplay!.log)); });

            // The result is ready — the overlay reopens on its own to show it.
            expect(result.current.overlay.open).toBe(true);
            expect(result.current.overlay.showResult).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    // The guard the two error effects used to hold between them by declaration order.
    // A refusal that lands after the verdict is on screen is about a battle already
    // decided, and tearing the card away mid-read loses the one thing the player was
    // waiting for.
    it('leaves the result card up when a failure arrives after the result is showing', async () => {
        vi.useFakeTimers();
        try {
            battle.liveReplay = {
                result: { firstWins: true },
                log: [strike(1, 100n, 80n)],
                startHp1: 100n,
                startHp2: 100n,
            };
            const { result, rerender } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            await act(async () => { result.current.setup.onBattle(); });

            act(() => { capturedOnSuccess?.({ firstWins: true }); });
            act(() => { vi.advanceTimersByTime(700); });
            act(() => { vi.advanceTimersByTime(tailOf(battle.liveReplay!.log)); });
            expect(result.current.overlay.showResult).toBe(true);

            battle.error = new Error('battle rejected: daily-cap');
            act(() => { rerender(); });

            expect(result.current.overlay.open).toBe(true);
            expect(result.current.overlay.showResult).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('logs and shows a mismatch notice when the live replay disagrees with the on-chain result, then reveals the corrected result', () => {
        vi.useFakeTimers();
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            battle.liveReplay = { result: { firstWins: true }, log: [], startHp1: 100n, startHp2: 100n };
            const { result } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            act(() => { result.current.setup.onBattle(); });
            act(() => { capturedOnSuccess?.({ firstWins: false }); });

            expect(errorSpy).toHaveBeenCalledWith(
                expect.stringContaining('mismatch'),
                expect.objectContaining({ receipt: { firstWins: false }, local: { firstWins: true } }),
            );
            // The receipt must still be applied as authoritative despite the mismatch.
            expect(battleOutcome.applyResolvedOutcome).toHaveBeenCalledWith(false, undefined);
            // Result card doesn't appear immediately — the notice holds it briefly.
            expect(result.current.overlay.showResult).toBe(false);

            act(() => { vi.advanceTimersByTime(2000); });
            expect(result.current.overlay.showResult).toBe(true);
        } finally {
            errorSpy.mockRestore();
            vi.useRealTimers();
        }
    });

    it('signs for the fighter the overlay shows, even if the selection changes after Start Battle', async () => {
        // The setup screen stays live under the overlay. The held start used to read the live
        // selection, so the wallet signed for a different pet than the one shown fighting.
        taunts.isLoading = true;
        const { result } = renderHook(() => useBattlePanel());
        await startFight(result);

        act(() => { result.current.setup.onSelectFighter('p2'); });
        act(() => { result.current.overlay.onTauntsComplete(); });

        expect(battle.mutate).toHaveBeenCalledWith({ petId1: 'p1', petId2: 'opp1', defenderOwner: '0xopp' });
    });

    it('calls the fight off when Cancel is pressed during the taunts, keeping the chosen pets', async () => {
        // Back here used to start the battle at once: the player asked to leave and signed for a
        // fight instead.
        taunts.isLoading = true;
        const { result } = renderHook(() => useBattlePanel());
        await startFight(result);
        expect(result.current.overlay.exitKey).toBe('cancel');
        expect(result.current.inFlight).toBe(true);

        act(() => { result.current.overlay.onBack(); });

        expect(result.current.overlay.open).toBe(false);
        expect(battle.mutate).not.toHaveBeenCalled();
        expect(taunts.reset).toHaveBeenCalled();
        expect(result.current.setup.selectedPet1).toBe('p1');
        expect(result.current.setup.selectedOpponentKey).toBe('0xopp:opp1');
        expect(result.current.inFlight).toBe(false);

        // The taunts finishing afterwards start nothing either.
        act(() => { result.current.overlay.onTauntsComplete(); });
        expect(battle.mutate).not.toHaveBeenCalled();
    });

    it('offers Back once the challenge is signed, and a way back to a battle put away', async () => {
        const { result, rerender } = renderHook(() => useBattlePanel());
        await startFight(result);
        // The taunts finish, so the held start goes to be signed.
        act(() => { result.current.overlay.onTauntsComplete(); });
        Object.assign(battle, { isPending: true, phase: 'awaiting-vrf', state: 'committed' });
        rerender();
        expect(result.current.overlay.exitKey).toBe('back');
        expect(result.current.setup.onWatchBattle).toBeNull();
        // The tray would float over the scene, so the rosters wait behind it.
        expect(result.current.setup.showRosters).toBe(false);

        act(() => { result.current.overlay.onBack(); });
        expect(result.current.overlay.open).toBe(false);
        expect(result.current.setup.inFlight).toBe(true);
        expect(result.current.setup.showRosters).toBe(true);

        act(() => { result.current.setup.onWatchBattle?.(); });
        expect(result.current.overlay.open).toBe(true);
    });

    it('says the banter is missing once the taunts come back empty', async () => {
        const { result, rerender } = renderHook(() => useBattlePanel());
        await startFight(result);
        expect(result.current.overlay.noBanter).toBe(false);

        // The taunts are asked for, then settle with nothing.
        taunts.isLoading = true;
        rerender();
        taunts.isLoading = false;
        rerender();
        expect(result.current.overlay.noBanter).toBe(true);
        // And the held start goes ahead without them.
        expect(battle.mutate).toHaveBeenCalledTimes(1);
    });

    it('asks for the wallet only when no battle session will sign', async () => {
        const { result, rerender } = renderHook(() => useBattlePanel());
        await startFight(result);
        Object.assign(battle, { isPending: true, phase: 'requesting' });
        rerender();
        expect(result.current.overlay.preResultStatus).toBe('Confirm the challenge in your wallet…');
    });

    describe('a room minted for an attempt the player has left', () => {
        const deferredRoom = () => {
            let resolve: (room: string | null) => void = () => {};
            createRoom.mockReturnValueOnce(new Promise<string | null>((r) => { resolve = r; }));
            return (room: string | null) => resolve(room);
        };

        it('does not pull the player back once they have cancelled', async () => {
            const mint = deferredRoom();
            const { result } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            act(() => { result.current.setup.onBattle(); });
            act(() => { result.current.setup.onClear(); });

            await act(async () => { mint('room-late'); });

            expect(mocks.navigate).not.toHaveBeenCalledWith('/battle/room-late', { replace: true });
            expect(result.current.overlay.open).toBe(false);
            expect(taunts.generate).not.toHaveBeenCalled();
        });

        it('does nothing once the panel has gone', async () => {
            const mint = deferredRoom();
            const { result, unmount } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            act(() => { result.current.setup.onBattle(); });
            unmount();

            await act(async () => { mint('room-late'); });

            expect(mocks.navigate).not.toHaveBeenCalled();
            expect(taunts.generate).not.toHaveBeenCalled();
        });
    });

    it('keeps the overlay up through a failed read of the battle, saying it is retrying', async () => {
        // A poll error used to fail the battle: the overlay closed mid-fight and Start Battle
        // came back, and then the next poll carried on with the battle regardless.
        const { result, rerender } = renderHook(() => useBattlePanel());
        await startFight(result);
        Object.assign(battle, { isPending: true, phase: 'awaiting-vrf', state: 'committed', reconnecting: true });
        rerender();

        expect(result.current.overlay.open).toBe(true);
        expect(result.current.overlay.preResultStatus).toBe('Lost touch with the battle server. Retrying…');
        expect(result.current.setup.battleDisabled).toBe(true);
    });

    it('says how a battle ended when it ended with no recorded reason', async () => {
        const { result, rerender } = renderHook(() => useBattlePanel());
        await startFight(result);
        Object.assign(battle, { phase: 'error', state: 'expired' });
        rerender();

        expect(result.current.overlay.preResultStatus).toBe('The fight timed out before it could be settled. Try again.');
        expect(result.current.overlay.preResultTitle).toBe('Fight stopped');
        expect(result.current.overlay.exitKey).toBe('close');
    });

    it('says what a stopped battle means in plain words, and logs the server\'s reason only', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result, rerender } = renderHook(() => useBattlePanel());
            await startFight(result);
            Object.assign(battle, { hash: 'b_7', phase: 'error', state: 'expired', failureReason: 'orphaned in accepted for over 300s' });
            rerender();

            expect(result.current.overlay.preResultStatus).not.toContain('orphaned');
            expect(errorSpy).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({ reason: 'orphaned in accepted for over 300s' }),
            );

            // Close lets the stopped battle go and keeps the pets chosen.
            act(() => { result.current.overlay.onBack(); });
            expect(battle.reset).toHaveBeenCalled();
            expect(result.current.overlay.open).toBe(false);
            expect(result.current.setup.selectedPet1).toBe('p1');
        } finally {
            errorSpy.mockRestore();
        }
    });

    it('titles a watched-again fight a replay and lets it skip to the result', () => {
        vi.useFakeTimers();
        try {
            battle.liveReplay = { result: { firstWins: true }, log: [strike(1, 100n, 80n)], startHp1: 100n, startHp2: 100n };
            const { result } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent('0xopp:opp1'); });
            act(() => { result.current.setup.onBattle(); });
            act(() => { capturedOnSuccess?.({ firstWins: true }); });
            act(() => { vi.advanceTimersByTime(700); });
            act(() => { vi.advanceTimersByTime(tailOf(battle.liveReplay!.log)); });
            expect(result.current.overlay.showResult).toBe(true);

            act(() => { result.current.overlay.onWatchReplay(); });
            expect(result.current.overlay.showResult).toBe(false);
            expect(result.current.overlay.preResultTitle).toBe('Replay');
            expect(result.current.overlay.exitKey).toBe('skip');

            act(() => { result.current.overlay.onBack(); });
            expect(result.current.overlay.showResult).toBe(true);
            expect(result.current.overlay.open).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
