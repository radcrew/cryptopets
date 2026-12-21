import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { DialogueTurn } from '@shared/core';

import BattleDialogue from '@components/pet/interactions/panels/battle/battle-dialogue';

const turn = (speaker: 'attacker' | 'defender', text: string): DialogueTurn =>
    ({ speaker, phase: 'taunt', text }) as unknown as DialogueTurn;

// Real timers: the typewriter runs at ~18ms/char + 450ms/turn, so a couple of
// short turns settle well within waitFor's window.

describe('BattleDialogue', () => {
    it('shows a thinking state while loading with no turns', () => {
        render(<BattleDialogue turns={[]} isLoading attackerName="Hero" defenderName="Villain" />);
        expect(screen.getByText('The fighters are talking…')).toBeInTheDocument();
    });

    it('renders nothing when there are no turns and not loading', () => {
        const { container } = render(
            <BattleDialogue turns={[]} isLoading={false} attackerName="Hero" defenderName="Villain" />,
        );
        expect(container).toBeEmptyDOMElement();
    });

    it('types out a single turn and fires onComplete once', async () => {
        const onComplete = vi.fn();
        render(
            <BattleDialogue
                turns={[turn('attacker', 'Hi')]}
                isLoading={false}
                attackerName="Hero"
                defenderName="Villain"
                onComplete={onComplete}
            />,
        );

        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1), { timeout: 3000 });
        expect(screen.getByText('Hi')).toBeInTheDocument();
        expect(screen.getByText('Hero')).toBeInTheDocument();
    });

    it('plays multiple turns and maps speaker names', async () => {
        render(
            <BattleDialogue
                turns={[turn('attacker', 'Hi'), turn('defender', 'Yo')]}
                isLoading={false}
                attackerName="Hero"
                defenderName="Villain"
            />,
        );

        await waitFor(() => expect(screen.getByText('Yo')).toBeInTheDocument(), { timeout: 3000 });
        expect(screen.getByText('Hi')).toBeInTheDocument();
        expect(screen.getByText('Hero')).toBeInTheDocument();
        expect(screen.getByText('Villain')).toBeInTheDocument();
    });

    it('renders newest turn first (top), not chronological order', async () => {
        const { container } = render(
            <BattleDialogue
                turns={[turn('attacker', 'Hi'), turn('defender', 'Yo')]}
                isLoading={false}
                attackerName="Hero"
                defenderName="Villain"
            />,
        );

        // 'Yo' (spoken second) should render above 'Hi' (spoken first) once both are done.
        await waitFor(() => expect(screen.getByText('Yo')).toBeInTheDocument(), { timeout: 3000 });
        const lines = Array.from(container.querySelectorAll('.text')).map((el) => el.textContent);
        expect(lines).toEqual(['Yo', 'Hi']);
    });

    it('announces each line once it is typed, not every character as it types', async () => {
        const { container } = render(
            <BattleDialogue
                turns={[turn('attacker', 'Hi'), turn('defender', 'Yo')]}
                isLoading={false}
                attackerName="Hero"
                defenderName="Villain"
            />,
        );

        // The typed lines are not a live region: they change every few milliseconds.
        expect(container.querySelector('.battle-dialogue')).not.toHaveAttribute('aria-live');
        const announcer = container.querySelector('[aria-live="polite"]');
        expect(announcer).toHaveTextContent('');

        await waitFor(() => expect(announcer).toHaveTextContent('Hero: Hi'), { timeout: 3000 });
        await waitFor(() => expect(announcer).toHaveTextContent('Villain: Yo'), { timeout: 3000 });
    });

    it('does not fire onComplete while the stream is still loading', async () => {
        const onComplete = vi.fn();
        render(
            <BattleDialogue
                turns={[turn('attacker', 'Hi')]}
                isLoading
                attackerName="Hero"
                defenderName="Villain"
                onComplete={onComplete}
            />,
        );

        // Wait for the line to finish typing, then assert onComplete stayed silent.
        await waitFor(() => expect(screen.getByText('Hi')).toBeInTheDocument(), { timeout: 3000 });
        expect(onComplete).not.toHaveBeenCalled();
    });
});
