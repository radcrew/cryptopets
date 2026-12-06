import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOP_MS, GLITCH_MS, IMPACT_MS, showLength, type StrikeShow } from '@components/game/battle-stage/choreography';
import { createBattleStage, type PetRig, type RigKit, type Spot, type StagePet } from '@components/game/battle-stage/stage';

import { CoreEvents, FakeObject, games, stubCanvasContexts, type Scene } from './fake-phaser';

// Phaser needs WebGL, which the test browser does not have: it is a stand-in that keeps what the
// stage sets on each pet, with a clock the test moves by hand.
vi.mock('phaser', () => import('./fake-phaser'));

const cast: StagePet[] = [
    { key: 'fighter', art: null, emoji: '🦊', team: 0 },
    { key: 'enemy', art: null, emoji: '🐉', team: 1 },
];

const spots: Record<string, Spot> = { fighter: { x: 100, y: 100, size: 80 }, enemy: { x: 300, y: 100, size: 80 } };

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

/** What the stage keeps for each pet, read by the tests to see how it is drawn. */
type ActorView = {
    lying: boolean;
    root: FakeObject;
    body: FakeObject;
    shadow: FakeObject;
    home: { x: number; y: number };
    size: number;
    rig: PetRig | null;
};

let contexts: ReturnType<typeof stubCanvasContexts>;

beforeEach(() => {
    contexts = stubCanvasContexts();
    games.next = 'start';
    games.made.length = 0;
    document.body.innerHTML = '';
});

afterEach(() => {
    contexts.spy.mockRestore();
    vi.useRealTimers();
    Reflect.deleteProperty(document, 'hidden');
});

const start = async (kit?: RigKit, onLost?: () => void) => {
    const host = document.createElement('div');
    document.body.append(host);
    const stage = await createBattleStage(host, cast, kit, onLost);
    const game = games.made.at(-1)!;
    const scene = game.config.scene as unknown as Scene & { actors: Map<string, ActorView> };
    return { host, stage: stage!, game, scene, actor: (key: string) => scene.actors.get(key)! };
};

/** A rig kit whose bodies record what they are asked. */
const recordingKit = () => {
    const rigs = new Map<string, { tint: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> }>();
    const kit: RigKit = {
        preload() {},
        make(_scene, pet) {
            const rig = { view: new FakeObject('rig') as never, fit: vi.fn(), play: vi.fn(), tint: vi.fn() };
            rigs.set(pet.key, rig);
            return rig;
        },
    };
    return { kit, rigs };
};

describe('createBattleStage', () => {
    it('starts with a token for a pet whose rig throws, rather than not starting at all', async () => {
        const kit: RigKit = {
            preload() {},
            make() {
                throw new Error('this picture cannot be rigged');
            },
        };
        const { stage, actor } = await start(kit);

        expect(stage).not.toBeNull();
        expect(actor('fighter').rig).toBeNull();
        expect(actor('fighter').body.visible).toBe(true);
    });

    it('closes the canvas and its context at once when the game never starts', async () => {
        vi.useFakeTimers();
        games.next = 'stall';
        const host = document.createElement('div');
        document.body.append(host);
        const pending = createBattleStage(host, cast);
        await vi.advanceTimersByTimeAsync(6000);

        expect(await pending).toBeNull();
        const game = games.made.at(-1)!;
        // Phaser would only mark it, and never get to a frame to destroy it on.
        expect(game.pendingDestroy).toBe(true);
        expect(host.querySelector('canvas')).toBeNull();
        expect(contexts.glOf(game.canvas)?.loseContext).toHaveBeenCalledOnce();
    });

    it('closes the context Phaser opened when it throws as it is made', async () => {
        games.next = 'throw';
        const host = document.createElement('div');
        document.body.append(host);

        expect(await createBattleStage(host, cast)).toBeNull();
        const canvas = games.made.at(-1)!.canvas;
        expect(canvas.isConnected).toBe(false);
        expect(contexts.glOf(canvas)?.loseContext).toHaveBeenCalledOnce();
    });

    it('switches every input device off by name, since Phaser takes a missing switch as on', async () => {
        const { game } = await start();
        expect((game.config as unknown as { input: unknown }).input).toEqual({
            keyboard: false,
            mouse: false,
            touch: false,
            gamepad: false,
            windowEvents: false,
        });
    });

    it('reports a context the browser takes away, but not the one it closes itself', async () => {
        const onLost = vi.fn();
        const { stage, game } = await start(undefined, onLost);

        game.canvas.dispatchEvent(new Event('webglcontextlost'));
        expect(onLost).toHaveBeenCalledOnce();

        stage.destroy();
        expect(contexts.glOf(game.canvas)?.loseContext).toHaveBeenCalledOnce();
        game.canvas.dispatchEvent(new Event('webglcontextlost'));
        expect(onLost).toHaveBeenCalledOnce();
        expect(game.canvas.isConnected).toBe(false);
    });
});

