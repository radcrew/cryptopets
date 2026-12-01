import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// jsdom has no Web Audio, so the synth is replaced by a spy: these tests are about when a
// sound is asked for, not what it sounds like.
const play = vi.fn();
vi.mock('@contexts/sound/synth', () => ({ createSynth: () => ({ play }) }));
// Nor is the ambience heard: these tests check which place it is asked to sound, and when.
const ambience = { set: vi.fn(), wake: vi.fn() };
vi.mock('@contexts/sound/ambience', () => ({ createAmbience: () => ambience }));

import { SoundProvider, useSound } from '@contexts/sound';

const MuteSwitch = () => {
    const { muted, toggleMuted } = useSound();
    return (
        <button type="button" aria-pressed={!muted} onClick={toggleMuted}>
            Sound
        </button>
    );
};

/** Stands the player somewhere, and lands a critical hit, through the context. */
const Stage = () => {
    const { setPlace, play: cue } = useSound();
    return (
        <>
            <button type="button" onClick={() => setPlace('arena')}>
                To the arena
            </button>
            <button type="button" onClick={() => cue('crit')}>
                Strike
            </button>
        </>
    );
};

const renderWithSound = () =>
    render(
        <SoundProvider>
            <MuteSwitch />
            <Stage />
            <button type="button">Train</button>
            <button type="button" disabled>
                Breed
            </button>
        </SoundProvider>,
    );

const vibrate = vi.fn();

beforeEach(() => {
    localStorage.clear();
    play.mockClear();
    ambience.set.mockClear();
    ambience.wake.mockClear();
    vibrate.mockClear();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
});

describe('SoundProvider', () => {
    it('is silent and muted outside the provider, so components still render in isolation', () => {
        render(<MuteSwitch />);
        expect(screen.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('taps when an enabled button is clicked', async () => {
        renderWithSound();
        await userEvent.click(screen.getByRole('button', { name: 'Train' }));
        expect(play).toHaveBeenCalledWith('tap');
    });

    it('stays quiet for a disabled button', async () => {
        renderWithSound();
        await userEvent.click(screen.getByRole('button', { name: 'Breed' }));
        expect(play).not.toHaveBeenCalled();
    });

    it('plays nothing once muted, and remembers the choice across a remount', async () => {
        const { unmount } = renderWithSound();
        await userEvent.click(screen.getByRole('button', { name: 'Sound' }));
        expect(screen.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'false');
        unmount();

        renderWithSound();
        play.mockClear();
        await userEvent.click(screen.getByRole('button', { name: 'Train' }));
        expect(screen.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'false');
        expect(play).not.toHaveBeenCalled();
    });

    it("sounds the player's place while sound is on, and nothing once muted", async () => {
        renderWithSound();
        await userEvent.click(screen.getByRole('button', { name: 'To the arena' }));
        expect(ambience.set).toHaveBeenLastCalledWith('arena');
        // The tap that moved there is also what lets audio start.
        expect(ambience.wake).toHaveBeenCalled();

        await userEvent.click(screen.getByRole('button', { name: 'Sound' }));
        expect(ambience.set).toHaveBeenLastCalledWith(null);
    });

    it('goes quiet while the tab is out of view, and returns with it', async () => {
        renderWithSound();
        await userEvent.click(screen.getByRole('button', { name: 'To the arena' }));
        const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        try {
            act(() => {
                document.dispatchEvent(new Event('visibilitychange'));
            });
            expect(ambience.set).toHaveBeenLastCalledWith(null);

            visibility.mockReturnValue('visible');
            act(() => {
                document.dispatchEvent(new Event('visibilitychange'));
            });
            expect(ambience.set).toHaveBeenLastCalledWith('arena');
        } finally {
            visibility.mockRestore();
        }
    });

    it('buzzes a phone for a blow that lands, but not for a tap, and not once muted', async () => {
        renderWithSound();
        await userEvent.click(screen.getByRole('button', { name: 'Strike' }));
        expect(vibrate).toHaveBeenCalledTimes(1);
        expect(vibrate).toHaveBeenCalledWith([25, 30, 45]);

        await userEvent.click(screen.getByRole('button', { name: 'Sound' }));
        vibrate.mockClear();
        await userEvent.click(screen.getByRole('button', { name: 'Strike' }));
        expect(vibrate).not.toHaveBeenCalled();
    });
});
