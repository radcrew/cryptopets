// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import SideSwitch from '@components/ui/side-switch';

const OPTIONS = [
    { id: 'squad', label: 'Your squad' },
    { id: 'rival', label: 'Rival team' },
] as const;

describe('SideSwitch', () => {
    it('is a labelled radio group that starts on its first half', () => {
        render(<SideSwitch name="arena-side" label="Arena side" options={OPTIONS} />);
        expect(screen.getByRole('radiogroup', { name: 'Arena side' })).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: 'Your squad' })).toBeChecked();
        expect(screen.getByRole('radio', { name: 'Rival team' })).not.toBeChecked();
    });

    it('keeps the choice in the radios themselves, where the stylesheet reads it', async () => {
        render(<SideSwitch name="arena-side" label="Arena side" options={OPTIONS} />);
        await userEvent.click(screen.getByRole('radio', { name: 'Rival team' }));
        const rival = screen.getByRole('radio', { name: 'Rival team' });
        expect(rival).toBeChecked();
        expect(rival).toHaveAttribute('value', 'rival');
        expect(screen.getByRole('radio', { name: 'Your squad' })).not.toBeChecked();
    });
});