describe('the stage', () => {
    it('stands a pet again only when its spot has moved, so its breathing is not restarted', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        const breath = scene.tweens.of(actor('fighter').body);
        expect(breath.length).toBeGreaterThan(0);

        stage.place({ ...spots });
        expect(scene.tweens.of(actor('fighter').body)).toEqual(breath);
    });

    it('skips strikes in a hidden tab, and stands everyone as the fight now is when it is back', async () => {
        let hidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        const { stage, scene, game, actor } = await start();
        stage.place(spots);

        // A strike begins, the tab is hidden before it lands, and the fight goes on meanwhile.
        stage.strike('fighter', 'enemy', show);
        scene.time.advance(100);
        hidden = true;
        const waiting = scene.time.pending().length;
        stage.strike('enemy', 'fighter', show);
        expect(scene.time.pending()).toHaveLength(waiting);
        stage.setDown('enemy', true, IMPACT_MS + 120);

        hidden = false;
        game.events.emit(CoreEvents.VISIBLE);
        // Stood as it now is, the fallen pet has its tag and its smoke at once.
        expect(scene.objects.filter((o) => o.kind === 'text' && !o.destroyed)).toHaveLength(1);
        const sparks = scene.objects.filter((o) => o.kind === 'particles').length;
        // Slumped where it stood, tipped toward its rival.
        expect(actor('enemy').root.angle).toBe(-9);
        expect(actor('enemy').root.scaleY).toBeCloseTo(0.8);
        expect(actor('enemy').root.alpha).toBeCloseTo(0.85);
        expect(actor('fighter').root.x).toBe(100);
        expect(scene.cameras.main.resetFX).toHaveBeenCalled();

        // Nothing scheduled before the tab came back plays now: no impact, and no second fall.
        scene.time.advance(2000);
        expect(scene.objects.filter((o) => o.kind === 'particles')).toHaveLength(sparks);
        expect(scene.tweens.running.filter((t) => t.ease === 'Bounce.Out')).toEqual([]);
    });

    it('greys a rigged pet as it falls, after its glitch, not as the blow that puts it out stops flashing', async () => {
        const { kit, rigs } = recordingKit();
        const { stage, scene } = await start(kit);
        stage.place(spots);
        const rig = rigs.get('enemy')!;

        // As the page does it: the blow lands at the impact, and the fall waits 120 ms after.
        stage.strike('fighter', 'enemy', show);
        stage.setDown('enemy', true, IMPACT_MS + 120);
        scene.time.advance(IMPACT_MS);
        expect(rig.tint).toHaveBeenLastCalledWith(0xffa0a0);
        scene.time.advance(70);
        expect(rig.tint).toHaveBeenLastCalledWith(null);
        // The knockout starts with its glitch, still in its own colours, and greys as it falls.
        scene.time.advance(50);
        expect(rig.tint).toHaveBeenLastCalledWith(null);
        scene.time.advance(GLITCH_MS);
        expect(rig.tint).toHaveBeenLastCalledWith(0xc8d0e8);
        expect(rig.play).toHaveBeenLastCalledWith('ko');
    });

    it('plays a knockout: a glitch, then the colour drained, a fall, a ghost rising and a K.O. tag slammed down', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        const enemy = actor('enemy');
        const made = () => scene.objects.length;
        stage.setDown('enemy', true);
        scene.time.advance(0);

        // Its signal breaks up: it flickers and jitters, still in its own colours.
        expect(scene.tweens.of(enemy.root).some((t) => 'alpha' in t.props)).toBe(true);
        expect(enemy.body.texture).toBe('cp-token-1');

        const before = made();
        scene.time.advance(GLITCH_MS);
        // Then its colour drains and it falls, and a ghost of it rises and fades.
        expect(enemy.body.texture).toBe('cp-token-1-out');
        expect(scene.tweens.of(enemy.root).find((t) => t.ease === 'Bounce.Out')).toBeDefined();
        const ghost = scene.objects.slice(before).find((o) => o.kind === 'image' && o.texture === 'cp-token-1')!;
        expect(ghost.tint).toBe(0xbfe9ff);
        expect(scene.tweens.of(ghost)[0]!.props).toMatchObject({ alpha: 0 });

        // As it lands, the K.O. tag slams down over it, and smoke starts to rise from it.
        expect(scene.objects.some((o) => o.kind === 'text')).toBe(false);
        scene.time.advance(FLOP_MS - 220);
        const tag = scene.objects.find((o) => o.kind === 'text')!;
        expect(tag.texture).toBe('K.O.');
        expect(tag.y).toBeLessThan(enemy.home.y);
        expect(scene.tweens.of(tag).some((t) => t.ease === 'Back.Out')).toBe(true);
        expect(scene.objects.some((o) => o.kind === 'particles' && !o.destroyed && o.x === enemy.home.x)).toBe(true);
    });

    it('stands a knocked-out pet up again in its own colours, without its tag or smoke', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        stage.setDown('enemy', true);
        scene.time.advance(0);
        scene.time.advance(GLITCH_MS);
        scene.time.advance(FLOP_MS);
        const tag = scene.objects.find((o) => o.kind === 'text')!;
        // The smoke is the last emitter made where it lies; its last sparks and its dust came first.
        const smoke = scene.objects.filter((o) => o.kind === 'particles' && o.x === actor('enemy').home.x).at(-1)!;

        stage.setDown('enemy', false);
        scene.time.advance(0);
        expect(tag.destroyed).toBe(true);
        expect(smoke.destroyed).toBe(true);
        expect(actor('enemy').body.texture).toBe('cp-token-1');
    });

    it('keeps one tag over a fallen pet stood on a new spot, and moves it there', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        stage.setDown('enemy', true);
        scene.time.advance(0);
        scene.time.advance(GLITCH_MS);
        scene.time.advance(FLOP_MS);

        stage.place({ ...spots, enemy: { x: 420, y: 100, size: 80 } });
        const tags = scene.objects.filter((o) => o.kind === 'text' && !o.destroyed);
        expect(tags).toHaveLength(1);
        expect(tags[0]!.x).toBe(actor('enemy').home.x);
        expect(actor('enemy').body.texture).toBe('cp-token-1-out');
    });

    it("stands a pet back up at its own shadow's size, hopping again if it has won", async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        const fighter = actor('fighter');
        const shadowScale = (fighter.size * 0.85) / 128;

        stage.setDown('fighter', true);
        scene.time.advance(0);
        stage.setCheer('fighter', true);
        stage.setDown('fighter', false);
        scene.time.advance(0);
        // Caught mid-breath as it rises.
        fighter.shadow.scaleX = shadowScale * 0.9;
        const rise = scene.tweens.of(fighter.root).find((t) => t.ease === 'Back.Out')!;
        scene.tweens.finish(rise);

        expect(fighter.shadow.scaleX).toBeCloseTo(shadowScale);
        const breath = scene.tweens.of(fighter.shadow).find((t) => 'scaleX' in t.props)!;
        expect(breath.props.scaleX).toBeCloseTo(shadowScale * 0.82);
        const hop = scene.tweens.of(fighter.root).find((t) => 'y' in t.props);
        expect(hop?.props.y).toBeCloseTo(fighter.home.y - fighter.size * 0.28);
    });

    it("has the struck pet home before the show's length is up, a Rebirth's long hold included", async () => {
        for (const struck of [show, { ...show, freezeMs: 90, shake: 9 }, { ...show, freezeMs: 140, rebirth: true }]) {
            const { stage, scene, actor } = await start();
            stage.place(spots);
            stage.strike('fighter', 'enemy', struck);
            scene.time.advance(IMPACT_MS);
            const wobble = scene.tweens.of(actor('enemy').root).find((t) => t.ease === 'Elastic.Out')!;
            expect(IMPACT_MS + wobble.delay + wobble.duration).toBeLessThanOrEqual(showLength(struck));
            // A team battle strikes every 650 ms.
            expect(showLength(struck)).toBeLessThan(650);
        }
    });

    it('waits for a strike to end before standing its pets on spots that moved during it', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        stage.strike('fighter', 'enemy', show);
        stage.setDown('enemy', true, IMPACT_MS + 120);
        scene.time.advance(100);
        const lunge = scene.tweens.of(actor('fighter').root);
        expect(lunge.length).toBeGreaterThan(0);

        stage.place({ fighter: { x: 120, y: 100, size: 80 }, enemy: { x: 320, y: 100, size: 80 } });
        // The lunge plays on, and the pet about to fall is not shown lying before it has.
        expect(scene.tweens.of(actor('fighter').root)).toEqual(lunge);
        expect(actor('fighter').root.x).toBe(100);
        expect(actor('enemy').root.scaleY).toBe(1);

        scene.time.advance(showLength(show));
        expect(actor('fighter').root.x).toBe(120);
        // Slumped on its new spot.
        expect(actor('enemy').root.x).toBe(320);
        expect(actor('enemy').root.angle).toBe(-9);
        expect(actor('enemy').root.scaleY).toBeCloseTo(0.8);
    });
});

