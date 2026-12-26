import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import ChatLauncher, { HUD_MESSAGES_SLOT } from '@components/chat/chat-launcher';

/** A window that is, or is not, a phone's width. */
const stubPhone = (phone: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: phone,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    }));

/** The HUD's slot, as the shell draws it before the launcher. */
const hudSlot = () => {
    const slot = document.createElement('span');
    slot.id = HUD_MESSAGES_SLOT;
    document.body.appendChild(slot);
    return slot;
};

afterEach(() => {
    vi.unstubAllGlobals();
    document.getElementById(HUD_MESSAGES_SLOT)?.remove();
});

describe('ChatLauncher', () => {
    // The regression this guards: on a phone the key stood above the dock and the pets tray,
    // where it covered a page's own keys, such as the duel's Clear.
    it('stands its key in the HUD on a phone', () => {
        stubPhone(true);
        const slot = hudSlot();
        render(<ChatLauncher />);
        expect(slot.contains(screen.getByRole('button', { name: 'Open messages' }))).toBe(true);
    });

    it('keeps its key in the corner on a wider window', () => {
        stubPhone(false);
        const slot = hudSlot();
        render(<ChatLauncher />);
        expect(slot.contains(screen.getByRole('button', { name: 'Open messages' }))).toBe(false);
    });
});
