// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { IMPACT_MS, type DuelShow, type Side } from '@components/game/battle-stage/choreography';
import type { DuelStage, StagePet } from '@components/game/battle-stage/duel-stage';
import { useDuelStage, type StagedDuelStrike } from '@components/game/battle-stage/useDuelStage';

// Phaser needs WebGL, which the test browser does not have: the stage is a stand-in.
const duelStage = vi.hoisted(() => ({ createDuelStage: vi.fn() }));
vi.mock('@components/game/battle-stage/duel-stage', () => duelStage);

const pets: Record<Side, StagePet> = {
    fighter: { key: 'evm-1', art: null, emoji: '🦊' },
    enemy: { key: 'evm-2', art: null, emoji: '🐉' },
};

const show: DuelShow = {
    attacker: 'fighter',
    victim: 'enemy',
    style: 'physical',
    landed: true,
    freezeMs: 0,
    shake: 0,
    zoom: 1,
    sparks: 22,
    palette: [0xffd27a],
    heal: false,
    fury: false,
    rebirth: false,
};

const fakeStage = (): DuelStage => ({ place: vi.fn(), strike: vi.fn(), destroy: vi.fn() });

/** The arena, the stage's host and each pet's placeholder, as the page lays them out. */
const layout = () => {
    const arena = document.createElement('div');
    const host = document.createElement('div');
    const spots = { fighter: document.createElement('span'), enemy: document.createElement('span') };
    arena.append(spots.fighter, spots.enemy, host);
    document.body.append(arena);
    return { arena: { current: arena }, host: { current: host }, find: (side: Side) => spots[side] };
};

const stillMedia = (still: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: still && query.includes('reduce'), media: query }));

beforeEach(() => {
    duelStage.createDuelStage.mockReset();
    document.body.innerHTML = '';
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('useDuelStage', () => {
    it('plays the fight on the page where WebGL is missing, landing each blow on the impact', () => {
        vi.useFakeTimers();
        const { arena, host, find } = layout();
        const strike: StagedDuelStrike = { id: 1, show };
        const { result } = renderHook(() => useDuelStage(arena, host, pets, strike, find));

        expect(duelStage.createDuelStage).not.toHaveBeenCalled();
        expect(result.current).toEqual({ landed: null, live: false });
        act(() => {
            vi.advanceTimersByTime(IMPACT_MS);
        });
        expect(result.current.landed).toBe(1);
    });

    it('starts the stage with both pets, stands them on their placeholders, and hands it each strike', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        duelStage.createDuelStage.mockResolvedValue(stage);
        const { arena, host, find } = layout();
        const { result, rerender, unmount } = renderHook(
            ({ strike }: { strike: StagedDuelStrike | null }) => useDuelStage(arena, host, pets, strike, find),
            { initialProps: { strike: null } },
        );

        await waitFor(() => expect(result.current.live).toBe(true));
        expect(duelStage.createDuelStage).toHaveBeenCalledWith(host.current, pets);
        expect(stage.place).toHaveBeenCalledWith({
            fighter: expect.objectContaining({ size: expect.any(Number) }),
            enemy: expect.objectContaining({ size: expect.any(Number) }),
        });

        rerender({ strike: { id: 7, show } });
        expect(stage.strike).toHaveBeenCalledWith(show);
        await waitFor(() => expect(result.current.landed).toBe(7));

        unmount();
        expect(stage.destroy).toHaveBeenCalledOnce();
    });

    it('keeps the page drawing the pets when the stage cannot start', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        duelStage.createDuelStage.mockResolvedValue(null);
        const { arena, host, find } = layout();
        const { result } = renderHook(() => useDuelStage(arena, host, pets, null, find));

        await waitFor(() => expect(duelStage.createDuelStage).toHaveBeenCalledOnce());
        await act(async () => {});
        expect(result.current.live).toBe(false);
    });

    it('waits for both pets before starting the stage', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        duelStage.createDuelStage.mockResolvedValue(fakeStage());
        const { arena, host, find } = layout();
        renderHook(() => useDuelStage(arena, host, null, null, find));
        await act(async () => {});
        expect(duelStage.createDuelStage).not.toHaveBeenCalled();
    });

    it('starts no stage under reduced motion, and lands each blow at once', () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        stillMedia(true);
        const { arena, host, find } = layout();
        const { result } = renderHook(() => useDuelStage(arena, host, pets, { id: 3, show }, find));

        expect(duelStage.createDuelStage).not.toHaveBeenCalled();
        expect(result.current.landed).toBe(3);
    });
});
