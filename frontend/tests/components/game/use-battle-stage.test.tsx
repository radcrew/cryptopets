// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { IMPACT_MS, type StrikeShow } from '@components/game/battle-stage/choreography';
import type { BattleStage, StagePet } from '@components/game/battle-stage/stage';
import { useBattleStage, type StagedStrike } from '@components/game/battle-stage/useBattleStage';

// Phaser needs WebGL, which the test browser does not have: the stage is a stand-in.
const stageModule = vi.hoisted(() => ({ createBattleStage: vi.fn() }));
vi.mock('@components/game/battle-stage/stage', () => stageModule);

const cast: StagePet[] = [
    { key: 'fighter', art: null, emoji: '🦊', team: 0 },
    { key: 'enemy', art: null, emoji: '🐉', team: 1 },
];

const show: StrikeShow = {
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

const strikeOf = (id: number): StagedStrike => ({ id, attacker: 'fighter', victim: 'enemy', show });

const fakeStage = (): BattleStage => ({
    place: vi.fn(),
    strike: vi.fn(),
    setDown: vi.fn(),
    setCheer: vi.fn(),
    destroy: vi.fn(),
});

/** The frame, the stage's host and each pet's placeholder, as the page lays them out. */
const layout = () => {
    const frame = document.createElement('div');
    const host = document.createElement('div');
    const spots: Record<string, HTMLElement> = { fighter: document.createElement('span'), enemy: document.createElement('span') };
    frame.append(spots.fighter, spots.enemy, host);
    document.body.append(frame);
    return { frame, host, find: (key: string) => spots[key] ?? null };
};

beforeEach(() => {
    stageModule.createBattleStage.mockReset();
    document.body.innerHTML = '';
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('useBattleStage', () => {
    it('plays the fight on the page where WebGL is missing, landing each blow on the impact', () => {
        vi.useFakeTimers();
        const { frame, host, find } = layout();
        const { result } = renderHook(() => useBattleStage(frame, host, cast, strikeOf(1), find));

        expect(stageModule.createBattleStage).not.toHaveBeenCalled();
        expect(result.current).toEqual({ landed: null, live: false });
        act(() => {
            vi.advanceTimersByTime(IMPACT_MS);
        });
        expect(result.current.landed).toBe(1);
    });

    it('starts the stage with the cast, stands each pet on its placeholder, and hands it each strike', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        const { result, rerender, unmount } = renderHook(
            ({ strike }: { strike: StagedStrike | null }) => useBattleStage(frame, host, cast, strike, find),
            { initialProps: { strike: null } },
        );

        await waitFor(() => expect(result.current.live).toBe(true));
        // With the rig kit that brings each pet's picture to life.
        expect(stageModule.createBattleStage).toHaveBeenCalledWith(host, cast, expect.objectContaining({ make: expect.any(Function) }));
        expect(stage.place).toHaveBeenCalledWith({
            fighter: expect.objectContaining({ size: expect.any(Number) }),
            enemy: expect.objectContaining({ size: expect.any(Number) }),
        });

        rerender({ strike: strikeOf(7) });
        expect(stage.strike).toHaveBeenCalledWith('fighter', 'enemy', show);
        await waitFor(() => expect(result.current.landed).toBe(7));

        unmount();
        expect(stage.destroy).toHaveBeenCalledOnce();
    });

    it('lays a knocked-out pet down after the blow lands, and stands it up again on a replay', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        const { result, rerender } = renderHook(
            ({ strike, down }: { strike: StagedStrike | null; down: Set<string> }) =>
                useBattleStage(frame, host, cast, strike, find, { down }),
            { initialProps: { strike: null as StagedStrike | null, down: new Set<string>() } },
        );
        await waitFor(() => expect(result.current.live).toBe(true));

        // The strike that puts the enemy out: it falls once the blow has landed, not as it starts.
        rerender({ strike: strikeOf(2), down: new Set(['enemy']) });
        expect(stage.setDown).toHaveBeenCalledWith('enemy', true, IMPACT_MS + show.freezeMs + 120);
        expect(stage.setDown).toHaveBeenCalledWith('fighter', false, 0);

        // A replay from the start: everyone stands at once.
        rerender({ strike: null, down: new Set<string>() });
        expect(stage.setDown).toHaveBeenLastCalledWith('enemy', false, 0);
    });

    it('sets the winner cheering once the loser has fallen, and stops it on a replay', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        const none = { down: new Set<string>(), cheering: new Set<string>() };
        const { result, rerender } = renderHook(
            ({ strike, moods }: { strike: StagedStrike | null; moods: typeof none }) =>
                useBattleStage(frame, host, cast, strike, find, moods),
            { initialProps: { strike: null as StagedStrike | null, moods: none } },
        );
        await waitFor(() => expect(result.current.live).toBe(true));

        rerender({ strike: strikeOf(4), moods: { down: new Set(['enemy']), cheering: new Set(['fighter']) } });
        const fall = IMPACT_MS + show.freezeMs + 120;
        expect(stage.setDown).toHaveBeenCalledWith('enemy', true, fall);
        expect(stage.setCheer).toHaveBeenCalledWith('fighter', true, fall + 600);
        expect(stage.setCheer).toHaveBeenCalledWith('enemy', false, 0);

        rerender({ strike: null, moods: none });
        expect(stage.setCheer).toHaveBeenLastCalledWith('enemy', false, 0);
        expect(stage.setCheer).toHaveBeenCalledWith('fighter', false, 0);
    });

    it('starts a fresh stage when its host is replaced, as a remounted map is', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const first = fakeStage();
        const second = fakeStage();
        stageModule.createBattleStage.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
        const { frame, host, find } = layout();
        const { result, rerender } = renderHook(
            ({ el }: { el: HTMLElement }) => useBattleStage(frame, el, cast, null, find),
            { initialProps: { el: host } },
        );
        await waitFor(() => expect(result.current.live).toBe(true));

        const replaced = document.createElement('div');
        frame.append(replaced);
        rerender({ el: replaced });
        expect(first.destroy).toHaveBeenCalledOnce();
        await waitFor(() => expect(stageModule.createBattleStage).toHaveBeenLastCalledWith(replaced, cast, expect.anything()));
        await waitFor(() => expect(result.current.live).toBe(true));
    });

    it('keeps the page drawing the pets when the stage cannot start', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        stageModule.createBattleStage.mockResolvedValue(null);
        const { frame, host, find } = layout();
        const { result } = renderHook(() => useBattleStage(frame, host, cast, null, find));

        await waitFor(() => expect(stageModule.createBattleStage).toHaveBeenCalledOnce());
        await act(async () => {});
        expect(result.current.live).toBe(false);
    });

    it('waits for a cast before starting the stage', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        stageModule.createBattleStage.mockResolvedValue(fakeStage());
        const { frame, host, find } = layout();
        renderHook(() => useBattleStage(frame, host, null, null, find));
        await act(async () => {});
        expect(stageModule.createBattleStage).not.toHaveBeenCalled();
    });

    it('starts no stage under reduced motion, and lands each blow at once', () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }));
        const { frame, host, find } = layout();
        const { result } = renderHook(() => useBattleStage(frame, host, cast, strikeOf(3), find));

        expect(stageModule.createBattleStage).not.toHaveBeenCalled();
        expect(result.current.landed).toBe(3);
    });
});
