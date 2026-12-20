import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The panel over the real `useBattlePets`, so the order the two run in is the real one: the
 * battle hook reports a verified result, and the panel compares it with the replay it rendered
 * beside it. Only what lies under `useBattlePets` (the signature, the battle's state and the
 * receipt) is stood in for.
 */

const mocks = vi.hoisted(() => ({
    navigate: vi.fn(),
    submit: vi.fn(),
    backend: { current: { data: undefined as unknown, isSettled: false, error: null as Error | null } },
    verified: { current: { data: undefined as unknown, error: null as Error | null } },
}));

vi.mock('react-router-dom', () => ({
    useNavigate: () => mocks.navigate,
    useLocation: () => ({ state: null }),
    useParams: () => ({}),
}));
vi.mock('@hooks/usePetErrorToast', () => ({ usePetErrorToast: vi.fn() }));
vi.mock('@hooks/battle/useResultDialogue', () => ({
    useResultDialogue: () => ({
        resultTurns: [],
        dialogueLoading: false,
        attackerName: '',
        defenderName: '',
    }),
}));

vi.mock('../../../../shared/src/hooks/battle/useSubmitBattleIntent', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useSubmitBattleIntent: () => ({ submit: mocks.submit, isPending: false, error: null, clearError: vi.fn() }),
}));
vi.mock('../../../../shared/src/hooks/battle/useBackendBattle', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useBackendBattle: () => mocks.backend.current,
}));
vi.mock('../../../../shared/src/hooks/battle/useVerifiedBattleReceipt', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useVerifiedBattleReceipt: () => mocks.verified.current,
}));

const pets = [{ id: 'p1', name: 'Rex', level: 3, winCount: 1, lossCount: 0, chain: 'evm', readyAt: 0n }];
const BLAZE = { id: 'opp1', name: 'Blaze', owner: '0xopp', level: 2 };
const taunts = { generate: vi.fn(), reset: vi.fn(), isLoading: false, turns: [] as unknown[] };

vi.mock('@shared/core', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useChainCapabilities: () => ({ activeKind: 'evm', parseError: (e: Error) => ({ message: e.message }) }),
    // The session and the battle session read contexts this test does not provide.
    useAuth: () => ({ isAuthenticated: true }),
    useBattleSession: () => ({ key: null }),
    usePetList: () => ({ pets, refetch: vi.fn(), isLoading: false }),
    getReadyPetsUnified: (p: { id: string }[]) => p.map((x) => ({ id: x.id, pet: x })),
    toDialoguePet: (p: { id: string; name: string }) => ({ petId: p.id, name: p.name }),
    useBattleTaunts: () => taunts,
    useCreateBattleRoom: () => ({ createRoom: async () => null, isLoading: false }),
    useOpponents: () => ({ opponents: [BLAZE], isLoading: false, isFetching: false, refetch: vi.fn() }),
    useWinEstimate: () => ({ winProbability: null, isLoading: false, samples: null }),
    // The bag is not what this is about.
    usePendingItems: () => ({ pending: [], refetch: vi.fn() }),
}));

import { MISMATCH_NOTICE_MESSAGE } from '@components/pet/interactions/panels/battle/battle-utils';
import { useBattlePanel } from '@hooks/battle/useBattlePanel';
import { opponentKey } from '@shared/core';

/** A receipt in which the attacker (Rex) lost. */
const lostReceipt = {
    seed: `0x${'0'.repeat(63)}5`,
    result: { attackerWon: false, rounds: 1, winnerHpRemaining: 42 },
    snapshot: { attacker: { petId: 1n }, defender: { petId: 2n } },
    progression: { attacker: { xpAwarded: 25, leveledUp: false }, defender: { xpAwarded: 100, leveledUp: false } },
};

beforeEach(() => {
    vi.clearAllMocks();
    mocks.submit.mockResolvedValue({ battleId: 'btl_1' });
    mocks.backend.current = { data: undefined, isSettled: false, error: null };
    mocks.verified.current = { data: undefined, error: null };
});

describe('useBattlePanel over the real useBattlePets', () => {
    it('notices when the replay it is about to play disagrees with the signed receipt', async () => {
        // `useBattlePets` used to report the result during its own render, before the panel
        // had recorded the replay of that same render, so the check always compared against
        // null and could never fire.
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result, rerender } = renderHook(() => useBattlePanel());
            act(() => { result.current.setup.onSelectFighter('p1'); });
            act(() => { result.current.setup.onSelectOpponent(opponentKey(BLAZE.owner, BLAZE.id)); });
            // No taunts arrive, so the held start goes ahead as soon as the room settles.
            await act(async () => { result.current.setup.onBattle(); });
            expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ attackerPetId: 'p1' }));

            // The receipt says Rex lost; this client's replay of it says Rex won.
            mocks.backend.current = { data: { state: 'signed' }, isSettled: true, error: null };
            mocks.verified.current = {
                data: {
                    verified: true,
                    receipt: lostReceipt,
                    outcome: { result: { firstWins: true }, log: [], startHp1: 100n, startHp2: 100n },
                    checks: [],
                },
                error: null,
            };
            rerender();

            expect(errorSpy).toHaveBeenCalledWith(
                expect.stringContaining('mismatch'),
                expect.objectContaining({ local: { firstWins: true } }),
            );
            expect(result.current.overlay.preResultStatus).toBe(MISMATCH_NOTICE_MESSAGE);
        } finally {
            errorSpy.mockRestore();
        }
    });
});
