import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { battleStats, getPetAvatar, type DialogueTurn, type OpponentPet, type Pet } from '@shared/core';

// Trained points and Bond come from the backend, which the overlay's tests do not run: each pet
// reads as having trained nothing.
vi.mock('@shared/core', async () => ({
    ...(await vi.importActual<object>('@shared/core')),
    usePetGrowth: () => ({ growth: null, isLoading: false }),
}));

vi.mock('@components/pet/interactions/panels/battle/battle-dialogue', () => ({
    default: ({ turns }: { turns: DialogueTurn[] }) => (
        <div data-testid="dialogue">{turns.length}</div>
    ),
}));

// The Phaser stage needs WebGL, which the test browser does not have.
const stageModule = vi.hoisted(() => ({ createBattleStage: vi.fn(async (..._args: unknown[]) => null) }));
vi.mock('@components/game/battle-stage/stage', () => stageModule);
// Which way each picture faces, as a marker with no text of its own.
vi.mock('@components/pet/pet-art', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    default: ({ pet, mirror }: { pet: { name: string }; mirror?: boolean }) => (
        <i data-art={pet.name} data-mirror={String(Boolean(mirror))} />
    ),
}));

import BattleOverlay, {
    FighterPlate,
    type BattleOverlayProps,
} from '@components/pet/interactions/panels/battle/parts/battle-overlay';

const opponent = {
    name: 'Rival', level: 5, rarity: 2, dna: 1n, winCount: 3, lossCount: 2, speciesId: 4,
} as unknown as OpponentPet;
const fighter = {
    id: '1', chain: 'evm', name: 'Hero', dna: 12345n, level: 8, rarity: 3,
    winCount: 4, lossCount: 1, readyAt: 0, speciesId: 2,
} as Pet;

/** Your fighter's first strike: 37 damage to the rival. */
const strike = () => ({
    id: 1,
    victim: 'enemy' as const,
    damage: '37',
    crit: false,
    magic: false,
    label: null,
    entry: {
        round: 1,
        attacker: 1 as const,
        isMagic: false,
        crit: false,
        damage: 37n,
        heal: 0n,
        elementMult: 100,
        furyTriggered: false,
        rebirthTriggered: false,
        hp1After: 100n,
        hp2After: 63n,
    },
});

const baseProps = (over: Partial<BattleOverlayProps> = {}): BattleOverlayProps => ({
    open: true,
    showResult: true,
    battleOutcome: { result: 'victory', leveledUp: false },
    opponent,
    resultTurns: [],
    dialogueLoading: false,
    resultAttackerName: 'Hero',
    resultDefenderName: 'Villain',
    onDone: vi.fn(),
    onBack: vi.fn(),
    preResultTitle: 'Battle Starting',
    preResultStatus: null,
    tauntsLoading: false,
    tauntsTurns: [],
    onTauntsComplete: vi.fn(),
    fighterName: 'Hero',
    opponentName: 'Rival',
    ...over,
});

