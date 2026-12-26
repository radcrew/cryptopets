import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { StrikeLogEntry } from '@shared/core';

const session = { isConnected: true, walletAddress: '0xme' as string | null };
const auth = { isAuthenticated: false, signAndLogin: vi.fn() };
const reading = { data: undefined as unknown, isLoading: false, error: null as Error | null, refetch: vi.fn() };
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
const STONES = [stone(), stone({ battleId: 'btl_0', sequence: 1283, won: false, kind: 'team' })];
const stones = { data: STONES as unknown[] | undefined, isLoading: false, error: null as unknown, refetch: vi.fn() };
/** The rival's name, once the pet lookup answers. */
const lookup = { name: undefined as string | undefined };

/** The opened duel's own replay, and what the animation was handed. */
const verifiedReplay = { data: undefined as unknown, isLoading: false, error: null as unknown };
const teamReplay = { data: undefined as unknown, isLoading: false, error: null as unknown };
const played: { log: unknown[] | null; mine: bigint | null; theirs: bigint | null }[] = [];
/** What each pet's rig was dressed from. */
const dressed: { speciesId?: number }[] = [];
/** Every pet drawn as a picture, and the species the roster answers for pets by id. */
const drawn: { id: string; speciesId?: number }[] = [];
const roster = { species: new Map<string, number>() };
const asked: { chain: string | null; ids: string[] }[] = [];
/** Plays the real strike timing instead of every strike at once. */
const animation = { real: false };
/** What the API client throws when a request does not come back. */
const networkError = Object.assign(new Error('Network Error'), { isAxiosError: true });
const checked = (ok: boolean) => ({
    receipt: { battleId: 'btl_1', sequence: 1284, beacon: { round: 9000 }, result: { rounds: 7 } },
    checks: [{ check: 'combat-replay', ok }],
    verified: ok,
});

vi.mock('@shared/core', async () => {
    const real = await import('../../../shared/src/hooks/battle/useLiveBattleAnimation');
    const traits = await import('../../../shared/src/utils/pets/visualTraits');
    // How a fight's entries are staged and popped, real: the arena reads it for every strike.
    const playback = await import('../../../shared/src/utils/effectsPlayback');
    return {
        ...playback,
        hasKnownSpecies: traits.hasKnownSpecies,
        usePetSpecies: (chain: string | null, ids: readonly string[]) => {
            asked.push({ chain, ids: [...ids] });
            return roster.species;
        },
        getPetAvatar: () => '🦊',
        petVisualTraits: (pet: { speciesId?: number }) => {
            dressed.push(pet);
            return { element: 0, body: 0, animal: 0, pattern: 0, eyes: 0, marking: 0, aura: 0, build: 0, spark: 0 };
        },
        getRarityColor: () => '#ffd700',
        useAuth: () => auth,
        useChainCapabilities: () => session,
        useLedgerStone: (battleId: string | null) => useLedgerStone(battleId),
        useLedgerStones: () => stones,
        usePetList: () => ({ pets: [{ id: '1', name: 'Rex' }] }),
        useSpousePet: (_chain: string, _id: string, opts?: { skip?: boolean }) => (opts?.skip ? {} : { name: lookup.name }),
        usePetNames: () => new Map(),
        useVerifiedBattleReceipt: () => verifiedReplay,
        useTeamBattleResult: () => teamReplay,
        // Every strike at once, as if the fight had played to its end, unless a case asks for the
        // real timing.
        useLiveBattleAnimation: (
            log: StrikeLogEntry[] | null,
            mine: bigint | null,
            theirs: bigint | null,
            active: boolean,
            timing?: { impactMs?: number; tailMs?: number },
        ) => {
            played.push({ log, mine, theirs });
            const live = real.useLiveBattleAnimation(log, mine, theirs, active && animation.real, timing);
            if (animation.real) return live;
            return {
                hp1Percent: 100,
                hp2Percent: 40,
                flourish: null,
                done: true,
                history: log ?? [],
                strike: log?.at(-1) ?? null,
                strikeCount: log?.length ?? 0,
                replay: () => {},
            };
        },
        describeMechanicalLogEntry: (entry: { attacker: 1 | 2 }, fighter: string, opponent: string) =>
            entry.attacker === 1 ? `${fighter} strikes ${opponent}` : `${opponent} strikes ${fighter}`,
        extract: () => ({ hp: 10n, atk: 1n, def: 1n, int: 1n, mdef: 1n }),
    };
});
// The Phaser stage needs WebGL, which the test browser does not have.
vi.mock('@components/game/battle-stage/stage', () => ({ createBattleStage: async () => null }));
// The art is not what these cases are about, and it reads an image service.
vi.mock('@components/pet/pet-art', () => ({
    default: ({ pet }: { pet: { id: string; speciesId?: number } }) => {
        drawn.push(pet);
        return <span>art</span>;
    },
    petImageUrl: () => null,
    petPictureUrl: () => null,
}));

