// @vitest-environment jsdom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import type { StagePet } from '@components/game/battle-stage/stage';
import { useBattleStage, usePrefetchBattleStage } from '@components/game/battle-stage/useBattleStage';

// A file of its own: whether the browser can draw is asked once and kept for the page's life, so
// the answer here must not be one an earlier case gave.
const stageModule = vi.hoisted(() => ({ createBattleStage: vi.fn(), loads: 0 }));
vi.mock('@components/game/battle-stage/stage', () => {
    stageModule.loads += 1;
    return { createBattleStage: stageModule.createBattleStage };
});

const cast: StagePet[] = [
    { key: 'fighter', art: null, emoji: '🦊', team: 0 },
    { key: 'enemy', art: null, emoji: '🐉', team: 1 },
];

// WebGL is there to name, but switched off: no context is handed out, all through the file.
const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
const askedForWebgl = () => getContext.mock.calls.filter(([kind]) => kind === 'webgl').length;

beforeEach(() => {
    vi.stubGlobal('WebGLRenderingContext', class {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

afterAll(() => {
    getContext.mockRestore();
});

describe('a browser with WebGL blocked', () => {
    it('plays the fight on the page rather than starting a stage that would draw nothing', async () => {
        const frame = document.createElement('div');
        const host = document.createElement('div');
        frame.append(host);
        document.body.append(frame);
        const { result } = renderHook(() => useBattleStage(frame, host, cast, null, () => null));
        await act(async () => {});

        expect(stageModule.createBattleStage).not.toHaveBeenCalled();
        expect(result.current.live).toBe(false);
    });

    it('fetches no stage in the background, and asks for a context only once for the page', async () => {
        vi.useFakeTimers();
        renderHook(() => usePrefetchBattleStage());
        renderHook(() => usePrefetchBattleStage());
        await vi.advanceTimersByTimeAsync(5000);

        expect(stageModule.loads).toBe(0);
        expect(askedForWebgl()).toBe(1);
    });
});
