// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import PetTray, { PetTraySlot, TrayList } from '@components/layout/pet-tray';

const Tray = () => (
    <PetTray label="Your roster">
        <TrayList title="Pick your fighter">
            <button type="button">Yasu</button>
        </TrayList>
    </PetTray>
);

describe('PetTray', () => {
    it("stands in the shell's tray slot, wherever the page writes it", () => {
        const slot = document.createElement('div');
        document.body.append(slot);
        render(
            <PetTraySlot.Provider value={slot}>
                <main>
                    <Tray />
                </main>
            </PetTraySlot.Provider>,
        );
        const tray = within(slot).getByRole('region', { name: 'Your roster' });
        expect(tray).toHaveTextContent('Pick your fighter');
        expect(within(tray).getByRole('button', { name: 'Yasu' })).toBeInTheDocument();
        expect(screen.getByRole('main')).toBeEmptyDOMElement();
        slot.remove();
    });

    it('stays where it is written outside the shell, so a panel renders on its own', () => {
        const { container } = render(<Tray />);
        expect(container.querySelector('section')).toHaveAccessibleName('Your roster');
        expect(screen.getByRole('button', { name: 'Yasu' })).toBeInTheDocument();
    });
});