import LedgerStones from '@components/ledger';
import { duelTiming } from '@components/pet/interactions/panels/battle/battle-timing';

/** One blow in the receipt's own order: pet 1 (the rival, who attacked) hits pet 2 (yours). */
const blow = (over: Partial<StrikeLogEntry> = {}): StrikeLogEntry => ({
    round: 1,
    attacker: 1,
    isMagic: false,
    crit: false,
    damage: 9n,
    heal: 0n,
    elementMult: 100,
    furyTriggered: false,
    rebirthTriggered: false,
    hp1After: 200n,
    hp2After: 91n,
    ...over,
});

/** A replay the rival attacked in: the receipt's pet 1 is theirs, so yours stands on the right of it. */
const replayOf = (log: StrikeLogEntry[], rivalWon: boolean) => ({
    receipt: { snapshot: { attacker: { petId: 42n, skill: 6 }, defender: { petId: 1n, skill: 3 } } },
    outcome: { log, startHp1: 200n, startHp2: 100n, result: { firstWins: rivalWon } },
});

/** Opens the duel stone and its replay. */
const watchDuel = async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Watch the battle' }));
};

const renderPage = () =>
    render(
        <MemoryRouter>
            <LedgerStones />
        </MemoryRouter>,
    );

beforeEach(() => {
    session.isConnected = true;
    auth.isAuthenticated = false;
    lookup.name = undefined;
    Object.assign(stones, { data: STONES, isLoading: false, error: null });
    stones.refetch.mockClear();
    reading.refetch.mockClear();
    Object.assign(reading, { data: undefined, isLoading: false, error: null });
    useLedgerStone.mockClear();
    Object.assign(verifiedReplay, { data: undefined, isLoading: false, error: null });
    Object.assign(teamReplay, { data: undefined, isLoading: false, error: null });
    played.length = 0;
    dressed.length = 0;
    drawn.length = 0;
    asked.length = 0;
    roster.species = new Map();
    animation.real = false;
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

    it('offers to try again when the stones could not be fetched, on a board that can be read', async () => {
        Object.assign(stones, { data: undefined, error: networkError });
        renderPage();
        const failure = screen.getByRole('alert');
        expect(failure).toHaveTextContent('Your stones could not be fetched.');
        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(stones.refetch).toHaveBeenCalled();
    });

    it('asks for a sign-in when the server refuses the stones for want of one, rather than calling it a failure', () => {
        Object.assign(stones, { data: undefined, error: Object.assign(new Error('Unauthorized'), { response: { status: 401 } }) });
        renderPage();
        expect(screen.queryByText(/could not be fetched/)).toBeNull();
        expect(screen.getByText('Sign in to read the stones of your battles.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    });

    it('closes a stone that could not be fetched with the round key, or tries it again', async () => {
        reading.error = networkError;
        renderPage();
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
        const failure = screen.getByRole('alert');
        expect(failure).toHaveTextContent('Stone #1,284 could not be fetched.');
        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(reading.refetch).toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('does not pop the stone the page chose open over everything when the window narrows', () => {
        let wide = true;
        let onChange: () => void = () => {};
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === '(min-width: 1000px)' && wide,
            addEventListener: (_type: string, listener: () => void) => {
                onChange = listener;
            },
            removeEventListener: () => {},
        }));
        try {
            Object.assign(reading, { data: checked(true) });
            renderPage();
            expect(screen.getByRole('region', { name: 'Ledger Stone #1284' })).toBeInTheDocument();

            act(() => {
                wide = false;
                onChange();
            });
            expect(screen.queryByRole('region', { name: 'Ledger Stone #1284' })).toBeNull();
            expect(screen.queryByRole('dialog')).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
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
        expect(tablet).toHaveTextContent('Rex vs Pet #42');
        expect(tablet).toHaveTextContent('Duel · won in 7 rounds');
        expect(tablet).toHaveTextContent('Pulse beat #9,000');
        expect(tablet).toHaveTextContent('The fight replays blow for blow');
    });

    it('stands the newest stone beside the grid on a wide window, and the one tapped after it', async () => {
        const matchMedia = vi.fn((query: string) => ({
            matches: query === '(min-width: 1000px)',
            addEventListener: () => {},
            removeEventListener: () => {},
        }));
        vi.stubGlobal('matchMedia', matchMedia);
        try {
            Object.assign(reading, { data: checked(true) });
            renderPage();
            // Nothing tapped yet, and the newest already stands, on the page rather than over it.
            expect(useLedgerStone).toHaveBeenLastCalledWith('btl_1');
            expect(screen.getByRole('region', { name: 'Ledger Stone #1284' })).toHaveTextContent('Rex vs Pet #42');
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.getByRole('button', { name: /Read stone #1,284/ })).toHaveAttribute('aria-current', 'true');

            await userEvent.click(screen.getByRole('button', { name: /Read stone #1,283/ }));
            expect(useLedgerStone).toHaveBeenLastCalledWith('btl_0');
            expect(screen.getByRole('button', { name: /Read stone #1,283/ })).toHaveAttribute('aria-current', 'true');
            expect(screen.getByRole('button', { name: /Read stone #1,284/ })).not.toHaveAttribute('aria-current');
            expect(screen.queryByRole('dialog')).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('plays a stone that holds true again, from its receipt, with your pet on the left', async () => {
        Object.assign(reading, { data: checked(true) });
        // The rival attacked, so you defended: the receipt's pet 1 is theirs.
        verifiedReplay.data = replayOf([blow()], false);
        await watchDuel();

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

    it('names the rival in the replay as its stone does, once the lookup knows it', async () => {
        auth.isAuthenticated = true;
        lookup.name = 'Fluffy';
        Object.assign(reading, { data: checked(true) });
        verifiedReplay.data = replayOf([blow()], false);
        renderPage();
        expect(screen.getByRole('button', { name: 'Read stone #1,284: Rex vs Fluffy, won' })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Watch the battle' }));

        const replay = screen.getByRole('dialog', { name: 'Battle replay' });
        expect(replay).toHaveTextContent('Fluffy strikes Rex');
        expect(replay).not.toHaveTextContent('Pet #42');
    });

    it('stamps the result off the verified fight, not the list row', async () => {
        // The list's summary is unchecked. Here it says won while the verified fight says the
        // rival won, and the stamp beside a verified fight has to agree with that fight.
        Object.assign(reading, { data: checked(true) });
        verifiedReplay.data = replayOf([blow()], true);
        await watchDuel();

        expect(screen.getByText('DEFEATED')).toBeInTheDocument();
        expect(screen.queryByText('VICTORY!')).toBeNull();
    });

    // A receipt freezes each pet's skill but not its species, and a 3.0 pet's animal is its species
    // id: the skill alone named only the first animal of its body, so every pet was drawn wrong.
    it("dresses each pet's rig from the species the roster holds, not the skill its receipt froze", async () => {
        roster.species = new Map([['1', 83], ['42', 46]]);
        Object.assign(reading, { data: checked(true) });
        verifiedReplay.data = replayOf([blow()], false);
        await watchDuel();

        // Yours (pet 1, the receipt's defender) first, then the rival (pet 42, its attacker).
        expect(dressed.slice(0, 2).map((pet) => pet.speciesId)).toEqual([83, 46]);
        expect(asked).toContainEqual({ chain: 'evm', ids: ['1', '42'] });
    });

    it('dresses no rig while a species is not known, rather than drawing the skill as an animal', async () => {
        Object.assign(reading, { data: checked(true) });
        verifiedReplay.data = replayOf([blow()], false);
        await watchDuel();

        expect(dressed).toEqual([]);
        expect(drawn.filter((pet) => pet.speciesId !== undefined)).toEqual([]);
    });

    it("draws each stone's two faces as the species the roster holds for them", () => {
        roster.species = new Map([['1', 83], ['42', 46]]);
        renderPage();

        expect(asked[0]).toEqual({ chain: 'evm', ids: ['1', '42', '1', '42'] });
        expect(drawn.map((pet) => [pet.id, pet.speciesId])).toEqual([
            ['1', 83],
            ['42', 46],
            ['1', 83],
            ['42', 46],
        ]);
    });

    it('says a duel replay could not be loaded when the request failed, rather than that the stone did not hold', async () => {
        Object.assign(reading, { data: checked(true) });
        Object.assign(verifiedReplay, { data: undefined, error: networkError });
        await watchDuel();

        const replay = screen.getByRole('dialog', { name: 'Battle replay' });
        expect(replay).toHaveTextContent('This replay could not be loaded');
        expect(replay).not.toHaveTextContent('did not hold');
    });

    it('still says a stone did not hold when its receipt was fetched and failed', async () => {
        Object.assign(reading, { data: checked(true) });
        Object.assign(verifiedReplay, { data: { ...checked(false), ...replayOf([blow()], false), outcome: null } });
        await watchDuel();

        expect(screen.getByRole('dialog', { name: 'Battle replay' })).toHaveTextContent('its stone did not hold');
    });

    it('tells a team replay that could not be loaded from one whose log did not match', async () => {
        Object.assign(reading, { data: checked(true) });
        Object.assign(teamReplay, { error: networkError });
        const { unmount } = renderPage();
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,283/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Watch the battle' }));
        expect(screen.getByRole('dialog', { name: 'Battle replay' })).toHaveTextContent('This replay could not be loaded');
        unmount();

        Object.assign(teamReplay, { error: new Error('combat log hashes to something else') });
        renderPage();
        await userEvent.click(screen.getByRole('button', { name: /Read stone #1,283/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Watch the battle' }));
        expect(screen.getByRole('dialog', { name: 'Battle replay' })).toHaveTextContent('its log did not match its stone');
    });

    it('stamps the result only once the last blow has landed and its pet has had time to fall', async () => {
        // The stamp used to appear as the last strike began.
        Object.assign(reading, { data: checked(true) });
        const log = [blow({ hp2After: 0n, damage: 100n })];
        verifiedReplay.data = replayOf(log, true);
        animation.real = true;

        vi.useFakeTimers();
        try {
            renderPage();
            fireEvent.click(screen.getByRole('button', { name: /Read stone #1,284/ }));
            fireEvent.click(screen.getByRole('button', { name: 'Watch the battle' }));
            expect(screen.getByRole('dialog', { name: 'Battle replay' })).toBeInTheDocument();

            act(() => {
                vi.advanceTimersByTime(700);
            });
            // The killing blow is playing, and nothing is stamped yet.
            expect(screen.queryByText('DEFEATED')).toBeNull();

            act(() => {
                vi.advanceTimersByTime(duelTiming(log).tailMs - 1);
            });
            expect(screen.queryByText('DEFEATED')).toBeNull();

            act(() => {
                vi.advanceTimersByTime(1);
            });
            expect(screen.getByText('DEFEATED')).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: /Back to the stones/ }));
        } finally {
            vi.useRealTimers();
        }
    });
});
