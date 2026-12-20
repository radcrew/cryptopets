import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { OpponentPet, Pet, ReadyPet } from '@shared/core';

// AuthActionButton reaches into auth/session context — stub to a plain button.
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
/**
 * A partial mock, not a full one: this file deliberately uses the real cosmetic helpers so
 * the CombatantCard renders its true output. Only the two hooks that need React context are
 * replaced, since providing an API client and an auth session here would be a lot of setup
 * for a card that is not about either.
 */
vi.mock('@shared/core', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@shared/core')>()),
    useChainCapabilities: () => ({ activeKind: 'evm', isConnected: true }),
    usePetEquipmentForPets: () => ({ byPet: new Map(), isLoading: false, error: null, refetch: () => {} }),
}));
// Siblings that reach into PetsConfig/wagmi/Anchor — stub them out.
vi.mock('@components/pet/interactions/panels/battle/parts/pending-battle-notice', () => ({
    default: () => null,
}));
vi.mock('@components/pet/interactions/panels/battle/parts/open-to-challenges-toggle', () => ({
    default: () => null,
}));
// Which way each picture faces, without the art service: a marker that keeps no text, so the
// names on the page are counted as before.
vi.mock('@components/pet/pet-art', () => ({
    default: ({ pet, mirror }: { pet: { name: string }; mirror?: boolean }) => (
        <i data-art={pet.name} data-mirror={String(Boolean(mirror))} />
    ),
}));

import BattleSetup, {
    type BattleSetupProps,
} from '@components/pet/interactions/panels/battle/parts/battle-setup';
import { opponentKey } from '@shared/core';

// Pets carry a real DNA + rarity so the shared DNA-derived helpers (stats, avatar,
// class, rarity) render the CombatantCard without stubbing @shared/core.
const readyPet = (id: string, name: string): ReadyPet =>
    ({ id, pet: { id, name, level: 3, dna: 1n, rarity: 0 } as unknown as Pet }) as ReadyPet;
const opp = (id: string): OpponentPet =>
    ({ id, owner: '0xF00d', name: `Foe ${id}`, level: 5, dna: 2n, rarity: 1 }) as unknown as OpponentPet;

const baseProps = (over: Partial<BattleSetupProps> = {}): BattleSetupProps => ({
    selectedFighter: null,
    opponent: undefined,
    randomMatchDisabled: false,
    onRandomMatch: vi.fn(),
    readyPets: [readyPet('1', 'Alpha')],
    petsLoading: false,
    selectedPet1: '',
    onSelectFighter: vi.fn(),
    sortedOpponents: [opp('o1')],
    selectedOpponentKey: '',
    onSelectOpponent: vi.fn(),
    opponentsLoading: false,
    onRefreshOpponents: vi.fn(),
    onBattle: vi.fn(),
    battleDisabled: false,
    battleButtonLabel: 'Battle!',
    onClear: vi.fn(),
    winEstimate: { isLoading: false, winProbability: null, samples: null },
    ...over,
});

