import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AuthActionButton reaches into the auth session; a plain button is enough here.
vi.mock('@components/common', () => ({
    AuthActionButton: ({
        onClick,
        disabled,
        children,
    }: {
        onClick: () => void;
        disabled?: boolean;
        children: ReactNode;
    }) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}));

// Names for the defenders a result reveals. Only pet 70 is known, so 71 shows its fallback.
/** What each squad pet wears, by pet id; empty unless a case sets it. */
const gear = vi.hoisted(() => ({ byPet: new Map<string, { slot: number; item: Record<string, unknown> }[]>() }));

vi.mock('@shared/core', async () => ({
    ...(await vi.importActual<object>('@shared/core')),
    usePetEquipmentForPets: () => ({ byPet: gear.byPet, isLoading: false, error: null, refetch: () => undefined }),
    // Species ids come from the backend's roster, which these tests do not run.
    usePetSpecies: () => new Map(),
    useChainCapabilities: () => ({ activeKind: 'evm', isConnected: true }),
    usePetNames: () => new Map([['70', 'Fang']]),
}));

const setTactic = vi.fn();
const placePet = vi.fn();
const reset = vi.fn();
const pet = (id: string) => ({
    id,
    chain: 'evm',
    name: `Mine ${id}`,
    level: 10,
    dna: 1n,
    rarity: 1,
    readyAt: 0,
    speciesId: 0,
});
// What the opponent list serves: never the defending pets.
const OPPONENT = {
    planHash: '0xplan',
    defenderOwner: '0x1234567890abcdef1234567890abcdef12345678',
    minLevel: 1,
    maxLevel: 30,
    expiresAt: 0,
    ready: true,
};

const basePanel = () => ({
    phase: 'build-squad',
    opponents: [OPPONENT],
    opponentsLoading: false,
    opponentsFetching: false,
    refreshOpponents: vi.fn(),
    opponent: OPPONENT as typeof OPPONENT | null,
    chooseOpponent: vi.fn(),
    chooseRandomOpponent: vi.fn(),
    pets: [pet('1'), pet('2')],
    petsLoading: false,
    squad: [
        { petId: '1', col: 2, row: 1, tactic: 'focus' },
        { petId: '2', col: 2, row: 0, tactic: 'focus' },
    ],
    addPet: vi.fn(),
    removePet: vi.fn(),
    placePet,
    setTactic,
    // Slot 1 acts first, so the pet in slot 0 acts second.
    turnOrder: [1, 0],
    squadLevel: 10 as number | null,
    levelInBand: true,
    squadReady: true,
    canStart: false,
    start: vi.fn(),
    reset,
    cancel: vi.fn(),
    error: null,
    battleId: null as string | null,
    battleState: null as string | null,
    failureReason: null,
    result: null as unknown,
    signedIn: true,
    randomBlocked: null as string | null,
    resultUnverified: false,
    sessionActive: false,
    moving: null as string | null,
    selectPet: vi.fn(),
    placeMoving: vi.fn(),
    inFlight: false,
    inBattle: false,
    sceneOpen: false,
    hideScene: vi.fn(),
    showScene: vi.fn(),
});
let panel = basePanel();

vi.mock('@hooks/team/useTeamBattlePanel', async () => ({
    ...(await vi.importActual<object>('@hooks/team/useTeamBattlePanel')),
    useTeamBattlePanel: () => panel,
}));

import TeamChallenge from '@components/pet/interactions/panels/team/team-challenge';

beforeEach(() => {
    vi.clearAllMocks();
    panel = basePanel();
});

