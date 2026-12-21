// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { IMPACT_MS, type StrikeShow } from '@components/game/battle-stage/choreography';
import type { BattleStage, StagePet } from '@components/game/battle-stage/stage';
import { useBattleStage, type StagedStrike } from '@components/game/battle-stage/useBattleStage';

import { stubCanvasContexts } from './fake-phaser';

// Phaser needs WebGL, which the test browser does not have: the stage is a stand-in.
const stageModule = vi.hoisted(() => ({ createBattleStage: vi.fn() }));
vi.mock('@components/game/battle-stage/stage', () => stageModule);

const cast: StagePet[] = [
    { key: 'fighter', art: null, emoji: '🦊', team: 0 },
    { key: 'enemy', art: null, emoji: '🐉', team: 1 },
];

const show: StrikeShow = {
    style: 'physical',
    delivery: 'melee',
    landed: true,
    power: 1,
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

/** The frame, the stage's host and each pet's placeholder, as the page lays them out, inside the
 *  scene that holds them. */
const layout = () => {
    const scene = document.createElement('div');
    const frame = document.createElement('div');
    const host = document.createElement('div');
    const spots: Record<string, HTMLElement> = { fighter: document.createElement('span'), enemy: document.createElement('span') };
    frame.append(spots.fighter, spots.enemy, host);
    scene.append(frame);
    document.body.append(scene);
    return { scene, frame, host, find: (key: string) => spots[key] ?? null };
};

/** Lays an element out as the browser would: jsdom lays nothing out itself. */
const lay = (el: HTMLElement, box: { left: number; top: number; width: number; height: number; parent: HTMLElement | null }) => {
    Object.defineProperties(el, {
        offsetLeft: { configurable: true, get: () => box.left },
        offsetTop: { configurable: true, get: () => box.top },
        offsetWidth: { configurable: true, get: () => box.width },
        offsetHeight: { configurable: true, get: () => box.height },
        offsetParent: { configurable: true, get: () => box.parent },
    });
    return box;
};

/** A ResizeObserver run by hand, which remembers what it was asked to watch. */
class HandObserver {
    static made: HandObserver[] = [];
    readonly watched = new Set<Element>();
    constructor(readonly report: () => void) {
        HandObserver.made.push(this);
    }
    observe(el: Element) {
        this.watched.add(el);
    }
    unobserve(el: Element) {
        this.watched.delete(el);
    }
    disconnect() {
        this.watched.clear();
    }
}

let contexts: ReturnType<typeof stubCanvasContexts>;
/** Every WebGL context handed out in the cases run so far. */
const opened: ReturnType<typeof stubCanvasContexts>['created'] = [];

beforeEach(() => {
    stageModule.createBattleStage.mockReset();
    document.body.innerHTML = '';
    HandObserver.made = [];
    // Asked once whether it will hand out a WebGL context, this browser says yes.
    contexts = stubCanvasContexts();
});

afterEach(() => {
    opened.push(...contexts.created);
    contexts.spy.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('useBattleStage', () => {
    // The hook loads its rig kits on first use, and the preset pets' registry (pose-sheets) brings
    // every pose picture in with them: more than a waitFor's second when the whole suite runs in
    // parallel. Loaded once here, each test waits only for what it is about.
    beforeAll(async () => {
        await Promise.all([
            import('@components/game/battle-stage/rigs/painted'),
            import('@components/game/battle-stage/rigs/posed'),
        ]);
    }, 20_000);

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

    it('fires a ranged strike as a shot the page draws, where WebGL is missing, gone once it lands', () => {
        vi.useFakeTimers();
        const { frame, host, find } = layout();
        const ranged: StagedStrike = { ...strikeOf(1), show: { ...show, delivery: 'ranged' } };
        renderHook(() => useBattleStage(frame, host, cast, ranged, find));
        expect(document.querySelectorAll('[data-page-shot]')).toHaveLength(1);
        act(() => {
            vi.advanceTimersByTime(IMPACT_MS + 40);
        });
        expect(document.querySelectorAll('[data-page-shot]')).toHaveLength(0);
    });

    it('fires no shot for a melee strike the page plays', () => {
        const { frame, host, find } = layout();
        renderHook(() => useBattleStage(frame, host, cast, strikeOf(1), find));
        expect(document.querySelectorAll('[data-page-shot]')).toHaveLength(0);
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
        // With the rig kit that brings each pet's picture to life, and word of a lost context.
        expect(stageModule.createBattleStage).toHaveBeenCalledWith(
            host,
            cast,
            expect.objectContaining({ make: expect.any(Function) }),
            expect.any(Function),
        );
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

    // After a fight the page refetches the winner with its new XP, which rebuilds the cast and
    // with it the last strike: the same strike, as a new object. Played again, the winner struck
    // once more after the fight was over.
    it('plays each strike once, though the page hands the same strike in again', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        const { result, rerender } = renderHook(
            ({ strike }: { strike: StagedStrike | null }) => useBattleStage(frame, host, cast, strike, find),
            { initialProps: { strike: null } },
        );
        await waitFor(() => expect(result.current.live).toBe(true));

        rerender({ strike: strikeOf(7) });
        await waitFor(() => expect(result.current.landed).toBe(7));
        rerender({ strike: strikeOf(7) });

        expect(stage.strike).toHaveBeenCalledOnce();
        expect(result.current.landed).toBe(7);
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
        await waitFor(() =>
            expect(stageModule.createBattleStage).toHaveBeenLastCalledWith(replaced, cast, expect.anything(), expect.any(Function)),
        );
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

    it('closes the WebGL context it asks for to check the browser can draw', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        stageModule.createBattleStage.mockResolvedValue(fakeStage());
        const { frame, host, find } = layout();
        const { result } = renderHook(() => useBattleStage(frame, host, cast, null, find));
        await waitFor(() => expect(result.current.live).toBe(true));

        // Asked once for the page's life, so it may have been asked in an earlier case.
        const asked = [...opened, ...contexts.created];
        expect(asked).toHaveLength(1);
        expect(asked[0]!.loseContext).toHaveBeenCalledOnce();
    });

    it('forgets the landed blow when the strikes start over, so a replay waits for its own impact', async () => {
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
        rerender({ strike: strikeOf(1), down: new Set(['enemy']) });
        await waitFor(() => expect(result.current.landed).toBe(1));

        // "Watch Again": the strikes start over, numbered from 1 again.
        rerender({ strike: null, down: new Set<string>() });
        expect(result.current.landed).toBeNull();
        rerender({ strike: strikeOf(1), down: new Set(['enemy']) });
        expect(result.current.landed).toBeNull();
        // So the pet it puts out still waits for the blow to land before it falls.
        expect(stage.setDown).toHaveBeenLastCalledWith('enemy', true, IMPACT_MS + show.freezeMs + 120);
    });

    it('forgets the landed blow when a new cast steps in', async () => {
        vi.useFakeTimers();
        const { frame, host, find } = layout();
        const { result, rerender } = renderHook(({ pets }: { pets: StagePet[] }) => useBattleStage(frame, host, pets, strikeOf(1), find), {
            initialProps: { pets: cast },
        });
        act(() => {
            vi.advanceTimersByTime(IMPACT_MS);
        });
        expect(result.current.landed).toBe(1);

        rerender({ pets: [cast[1]!, cast[0]!] });
        expect(result.current.landed).toBeNull();
    });

    it('stands each pet where the page lays its placeholder out, whatever transform it is under now', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        lay(frame, { left: 0, top: 0, width: 600, height: 300, parent: null });
        // The duel's stage reaches 48 px above the arena.
        lay(host, { left: 0, top: -48, width: 600, height: 372, parent: frame });
        const fighter = find('fighter')!;
        lay(fighter, { left: 100, top: 50, width: 80, height: 80, parent: frame });
        lay(find('enemy')!, { left: 400, top: 50, width: 80, height: 80, parent: frame });
        // Mid-lunge, as the page plays a strike before the stage is ready: 90 px toward the enemy.
        fighter.style.transform = 'translate(90px, 0)';
        fighter.getBoundingClientRect = () => ({ x: 190, y: 50, left: 190, top: 50, right: 270, bottom: 130, width: 80, height: 80, toJSON: () => ({}) });

        const { result } = renderHook(() => useBattleStage(frame, host, cast, null, find));
        await waitFor(() => expect(result.current.live).toBe(true));
        expect(stage.place).toHaveBeenLastCalledWith({
            fighter: { x: 140, y: 138, size: 80 },
            enemy: { x: 440, y: 138, size: 80 },
        });
    });

    it('stands a pet again when its placeholder changes size while the frame does not', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        vi.stubGlobal('ResizeObserver', HandObserver);
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        lay(frame, { left: 0, top: 0, width: 600, height: 300, parent: null });
        lay(host, { left: 0, top: 0, width: 600, height: 300, parent: frame });
        const fighter = find('fighter')!;
        const art = lay(fighter, { left: 100, top: 50, width: 80, height: 80, parent: frame });
        lay(find('enemy')!, { left: 400, top: 50, width: 80, height: 80, parent: frame });

        const { result } = renderHook(() => useBattleStage(frame, host, cast, null, find));
        await waitFor(() => expect(result.current.live).toBe(true));
        const observer = HandObserver.made[0]!;
        expect(observer.watched).toContain(frame);
        expect(observer.watched).toContain(fighter);

        // Its picture loads late, and the placeholder grows around it.
        art.width = 100;
        art.height = 100;
        act(() => observer.report());
        expect(stage.place).toHaveBeenLastCalledWith(expect.objectContaining({ fighter: { x: 150, y: 100, size: 100 } }));
    });

    it("measures again once the scene's entrance has ended, but not for a pop inside the frame", async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { scene, frame, host, find } = layout();
        const { result } = renderHook(() => useBattleStage(frame, host, cast, null, find));
        await waitFor(() => expect(result.current.live).toBe(true));
        const placed = vi.mocked(stage.place).mock.calls.length;

        find('fighter')!.dispatchEvent(new Event('animationend', { bubbles: true }));
        expect(stage.place).toHaveBeenCalledTimes(placed);
        scene.dispatchEvent(new Event('animationend', { bubbles: true }));
        expect(stage.place).toHaveBeenCalledTimes(placed + 1);
    });

    it('measures again once a strike the page was playing as the stage arrived has settled', async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        let arrive: (made: BattleStage) => void = () => undefined;
        stageModule.createBattleStage.mockReturnValue(new Promise<BattleStage>((resolve) => (arrive = resolve)));
        const { frame, host, find } = layout();
        const { result } = renderHook(() => useBattleStage(frame, host, cast, strikeOf(1), find));
        await waitFor(() => expect(stageModule.createBattleStage).toHaveBeenCalled());

        // The page plays the first strike itself, and the stage arrives part of the way through.
        await act(async () => arrive(stage));
        await waitFor(() => expect(result.current.live).toBe(true));
        expect(stage.place).toHaveBeenCalledOnce();
        await waitFor(() => expect(stage.place).toHaveBeenCalledTimes(2), { timeout: 1500 });
    });

    it("gives the pets back to the page when the browser takes the stage's context away", async () => {
        vi.stubGlobal('WebGLRenderingContext', class {});
        const stage = fakeStage();
        stageModule.createBattleStage.mockResolvedValue(stage);
        const { frame, host, find } = layout();
        const { result, rerender, unmount } = renderHook(
            ({ strike }: { strike: StagedStrike | null }) => useBattleStage(frame, host, cast, strike, find),
            { initialProps: { strike: null } },
        );
        await waitFor(() => expect(result.current.live).toBe(true));

        const lost = stageModule.createBattleStage.mock.calls[0]![3] as () => void;
        act(() => lost());
        expect(result.current.live).toBe(false);
        expect(stage.destroy).toHaveBeenCalledOnce();

        // The rest of the fight plays on the page, and the stage is not ended twice.
        rerender({ strike: strikeOf(2) });
        expect(stage.strike).not.toHaveBeenCalled();
        unmount();
        expect(stage.destroy).toHaveBeenCalledOnce();
    });
});