describe('BattleSetup (fighter-vs-rival showdown)', () => {
    it('labels the fighter, rival and VS columns', () => {
        render(<BattleSetup {...baseProps()} />);
        expect(screen.getByText('Your Fighter')).toBeInTheDocument();
        // Battles are settled by the game's signed receipts, not on chain.
        expect(screen.getByText('Rival')).toBeInTheDocument();
        expect(screen.queryByText('On-Chain Rival')).toBeNull();
        expect(screen.getByText('VS')).toBeInTheDocument();
    });

    it('lists ready fighters in the fighter select and reports a selection', async () => {
        const onSelectFighter = vi.fn();
        render(
            <BattleSetup
                {...baseProps({
                    readyPets: [readyPet('1', 'Alpha'), readyPet('2', 'Beta')],
                    onSelectFighter,
                })}
            />,
        );

        // The fighters are a roster of portraits, every one on screen: a radio group, not a menu.
        const roster = screen.getByRole('radiogroup', { name: 'Choose your fighter' });
        expect(within(roster).getByRole('radio', { name: /Alpha/ })).toBeInTheDocument();
        // The level rides beside the name rather than being folded into one string.
        expect(within(roster).getAllByText('Lv 3')).toHaveLength(2);

        await userEvent.click(within(roster).getByRole('radio', { name: /Beta/ }));
        expect(onSelectFighter).toHaveBeenCalledWith('2');
    });

    it('prompts for a fighter when none are ready', () => {
        render(<BattleSetup {...baseProps({ readyPets: [] })} />);
        // Appears both as the roster's hint and the empty card label, with nothing to pick.
        expect(screen.getAllByText('No ready fighters').length).toBeGreaterThan(0);
        expect(screen.queryByRole('radiogroup', { name: 'Choose your fighter' })).toBeNull();
    });

    it('says the pets are loading rather than that there are none, while they load', () => {
        render(<BattleSetup {...baseProps({ readyPets: [], petsLoading: true })} />);
        expect(screen.getAllByText('Loading your pets…').length).toBeGreaterThan(0);
        expect(screen.queryByText('No ready fighters')).toBeNull();
    });

    it('renders the selected fighter and opponent cards', () => {
        render(
            <BattleSetup
                {...baseProps({
                    selectedFighter: readyPet('1', 'Alpha').pet,
                    opponent: opp('o1'),
                })}
            />,
        );
        // Each stands on the arena floor and in its roster below: the card is the second copy.
        expect(screen.getAllByText('Alpha')).toHaveLength(2);
        expect(screen.getAllByText('Foe o1')).toHaveLength(2);
    });

    it('turns your fighter to face the rival, and only your fighter', () => {
        const { container } = render(
            <BattleSetup
                {...baseProps({
                    selectedFighter: readyPet('1', 'Alpha').pet,
                    opponent: opp('o1'),
                })}
            />,
        );
        // Pets are painted facing left; the fighter stands on the left of the showdown.
        const turned = [...container.querySelectorAll('[data-mirror="true"]')].map((el) => el.getAttribute('data-art'));
        expect(turned).toEqual(['Alpha']);
        expect(container.querySelector('[data-art="Foe o1"]')?.getAttribute('data-mirror')).toBe('false');
    });

    it('wires the Random and Refresh opponent controls', async () => {
        const onRandomMatch = vi.fn();
        const onRefreshOpponents = vi.fn();
        const { rerender } = render(
            <BattleSetup {...baseProps({ onRandomMatch, onRefreshOpponents })} />,
        );

        await userEvent.click(screen.getByRole('button', { name: /Random/ }));
        expect(onRandomMatch).toHaveBeenCalledOnce();

        await userEvent.click(screen.getByRole('button', { name: 'Refresh the rivals' }));
        expect(onRefreshOpponents).toHaveBeenCalledOnce();

        // A refresh after the first load shows as busy too, and keeps its name while it is.
        rerender(<BattleSetup {...baseProps({ opponentsFetching: true })} />);
        const refresh = screen.getByRole('button', { name: 'Refresh the rivals' });
        expect(refresh).toBeDisabled();
        expect(refresh).toHaveAttribute('aria-busy', 'true');
    });

    it('reports the chosen opponent by its composite key', async () => {
        const onSelectOpponent = vi.fn();
        render(<BattleSetup {...baseProps({ onSelectOpponent })} />);

        const rivals = screen.getByRole('radiogroup', { name: 'Select an opponent' });
        await userEvent.click(within(rivals).getByRole('radio', { name: /Foe o1/ }));
        expect(onSelectOpponent).toHaveBeenCalledWith(opponentKey('0xF00d', 'o1'));
    });

    it('offers no rival to pick when the roster is empty', () => {
        render(<BattleSetup {...baseProps({ sortedOpponents: [] })} />);
        expect(screen.queryByRole('radiogroup', { name: 'Select an opponent' })).toBeNull();
    });

    it('shows finding / empty states for the opponent roster', () => {
        const { rerender } = render(
            <BattleSetup {...baseProps({ opponentsLoading: true, sortedOpponents: [] })} />,
        );
        expect(screen.getAllByText('Finding challengers…').length).toBeGreaterThan(0);

        rerender(<BattleSetup {...baseProps({ sortedOpponents: [] })} />);
        expect(screen.getAllByText('No opponents available').length).toBeGreaterThan(0);
    });

    it('asks a signed-out player to sign in, and says a failed read failed, rather than that nobody is there', () => {
        const { rerender } = render(<BattleSetup {...baseProps({ signedIn: false, sortedOpponents: [] })} />);
        expect(screen.getAllByText('Sign in to see rivals').length).toBeGreaterThan(0);
        expect(screen.queryByText('No opponents available')).toBeNull();

        rerender(<BattleSetup {...baseProps({ opponentsFailed: true, sortedOpponents: [] })} />);
        expect(screen.getAllByText('Could not load rivals').length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: 'Refresh the rivals' })).toBeEnabled();
    });

    it('says when the chosen rival has left the list', () => {
        render(<BattleSetup {...baseProps({ selectedOpponentKey: opponentKey('0xF00d', 'gone') })} />);
        expect(screen.getByText('That rival is no longer open to a fight. Pick another.')).toBeInTheDocument();
    });

    it('shows resting fighters in the roster, greyed with their countdown, and says so on the sign', () => {
        const yasu = readyPet('9', 'Yasu').pet;
        render(
            <BattleSetup
                {...baseProps({
                    restingPets: [{ pet: yasu, label: '12m 30s' }],
                    fighterNote: 'Yasu is resting, ready in 12m 30s',
                })}
            />,
        );
        const roster = screen.getByRole('radiogroup', { name: 'Choose your fighter' });
        const resting = within(roster).getByRole('radio', { name: 'Yasu, level 3, resting, ready in 12m 30s' });
        expect(resting).toBeDisabled();
        expect(within(resting).getByText('12m 30s')).toBeInTheDocument();
        expect(within(roster).getByRole('radio', { name: /Alpha/ })).toBeEnabled();
        expect(screen.getAllByText('Yasu is resting, ready in 12m 30s').length).toBeGreaterThan(0);
    });

    it('stands each chosen pet at full health, as every fight starts', () => {
        render(<BattleSetup {...baseProps({ selectedFighter: readyPet('1', 'Alpha').pet, opponent: opp('o1') })} />);
        expect(screen.getAllByLabelText('Full health')).toHaveLength(2);
        expect(screen.getAllByText('100%')).toHaveLength(2);
    });

    it('offers a battle put away back, and keeps the rosters out from under a fight\'s scene', async () => {
        const onWatchBattle = vi.fn();
        const { rerender } = render(<BattleSetup {...baseProps({ inFlight: true, onWatchBattle })} />);
        expect(screen.getByRole('status')).toHaveTextContent('Your battle is still running.');
        await userEvent.click(screen.getByRole('button', { name: 'Watch it' }));
        expect(onWatchBattle).toHaveBeenCalledOnce();
        expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();

        rerender(<BattleSetup {...baseProps({ showRosters: false })} />);
        expect(screen.queryByRole('region', { name: 'Rosters' })).toBeNull();
    });

    it('renders the win chance from the estimate', () => {
        const { rerender } = render(<BattleSetup {...baseProps()} />);
        // The chance of this fight, not the pet's record, which the pet sheet calls its win rate.
        expect(screen.getByText('Win chance')).toBeInTheDocument();
        expect(screen.getByText('—')).toBeInTheDocument();

        rerender(
            <BattleSetup
                {...baseProps({
                    winEstimate: { isLoading: false, winProbability: 0.5, samples: 10 },
                })}
            />,
        );
        expect(screen.getByText('50%')).toBeInTheDocument();

        rerender(
            <BattleSetup
                {...baseProps({ winEstimate: { isLoading: true, winProbability: null, samples: null } })}
            />,
        );
        expect(screen.getByText('…')).toBeInTheDocument();
    });

    it('wires the battle and clear controls', async () => {
        const onBattle = vi.fn();
        const onClear = vi.fn();
        render(<BattleSetup {...baseProps({ onBattle, onClear })} />);

        await userEvent.click(screen.getByRole('button', { name: /Battle!/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
        expect(onBattle).toHaveBeenCalledOnce();
        expect(onClear).toHaveBeenCalledOnce();
    });
});