describe('TeamChallenge showdown', () => {
    it('lays out your squad with its order and tactics, and the rival team only as unknown', () => {
        render(<TeamChallenge />);

        const mine = screen.getByRole('list', { name: 'Your squad' });
        expect(within(mine).getByRole('combobox', { name: 'Tactic for Mine 1' })).toHaveValue('focus');
        // Mine 1 is slot 0, second in the squad's order.
        expect(within(mine).getByRole('button', { name: 'Select Mine 1' }).closest('li')).toHaveTextContent(
            '2nd',
        );
        expect(within(mine).getAllByText('Empty slot')).toHaveLength(1);

        // The order the squad acts in is on each pet's row: Mine 2 goes first.
        expect(within(mine).getByRole('button', { name: 'Select Mine 2' }).closest('li')).toHaveTextContent(
            '1st',
        );

        // The defenders: three unknown rows and an unknown zone, with no pet or tactic anywhere.
        const theirs = screen.getByRole('list', { name: 'Rival team' });
        expect(within(theirs).getAllByText('Hidden until the battle')).toHaveLength(3);
        expect(screen.getByRole('img', { name: 'Rival zone, hidden until the battle' })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Lv 1–30/ })).toBeInTheDocument();
    });

    it('reports taps to the hook: selecting a pet, moving the picked-up one, and setting a tactic', async () => {
        const user = userEvent.setup();
        const { unmount } = render(<TeamChallenge />);
        await user.click(screen.getByRole('button', { name: 'Select Mine 1' }));
        expect(panel.selectPet).toHaveBeenCalledWith('1');
        // Nothing picked up: an empty tile is not a target, and tapping a pet never swaps.
        expect(screen.queryByRole('button', { name: /Move here/ })).toBeNull();
        // A tap on the battlefield opens the pet's card; its Move key picks it up.
        await user.click(screen.getByRole('button', { name: 'Mine 2, front column, top row' }));
        const card = within(screen.getByRole('dialog', { name: 'Mine 2' }));
        await user.click(card.getByRole('button', { name: 'Move' }));
        expect(panel.selectPet).toHaveBeenCalledWith('2');
        expect(placePet).not.toHaveBeenCalled();
        await user.selectOptions(screen.getByRole('combobox', { name: 'Tactic for Mine 1' }), 'bodyguard');
        expect(setTactic).toHaveBeenCalledWith('1', 'bodyguard');
        unmount();

        panel = { ...basePanel(), moving: '2' };
        render(<TeamChallenge />);
        await user.click(screen.getByRole('button', { name: 'Move here: back column, bottom row' }));
        expect(panel.placeMoving).toHaveBeenCalledWith(0, 2);
    });

    it("shows each squad pet's gear on its tile, and in full on its card", async () => {
        const user = userEvent.setup();
        gear.byPet = new Map([
            ['2', [{ slot: 0, item: { itemType: '1103', key: 'chainspark_rod', category: 'equipment', slot: 0, rarity: 3, name: 'Chainspark Rod', description: 'Magic strikes jump.', effect: null } }]],
        ]);
        render(<TeamChallenge />);
        // On the tile: an icon for what it wears, named for a screen reader.
        expect(screen.getByLabelText('Wears Chainspark Rod')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Mine 2, front column, top row' }));
        const card = within(screen.getByRole('dialog', { name: 'Mine 2' }));
        const slots = within(card.getByRole('list', { name: 'Gear' }));
        expect(slots.getByText('Chainspark Rod')).toBeInTheDocument();
        expect(slots.getAllByText('Empty')).toHaveLength(2);
        gear.byPet = new Map();
    });

    it('asks a signed-out player to sign in, rather than saying no teams are open', () => {
        panel = { ...basePanel(), signedIn: false, opponent: null, opponents: [] };
        render(<TeamChallenge />);
        expect(screen.getAllByText('Sign in to see teams').length).toBeGreaterThan(0);
        expect(screen.queryByText(/No teams are open/)).toBeNull();
    });

    it('locks the squad and the rival while a battle is under way', () => {
        panel = { ...basePanel(), phase: 'running', battleId: 'b1', inFlight: true, inBattle: true, sceneOpen: false };
        render(<TeamChallenge />);
        expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
        for (const team of within(screen.getByRole('radiogroup', { name: 'Choose a team to challenge' })).getAllByRole('radio')) {
            expect(team).toBeDisabled();
        }
        expect(screen.getByRole('button', { name: /Random/ })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Mine 1, level 10' })).toBeDisabled();
        // Read-only lineup and zone: no tactic picker, no tile to move to, no pet to pick up.
        expect(screen.queryByRole('combobox', { name: 'Tactic for Mine 1' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Select Mine 1' })).toBeNull();
        // Its scene put away: said where the hint is, the way back where the fight's key stands.
        expect(screen.getByText('Your team battle is still running.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start Team Battle' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Watch it' })).toBeInTheDocument();
    });

    it('tells the page a battle is in flight, so it can lock its tabs', () => {
        const onBusyChange = vi.fn();
        panel = { ...basePanel(), phase: 'running', battleId: 'b1', inFlight: true, inBattle: true };
        const { unmount } = render(<TeamChallenge onBusyChange={onBusyChange} />);
        expect(onBusyChange).toHaveBeenLastCalledWith(true);
        unmount();
        expect(onBusyChange).toHaveBeenLastCalledWith(false);
    });

    it("reads a team's level band as who it takes on", () => {
        render(<TeamChallenge />);
        expect(screen.getAllByText(/Takes challengers Lv 1–30/).length).toBeGreaterThan(0);
    });

    it('says when Random has no team to pick, rather than doing nothing', () => {
        panel = { ...basePanel(), randomBlocked: 'No ready team takes a squad of level 10.' };
        render(<TeamChallenge />);
        const random = screen.getByRole('button', { name: /Random/ });
        expect(random).toBeDisabled();
        expect(random).toHaveAttribute('title', 'No ready team takes a squad of level 10.');
    });

    it('shows the refresh key busy while the teams are read again, under its own name', () => {
        panel = { ...basePanel(), opponentsFetching: true };
        render(<TeamChallenge />);
        const refresh = screen.getByRole('button', { name: 'Refresh the teams' });
        expect(refresh).toBeDisabled();
        expect(refresh).toHaveAttribute('aria-busy', 'true');
    });

    it('tells a player with too few pets that a team needs three, and offers to summon one', () => {
        panel = { ...basePanel(), pets: [pet('1')], squad: [{ petId: '1', col: 2, row: 1, tactic: 'focus' }], turnOrder: [0] };
        render(<TeamChallenge />);
        expect(screen.getByText('A team battle needs three pets, and you have 1.')).toBeInTheDocument();
        expect(screen.queryByText(/more pet/)).toBeNull();
        expect(screen.getByRole('button', { name: 'Summon a pet' })).toBeInTheDocument();
    });

    it('says why the battle cannot start', () => {
        panel = {
            ...basePanel(),
            pets: [pet('1'), pet('2'), pet('3')],
            squad: [...basePanel().squad, { petId: '3', col: 1, row: 1, tactic: 'focus' }],
            squadLevel: 40,
            levelInBand: false,
        };
        render(<TeamChallenge />);
        expect(
            screen.getByText(/takes challengers from level 1 to 30, and your squad counts as level 40/),
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Start Team Battle/ })).toBeDisabled();
    });

    it('shows an empty arena and a loading note before there is anything to show', () => {
        panel = {
            ...basePanel(),
            opponent: null,
            opponents: [],
            opponentsLoading: true,
            pets: [],
            petsLoading: true,
            squad: [],
            turnOrder: [],
            squadLevel: null,
        };
        render(<TeamChallenge />);
        expect(screen.getAllByText('Finding teams…').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Loading your pets…').length).toBeGreaterThan(0);
    });
});

describe('TeamChallenge battle scene', () => {
    it('opens full screen with the defenders still hidden, takes focus, and puts away on Back or Escape', async () => {
        const user = userEvent.setup();
        const running = { phase: 'running', battleId: 'b1', battleState: 'committed', inFlight: true, inBattle: true };
        panel = { ...basePanel(), ...running, sceneOpen: true };
        const { unmount } = render(<TeamChallenge />);

        const scene = screen.getByRole('dialog', { name: 'Team battle' });
        // The duel's words for the same moment.
        expect(scene).toHaveTextContent('Waiting for the Pulse to beat');
        // The pets tray would float over the scene, so it waits behind it.
        expect(screen.queryByRole('region', { name: 'Your pets and rival teams' })).toBeNull();
        expect(within(scene).getByRole('img', { name: 'Battle map' })).toBeInTheDocument();
        expect(within(scene).getByText('Hidden')).toBeInTheDocument();
        expect(scene).toHaveFocus();

        await user.click(within(scene).getByRole('button', { name: 'Back' }));
        expect(panel.hideScene).toHaveBeenCalledTimes(1);
        scene.focus();
        await user.keyboard('{Escape}');
        expect(panel.hideScene).toHaveBeenCalledTimes(2);
        unmount();

        // Put away: a banner brings it back.
        panel = { ...basePanel(), ...running, sceneOpen: false };
        render(<TeamChallenge />);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByRole('region', { name: 'Your pets and rival teams' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Watch it' }));
        expect(panel.showScene).toHaveBeenCalled();
    });

    it('says a put-away challenge is still waiting for the wallet, and brings it back', async () => {
        const user = userEvent.setup();
        panel = { ...basePanel(), phase: 'submitting', inFlight: true, inBattle: true, sceneOpen: false };
        render(<TeamChallenge />);
        expect(screen.getByText(/still waiting for your wallet/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Show it' }));
        expect(panel.showScene).toHaveBeenCalled();
    });

    it('asks for the wallet only when no battle session will sign the challenge', () => {
        panel = { ...basePanel(), phase: 'submitting', inFlight: true, inBattle: true, sceneOpen: true };
        const { unmount } = render(<TeamChallenge />);
        expect(screen.getByRole('dialog')).toHaveTextContent('Confirm the challenge in your wallet…');
        unmount();

        panel = { ...basePanel(), phase: 'submitting', inFlight: true, inBattle: true, sceneOpen: true, sessionActive: true };
        render(<TeamChallenge />);
        expect(screen.getByRole('dialog')).toHaveTextContent('Signing the challenge with your battle session…');
        expect(screen.getByRole('dialog')).not.toHaveTextContent('wallet');
    });

    it('says a put-away battle has finished, once it has', () => {
        panel = { ...basePanel(), phase: 'result', battleId: 'b1', inBattle: true, sceneOpen: false };
        render(<TeamChallenge />);
        expect(screen.getByText(/Your team battle has finished/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'See the result' })).toBeInTheDocument();
    });

    it('names the defenders the verified result reveals', async () => {
        const user = userEvent.setup();
        const fighter = (side: 0 | 1, slot: number, petId: string) => ({
            side, slot, petId, owner: '0x', dna: '1', level: 10, rarity: 1, skill: 99, tactic: 'focus',
            col: 2, row: slot, x: side === 0 ? 2 : 3, startHp: 100,
        });
        const result = {
            receipt: { domain: { chainId: 'eip155:84532' }, progression: [0, 1, 2, 3, 4, 5].map(() => ({ xpAwarded: 10 })) },
            playback: {
                fighters: [
                    [fighter(0, 0, '1'), fighter(0, 1, '2'), fighter(0, 2, '3')],
                    [fighter(1, 0, '70'), fighter(1, 1, '71'), fighter(1, 2, '72')],
                ],
                frames: [],
            },
            summary: { attackerWon: false, rounds: 3, damage: [[0, 0, 0], [0, 0, 0]], knockouts: [[0, 0, 0], [0, 0, 0]], mvp: null },
        };
        panel = { ...basePanel(), phase: 'result', battleId: 'b1', battleState: 'signed', result, inBattle: true, sceneOpen: true };
        render(<TeamChallenge />);

        expect(screen.getByRole('heading', { name: 'DEFEATED' })).toBeInTheDocument();
        expect(screen.getByText('Fang')).toBeInTheDocument();
        expect(screen.getByText('Pet #71')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /New Challenge/ }));
        expect(reset).toHaveBeenCalled();
    });

    it('offers the way back after a failed battle', async () => {
        const user = userEvent.setup();
        panel = {
            ...basePanel(),
            phase: 'failed',
            battleId: 'b1',
            battleState: 'expired',
            failureReason: 'orphaned in accepted for over 300s',
            inBattle: true,
            sceneOpen: true,
        } as never;
        render(<TeamChallenge />);
        // What it means for the player; the server's own reason goes to the console only.
        expect(screen.getByRole('dialog')).toHaveTextContent('The fight timed out before it could be settled. Try again.');
        expect(screen.getByRole('dialog')).not.toHaveTextContent('orphaned');
        await user.click(screen.getByRole('button', { name: 'Back to the arena' }));
        expect(reset).toHaveBeenCalledTimes(1);
        // Escape after a failure means the same: back to the arena.
        screen.getByRole('dialog').focus();
        await user.keyboard('{Escape}');
        expect(reset).toHaveBeenCalledTimes(2);
    });

    it("does not call a signed battle whose record failed the browser's check unfinished", () => {
        panel = {
            ...basePanel(),
            phase: 'failed',
            battleId: 'b1',
            battleState: 'signed',
            resultUnverified: true,
            inBattle: true,
            sceneOpen: true,
        };
        render(<TeamChallenge />);
        expect(screen.getByRole('dialog')).toHaveTextContent("The fight finished, but its record did not pass your browser's check");
        expect(screen.getByRole('dialog')).not.toHaveTextContent('did not finish');
    });
});
