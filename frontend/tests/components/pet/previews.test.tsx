// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Pet } from '@shared/core';

vi.mock('@shared/core', () => ({
    getGeneration: () => 1,
    getRarityColor: () => '#7dd6ff',
}));
vi.mock('@components/pet/pet-art', () => ({ default: () => <span>art</span> }));
vi.mock('@components/game/coming-soon', () => ({
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import CompanionPreview from '@components/pet/companion-preview';
import StoryPreview from '@components/pet/story-preview';

const pet = { id: '2', name: 'Sparring', level: 5, rarity: 3, dna: 1n } as unknown as Pet;

describe.each([
    ['StoryPreview', StoryPreview, "Sparring's story", 'Close the story'],
    ['CompanionPreview', CompanionPreview, 'Talk with Sparring', 'Close'],
] as const)('%s', (_, Preview, dialogName, closeName) => {
    it('opens on its close key, keeps Tab inside, and closes on Escape', async () => {
        const onClose = vi.fn();
        render(<Preview pet={pet} onClose={onClose} />);
        const dialog = screen.getByRole('dialog', { name: dialogName });
        expect(screen.getByRole('button', { name: closeName })).toHaveFocus();

        for (let i = 0; i < 4; i++) {
            await userEvent.tab();
            expect(dialog).toContainElement(document.activeElement as HTMLElement);
        }

        await userEvent.keyboard('{Escape}');
        expect(onClose).toHaveBeenCalled();
    });

    it('gives focus back to the key that opened it when it closes', () => {
        const opener = document.createElement('button');
        document.body.appendChild(opener);
        opener.focus();
        const { unmount } = render(<Preview pet={pet} onClose={() => undefined} />);
        expect(opener).not.toHaveFocus();
        unmount();
        expect(opener).toHaveFocus();
        opener.remove();
    });
});