describe('BattleOverlay', () => {
    it('renders nothing when closed', () => {
        const { container } = render(<BattleOverlay {...baseProps({ open: false })} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('turns your fighter in the arena to face the rival from the first frame', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, fighter, liveLog: [] })} />);
        // Pets are painted facing left: the page's own pictures, shown until the stage takes over,
        // face each other as the stage will draw them.
        expect(document.querySelector(`[data-art="${fighter.name}"]`)?.getAttribute('data-mirror')).toBe('true');
        expect(document.querySelector(`[data-art="${opponent.name}"]`)?.getAttribute('data-mirror')).toBe('false');
    });

    it('shows the pre-result phase with taunts and status', () => {
        render(
            <BattleOverlay
                {...baseProps({
                    showResult: false,
                    preResultStatus: 'Awaiting signature',
                    tauntsTurns: [{} as DialogueTurn],
                })}
            />,
        );

        expect(screen.getByText(/Battle Starting/)).toBeInTheDocument();
        expect(screen.getByText('Awaiting signature')).toBeInTheDocument();
        expect(screen.getByTestId('dialogue')).toHaveTextContent('1');
    });

    it('shows a pending resolving state with no actions', () => {
        render(<BattleOverlay {...baseProps({ battleOutcome: null })} />);

        expect(screen.getByText('Resolving…')).toBeInTheDocument();
        expect(screen.getByText('Checking battle outcome…')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Leave/ })).not.toBeInTheDocument();
    });

    it('renders a victory with the opponent line', () => {
        render(<BattleOverlay {...baseProps()} />);

        expect(screen.getByText('VICTORY!')).toBeInTheDocument();
        expect(screen.getByText('Your pet won the battle!')).toBeInTheDocument();
        expect(screen.getByText('vs Rival (Lv.5)')).toBeInTheDocument();
    });

    it('notes a level-up in the victory message', () => {
        render(<BattleOverlay {...baseProps({ battleOutcome: { result: 'victory', leveledUp: true } })} />);
        expect(screen.getByText('Your pet won and leveled up!')).toBeInTheDocument();
    });

    it('renders a defeat result', () => {
        render(<BattleOverlay {...baseProps({ battleOutcome: { result: 'defeat', leveledUp: false } })} />);

        expect(screen.getByText('DEFEATED')).toBeInTheDocument();
        expect(screen.getByText('Lost to Rival (Lv.5)')).toBeInTheDocument();
    });

    it('stands both pets on the arena for the result: yours cheering after a win and crying after a loss, the rival the other way', () => {
        const poses = (container: HTMLElement) => [...container.querySelectorAll('[data-pose]')].map((el) => el.getAttribute('data-pose'));
        const { container, rerender } = render(<BattleOverlay {...baseProps({ fighter })} />);
        expect(poses(container)).toEqual(['victory', 'defeated']);

        rerender(<BattleOverlay {...baseProps({ fighter, battleOutcome: { result: 'defeat', leveledUp: false } })} />);
        expect(poses(container)).toEqual(['defeated', 'victory']);

        // Not before the result is known.
        rerender(<BattleOverlay {...baseProps({ fighter, battleOutcome: null })} />);
        expect(poses(container)).toEqual([]);
    });

    it('shows what the fight paid: the XP, a level up and the item it dropped', () => {
        const drop = { itemType: '7', key: 'ember_blade', category: 'equipment', slot: 0, rarity: 3, effect: null, name: 'Ember Blade', description: '' };
        render(<BattleOverlay {...baseProps({ battleOutcome: { result: 'victory', leveledUp: true }, xpAwarded: 42, drop: drop as never })} />);
        const rewards = screen.getByRole('list', { name: 'Rewards' });
        expect(rewards).toHaveTextContent('+42 XP');
        expect(rewards).toHaveTextContent('Level up!');
        expect(rewards).toHaveTextContent('Ember Blade');
    });

    it('lets Leave work at once, while the fighters are still talking', () => {
        render(<BattleOverlay {...baseProps({ dialogueLoading: true })} />);

        expect(screen.getByRole('button', { name: /Leave/ })).toBeEnabled();
    });

    it('offers a new fight beside Leave, which keeps the player in the arena', async () => {
        const onNewFight = vi.fn();
        render(<BattleOverlay {...baseProps({ onNewFight })} />);

        await userEvent.click(screen.getByRole('button', { name: /New fight/ }));
        expect(onNewFight).toHaveBeenCalledOnce();
    });

    it("names the fighting scene's key for what it does", async () => {
        const onBack = vi.fn();
        const { rerender } = render(<BattleOverlay {...baseProps({ showResult: false, onBack, exitKey: 'cancel' })} />);
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();

        rerender(<BattleOverlay {...baseProps({ showResult: false, onBack, exitKey: 'close', preResultTitle: 'Fight stopped' })} />);
        expect(screen.getByText(/Fight stopped/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onBack).toHaveBeenCalledOnce();

        rerender(<BattleOverlay {...baseProps({ showResult: false, onBack, exitKey: 'skip', preResultTitle: 'Replay' })} />);
        await userEvent.click(screen.getByRole('button', { name: 'Skip to result' }));
        expect(onBack).toHaveBeenCalledTimes(2);
    });

    it('says there is no banter once the taunts came back empty, rather than waiting all fight', () => {
        const { rerender } = render(<BattleOverlay {...baseProps({ showResult: false })} />);
        expect(screen.getByText('Waiting for the first taunt…')).toBeInTheDocument();

        rerender(<BattleOverlay {...baseProps({ showResult: false, noBanter: true })} />);
        expect(screen.getByText('No banter this time.')).toBeInTheDocument();
    });

    it('starts both plates at full health until the fight moves them', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, fighter })} />);
        expect(screen.getAllByText('100% HP')).toHaveLength(2);
    });

    it('wires the done action callback', async () => {
        const onDone = vi.fn();
        render(<BattleOverlay {...baseProps({ onDone })} />);

        await userEvent.click(screen.getByRole('button', { name: /Leave/ }));
        expect(onDone).toHaveBeenCalledOnce();
    });

    it('shows a back button in the fighting scene and wires it, but not in the result scene', async () => {
        const onBack = vi.fn();
        const { rerender } = render(<BattleOverlay {...baseProps({ showResult: false, onBack })} />);

        await userEvent.click(screen.getByRole('button', { name: /Back/ }));
        expect(onBack).toHaveBeenCalledOnce();

        rerender(<BattleOverlay {...baseProps({ showResult: true, onBack })} />);
        expect(screen.queryByRole('button', { name: /Back/ })).not.toBeInTheDocument();
    });

    it('renders the result dialogue while it is loading', () => {
        render(<BattleOverlay {...baseProps({ dialogueLoading: true })} />);
        expect(screen.getByTestId('dialogue')).toBeInTheDocument();
    });

    it('puts the banter panel in a labeled rail, separate from the mechanical log', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, liveLog: [{ text: 'Round 1 — Hero strikes Villain for 10 dmg', isFighter: true }] })} />);

        expect(screen.getByLabelText('Pet banter')).toBeInTheDocument();
        expect(screen.getByText('Round 1 — Hero strikes Villain for 10 dmg')).toBeInTheDocument();
    });

    it('shows the mechanical log during the fight with a waiting placeholder when liveLog is null (no live-replay feature)', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, liveLog: null })} />);
        expect(screen.getByText('Battle Log')).toBeInTheDocument();
        expect(screen.getByText(/first blow hasn.t landed yet/)).toBeInTheDocument();
    });

    it('shows a waiting placeholder when liveLog is an empty array', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, liveLog: [] })} />);
        expect(screen.getByText('Battle Log')).toBeInTheDocument();
        expect(screen.getByText(/first blow hasn.t landed yet/)).toBeInTheDocument();
    });

    it('leaves the log off the result, which gives its room to the pets and what they won', () => {
        render(<BattleOverlay {...baseProps({ liveLog: [{ text: 'Round 1 — Hero strikes Villain for 10 dmg', isFighter: true }] })} />);
        expect(screen.queryByText('Battle Log')).toBeNull();
    });

    it('starts the Phaser stage as the arena opens with both pets, where WebGL exists', async () => {
        stageModule.createBattleStage.mockClear();
        render(<BattleOverlay {...baseProps({ showResult: false, fighter, liveLog: [] })} />);
        await act(async () => {});
        expect(stageModule.createBattleStage).not.toHaveBeenCalled();

        vi.stubGlobal('WebGLRenderingContext', class {});
        // The stage asks the browser for a WebGL context before it starts, and jsdom has none.
        const getContext = vi
            .spyOn(HTMLCanvasElement.prototype, 'getContext')
            .mockReturnValue({ getExtension: () => null } as never);
        try {
            render(<BattleOverlay {...baseProps({ showResult: false, fighter, liveLog: [] })} />);
            await vi.waitFor(() => expect(stageModule.createBattleStage).toHaveBeenCalledOnce());
            const cast = stageModule.createBattleStage.mock.calls[0][1] as { key: string; emoji: string }[];
            expect(cast).toEqual([
                expect.objectContaining({ key: 'fighter', emoji: getPetAvatar(fighter.dna), team: 0 }),
                expect.objectContaining({ key: 'enemy', emoji: getPetAvatar(opponent.dna), team: 1 }),
            ]);
        } finally {
            getContext.mockRestore();
            vi.unstubAllGlobals();
        }
    });

    it('shows each fighter\'s DNA-derived combat stats in the top HP bar', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, fighter })} />);

        // An EVM pet's by the Attributes 2.0 rules, a pet with no chain by the older ones.
        const fighterAttrs = battleStats(fighter);
        const opponentAttrs = battleStats(opponent);
        // Each chip is named by its title; its icon is decoration, so the text is the number.
        const attack = screen.getAllByTitle('Attack').map((chip) => chip.textContent);
        const intelligence = screen.getAllByTitle('Intelligence').map((chip) => chip.textContent);
        expect(attack).toContain(String(fighterAttrs.atk));
        expect(attack).toContain(String(opponentAttrs.atk));
        expect(intelligence).toContain(String(fighterAttrs.int));
        expect(intelligence).toContain(String(opponentAttrs.int));
    });

    it('shows each fighter\'s rarity, level, skill archetype, and record', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, fighter })} />);

        expect(screen.getByText('Rare')).toBeInTheDocument();
        expect(screen.getByText(/Lv\.8/)).toBeInTheDocument();
        expect(screen.getByText(/Swift/)).toBeInTheDocument();
        expect(screen.getByText(/4W-1L/)).toBeInTheDocument();

        expect(screen.getByText('Uncommon')).toBeInTheDocument();
        expect(screen.getByText(/Lv\.5/)).toBeInTheDocument();
        expect(screen.getByText(/Fury/)).toBeInTheDocument();
        expect(screen.getByText(/3W-2L/)).toBeInTheDocument();
    });

    it('shows the mechanical log during the fighting phase too', () => {
        render(
            <BattleOverlay
                {...baseProps({
                    showResult: false,
                    liveLog: [{ text: 'Round 1 — Villain strikes Hero for 8 dmg', isFighter: false }],
                })}
            />,
        );
        expect(screen.getByText('Round 1 — Villain strikes Hero for 8 dmg')).toBeInTheDocument();
    });

    it('shows health as a share of the starting HP, which is what the live figure is', () => {
        render(<BattleOverlay {...baseProps({ showResult: false, liveHp1Percent: 100, liveHp2Percent: 63 })} />);
        expect(screen.getByText('63% HP')).toBeInTheDocument();
        expect(screen.queryByText('63 HP')).toBeNull();
    });

    it('is a modal dialog: it takes focus, keeps Tab inside, and treats Escape as Back', async () => {
        // It was a full-screen live region: focus stayed behind it, Tab reached the setup
        // controls, and Escape did nothing.
        const user = userEvent.setup();
        const onBack = vi.fn();
        render(
            <>
                <button type="button">Start Battle</button>
                <BattleOverlay {...baseProps({ showResult: false, onBack, preResultStatus: 'Awaiting signature' })} />
            </>,
        );
        const scene = screen.getByRole('dialog', { name: 'Battle' });
        expect(scene).toHaveAttribute('aria-modal', 'true');
        expect(scene).toHaveFocus();
        // Only the status line is announced, not everything the scene redraws.
        expect(scene).not.toHaveAttribute('aria-live');
        expect(screen.getByRole('status')).toHaveTextContent('Awaiting signature');

        await user.tab();
        await user.tab();
        await user.tab();
        expect(scene).toContainElement(document.activeElement as HTMLElement);
        expect(screen.getByRole('button', { name: 'Start Battle' })).not.toHaveFocus();

        await user.keyboard('{Escape}');
        expect(onBack).toHaveBeenCalledOnce();
    });

    it('treats Escape on the result as Leave, once the result is known', async () => {
        const user = userEvent.setup();
        const onDone = vi.fn();
        const { rerender } = render(<BattleOverlay {...baseProps({ onDone, battleOutcome: null })} />);
        expect(screen.getByRole('dialog', { name: 'Battle result' })).toHaveFocus();

        await user.keyboard('{Escape}');
        expect(onDone).not.toHaveBeenCalled();

        // Known, with the fighters' lines still on their way: Escape leaves at once.
        rerender(<BattleOverlay {...baseProps({ onDone, dialogueLoading: true })} />);
        await user.keyboard('{Escape}');
        expect(onDone).toHaveBeenCalledOnce();
    });

    it("reads a knocked-out pet's HP as K.O. on its plate, and greys the plate", () => {
        const { container, rerender } = render(<FighterPlate side="isEnemy" name="Rival" hp={40} pet={null} attrs={null} />);
        expect(screen.getByText('40% HP')).toBeInTheDocument();
        expect(container.firstElementChild).not.toHaveClass('plateOut');

        rerender(<FighterPlate side="isEnemy" name="Rival" hp={0} pet={null} attrs={null} />);
        expect(screen.getByText('K.O.')).toBeInTheDocument();
        expect(screen.queryByText('0% HP')).toBeNull();
        expect(container.firstElementChild).toHaveClass('plateOut');
    });

    it("tips the page's own picture of a knocked-out pet over and tags it, once the blow lands", () => {
        vi.useFakeTimers();
        try {
            const finish = { ...strike(), entry: { ...strike().entry, hp2After: 0n } };
            render(<BattleOverlay {...baseProps({ showResult: false, fighter, liveLog: [], liveStrike: finish })} />);
            // The arena's picture, not the plate's portrait of the same pet.
            const rival = () => document.querySelector(`[class*="sceneAvatar"] > [data-art="${opponent.name}"]`)!.parentElement!;
            // The blow is on its way: the rival still stands.
            expect(rival()).not.toHaveClass('sceneAvatarOut');
            expect(screen.queryByText('K.O.', { selector: '[class*="sceneKo"]' })).toBeNull();

            act(() => {
                vi.advanceTimersByTime(260);
            });
            expect(rival()).toHaveClass('sceneAvatarOut');
            expect(screen.getByText('K.O.', { selector: '[class*="sceneKo"]' })).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it("pops a strike's damage when the blow lands, not as the attacker sets off", () => {
        vi.useFakeTimers();
        try {
            render(<BattleOverlay {...baseProps({ showResult: false, liveStrike: strike() })} />);
            expect(screen.queryByText('37')).toBeNull();

            act(() => {
                vi.advanceTimersByTime(260);
            });
            expect(screen.getByText('37')).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });
});
