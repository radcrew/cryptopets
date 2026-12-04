import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const session = { isConnected: true, walletAddress: '0xme' as string | null };
const reading = { data: undefined as unknown, isLoading: false, error: null as Error | null };
const useLedgerStone = vi.fn((battleId: string | null) => (battleId ? reading : { data: undefined, isLoading: false, error: null }));

const stone = (over: Record<string, unknown> = {}) => ({
    battleId: 'btl_1',
    sequence: 1284,
    createdAt: 1_893_456_000,
    kind: 'duel',
    chain: 'evm',
    won: true,
    rounds: 7,
    round: 9000,
    mine: [{ petId: '1', dna: '1234567890123456', rarity: 3, level: 8 }],
    theirs: [{ petId: '42', dna: '6543210987654321', rarity: 2, level: 6 }],
    ...over,
});
const stones = { data: [stone(), stone({ battleId: 'btl_0', sequence: 1283, won: false, kind: 'team' })], isLoading: false, error: null };

/** The opened duel's own replay, and what the animation was handed. */
const verifiedReplay = { data: undefined as unknown, isLoading: false };
const played: { log: unknown[] | null; mine: bigint | null; theirs: bigint | null }[] = [];
const checked = (ok: boolean) => ({
    receipt: { battleId: 'btl_1', sequence: 1284, beacon: { round: 9000 }, result: { rounds: 7 } },
    checks: [{ check: 'combat-replay', ok }],
    verified: ok,
});

vi.mock('@shared/core', () => ({
    getPetAvatar: () => '🦊',
    petVisualTraits: () => ({ element: 0, body: 0, animal: 0, pattern: 0, eyes: 0, marking: 0, aura: 0, build: 0, spark: 0 }),
    getRarityColor: () => '#ffd700',
    useAuth: () => ({ isAuthenticated: false }),
    useChainCapabilities: () => session,
    useLedgerStone: (battleId: string | null) => useLedgerStone(battleId),
    useLedgerStones: () => stones,
    usePetList: () => ({ pets: [{ id: '1', name: 'Rex' }] }),
    useSpousePet: () => ({}),
    useVerifiedBattleReceipt: () => verifiedReplay,
    useTeamBattleResult: () => ({ data: undefined, isLoading: false }),
    // Every strike at once, as if the fight had played to its end.
    useLiveBattleAnimation: (log: unknown[] | null, mine: bigint | null, theirs: bigint | null) => {
        played.push({ log, mine, theirs });
        return { hp1Percent: 100, hp2Percent: 40, flourish: null, done: true, history: log ?? [], replay: () => {} };
    },
    describeMechanicalLogEntry: (entry: { attacker: 1 | 2 }, fighter: string, opponent: string) =>
        entry.attacker === 1 ? `${fighter} strikes ${opponent}` : `${opponent} strikes ${fighter}`,
    extract: () => ({ hp: 10n, atk: 1n, def: 1n, int: 1n, mdef: 1n }),
}));
// The Phaser stage needs WebGL, which the test browser does not have.
vi.mock('@components/game/battle-stage/stage', () => ({ createBattleStage: async () => null }));
// The art is not what these cases are about, and it reads an image service.
vi.mock('@components/pet/pet-art', () => ({ default: () => <span>art</span>, petArtUrl: () => null }));

import LedgerStones from '@components/ledger';

const renderPage = () =>
    render(
        <MemoryRouter>
            <LedgerStones />
        </MemoryRouter>,
    );

beforeEach(() => {
    session.isConnected = true;
    Object.assign(reading, { data: undefined, isLoading: false, error: null });
    useLedgerStone.mockClear();
    verifiedReplay.data = undefined;
    played.length = 0;
});

describe('LedgerStones', () => {
    it('asks for a wallet before there is a ledger to read', () => {
        session.isConnected = false;
        renderPage();
        expect(screen.getByText('Connect your wallet to read the stones of your battles.')).toBeInTheDocument();
    });

    it('shows each battle as a stone, naming your pet and the rival it does not know yet by id', () => {
        renderPage();
        expect(screen.getByRole('button', { name: 'Read stone #1,284: Rex vs Pet #42, won' })).toHaveTextContent('Duel');
        expect(screen.getByRole('button', { name: 'Read stone #1,283: Your squad vs Their squad, lost' })).toHaveTextContent(
            'Team 3v3',
        );
    });

    it('checks a stone when it is opened, then carves what the checked receipt says', async () => {
        const { rerender } = renderPage();
        reading.isLoading = true;
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
        expect(useLedgerStone).toHaveBeenLastCalledWith('btl_1');
        expect(screen.getByRole('status')).toHaveTextContent('Checking stone #1,284…');

        Object.assign(reading, {
            isLoading: false,
            data: {
                receipt: { battleId: 'btl_1', sequence: 1284, beacon: { round: 9000 }, result: { rounds: 7 } },
                checks: [{ check: 'combat-replay', ok: true }],
                verified: true,
            },
        });
        rerender(
            <MemoryRouter>
                <LedgerStones />
            </MemoryRouter>,
        );
        const tablet = screen.getByRole('dialog', { name: 'Ledger Stone #1284' });
        expect(tablet).toHaveTextContent('Duel · won in 7 rounds · Pulse beat #9,000');
        expect(tablet).toHaveTextContent('The fight replays blow for blow');
    });

    it('plays a stone that holds true again, from its receipt, with your pet on the left', async () => {
        Object.assign(reading, { data: checked(true) });
        // The rival attacked, so you defended: the receipt's pet 1 is theirs.
        verifiedReplay.data = {
            receipt: { snapshot: { attacker: { petId: 42n } } },
            outcome: {
                log: [{ round: 1, attacker: 1, isMagic: false, crit: false, damage: 9n, heal: 0n, elementMult: 100, furyTriggered: false, rebirthTriggered: false, hp1After: 200n, hp2After: 91n }],
                startHp1: 200n,
                startHp2: 100n,
            },
        };
        renderPage();
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Watch the battle' }));

        const replay = screen.getByRole('dialog', { name: 'Battle replay' });
        expect(replay).toHaveTextContent('Stone #1,284 · Replay');
        // Turned around: the rival's blow lands on your pet, and your pet's HP is on the left.
        expect(replay).toHaveTextContent('Pet #42 strikes Rex');
        expect(played.at(-1)).toMatchObject({ mine: 100n, theirs: 200n });

        // Back to the stone it came from.
        await userEvent.click(screen.getByRole('button', { name: /Back to the stones/ }));
        expect(screen.getByRole('dialog', { name: 'Ledger Stone #1284' })).toBeInTheDocument();
    });

    it('offers no replay of a stone that does not hold', async () => {
        Object.assign(reading, { data: checked(false) });
        renderPage();
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
        expect(screen.getByRole('dialog', { name: 'Ledger Stone #1284' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Watch the battle' })).toBeNull();
    });
});