describe('a knocked-out pet', () => {
    it('slumps where it stood, tipped toward its rival, keeping its own shape', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        stage.setDown('fighter', true);
        stage.setDown('enemy', true);
        scene.time.advance(0);
        scene.time.advance(GLITCH_MS);

        // Your pet, on the left, faces right and tips right; the rival tips left. Neither is
        // squashed flat or turned onto its side.
        const fall = (key: string) => scene.tweens.of(actor(key).root).find((t) => t.ease === 'Bounce.Out')!.props;
        expect(fall('fighter')).toMatchObject({ angle: 9, scaleY: 0.8 });
        expect(fall('enemy')).toMatchObject({ angle: -9, scaleY: 0.8 });
        expect(fall('enemy').x).toBe(actor('enemy').home.x);
        expect(fall('enemy').y).toBeGreaterThan(actor('enemy').home.y);
    });

    it('wears its K.O. tag over its head, not across its face', async () => {
        const { stage, scene, actor } = await start();
        stage.place(spots);
        stage.setDown('enemy', true);
        scene.time.advance(0);
        scene.time.advance(GLITCH_MS);
        scene.time.advance(FLOP_MS);
        const tag = scene.objects.find((o) => o.kind === 'text')!;
        // A token stands its own size tall; sagged to 0.8 of that, its head is about 0.8 above its feet.
        expect(actor('enemy').home.y - tag.y).toBeGreaterThan(actor('enemy').size * 0.8);
    });
});
