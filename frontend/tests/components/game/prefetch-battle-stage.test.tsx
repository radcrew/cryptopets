// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

import { usePrefetchBattleStage } from '@components/game/battle-stage/useBattleStage';

import { stubCanvasContexts } from './fake-phaser';

// Counts how often the stage module is loaded. The module is cached once loaded, so the cases
// that must not load it run before the one that does.
const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('@components/game/battle-stage/stage', () => {
    loads.count += 1;
    return { createBattleStage: vi.fn() };
});

let contexts: ReturnType<typeof stubCanvasContexts>;

beforeEach(() => {
    // Asked whether it will hand out a WebGL context, this browser says yes.
    contexts = stubCanvasContexts();
});

afterEach(() => {
    contexts.spy.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'connection');
});

describe('usePrefetchBattleStage', () => {
    it('fetches nothing where the stage could never start', async () => {
        vi.useFakeTimers();
        renderHook(() => usePrefetchBattleStage());
        await vi.advanceTimersByTimeAsync(5000);
        expect(loads.count).toBe(0);
    });

    it('fetches nothing when the browser asks to save data', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('WebGLRenderingContext', class {});
        Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
        renderHook(() => usePrefetchBattleStage());
        await vi.advanceTimersByTimeAsync(5000);
        expect(loads.count).toBe(0);
    });

    it('fetches the stage in the background where it could start', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('WebGLRenderingContext', class {});
        renderHook(() => usePrefetchBattleStage());
        expect(loads.count).toBe(0);
        await vi.advanceTimersByTimeAsync(1500);
        await vi.waitFor(() => expect(loads.count).toBe(1));
    });
});
