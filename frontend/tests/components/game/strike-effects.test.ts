import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_FLAGS, EVENT_KINDS, type PetVisualTraits } from '@shared/core';

import { FIRE_MS, IMPACT_MS, MARK_DELAY_MS, REACH_LUNGE, showLength, type StrikeShow } from '@components/game/battle-stage/choreography';
import { ELEMENTS, type Element } from '@components/game/battle-stage/effects';
import { createBattleStage, type PetRig, type RigKit, type Spot, type StagePet } from '@components/game/battle-stage/stage';

import { CoreEvents, FakeObject, games, stubCanvasContexts, type Scene } from './fake-phaser';

// Phaser needs WebGL, which the test browser does not have: it is a stand-in that keeps what the
// stage sets on each object, with a clock the test moves by hand.
vi.mock('phaser', () => import('./fake-phaser'));

/** Only the element is read off a pet's traits here. */
const traitsOf = (element: Element): PetVisualTraits => ({ element: ELEMENTS.indexOf(element) }) as PetVisualTraits;

const castOf = (fighter?: Element, enemy?: Element): StagePet[] => [
    { key: 'fighter', art: null, emoji: '🦊', team: 0, ...(fighter ? { traits: traitsOf(fighter) } : {}) },
    { key: 'enemy', art: null, emoji: '🐉', team: 1, ...(enemy ? { traits: traitsOf(enemy) } : {}) },
];

const spots: Record<string, Spot> = { fighter: { x: 100, y: 100, size: 80 }, enemy: { x: 300, y: 100, size: 80 } };

const showOf = (over: Partial<StrikeShow> = {}): StrikeShow => ({
    style: 'physical',
    delivery: 'melee',
    landed: true,
    power: 1,
    freezeMs: 0,
    shake: 0,
    zoom: 1,
    sparks: 22,
    palette: [0xffd27a, 0xff8a5c],
    heal: false,
    fury: false,
    rebirth: false,
    ...over,
});
const ranged = (over: Partial<StrikeShow> = {}) => showOf({ style: 'magic', delivery: 'ranged', palette: [0xb58cff, 0x7dd6ff], ...over });

type ActorView = { root: FakeObject; home: { x: number; y: number }; size: number };

let contexts: ReturnType<typeof stubCanvasContexts>;

beforeEach(() => {
    contexts = stubCanvasContexts();
    games.next = 'start';
    games.made.length = 0;
    document.body.innerHTML = '';
});

afterEach(() => {
    contexts.spy.mockRestore();
});

const start = async (cast: StagePet[], kit?: RigKit, at = spots) => {
    const host = document.createElement('div');
    document.body.append(host);
    const stage = (await createBattleStage(host, cast, kit))!;
    const game = games.made.at(-1)!;
    const scene = game.config.scene as unknown as Scene & { actors: Map<string, ActorView> };
    stage.place(at);
    return {
        stage,
        game,
        scene,
        actor: (key: string) => scene.actors.get(key)!,
        /** The objects named `name`, made so far. */
        named: (name: string) => scene.objects.filter((o) => o.name === name),
        names: () => new Set(scene.objects.map((o) => o.name).filter(Boolean)),
    };
};

describe('a blow fired from afar', () => {
    it('never moves the attacker toward its victim, on either side, and plays a rig its cast', async () => {
        const rigs = new Map<string, PetRig & { play: ReturnType<typeof vi.fn> }>();
        const kit: RigKit = {
            preload() {},
            make(_scene, pet) {
                const rig = { view: new FakeObject('rig') as never, fit: vi.fn(), play: vi.fn(), tint: vi.fn() };
                rigs.set(pet.key, rig);
                return rig;
            },
        };
        const { stage, scene, actor } = await start(castOf('fire', 'water'), kit);
        for (const [attacker, victim] of [
            ['fighter', 'enemy'],
            ['enemy', 'fighter'],
        ] as const) {
            const a = actor(attacker);
            // Which way the victim lies: right of the fighter, left of the enemy.
            const ahead = attacker === 'fighter' ? 1 : -1;
            stage.strike(attacker, victim, ranged());
            expect(rigs.get(attacker)!.play).toHaveBeenLastCalledWith('cast');
            const moves = () => scene.tweens.of(a.root).filter((t) => typeof t.props.x === 'number');
            expect(moves().length).toBeGreaterThan(0);
            for (const t of moves()) expect(((t.props.x as number) - a.home.x) * ahead).toBeLessThanOrEqual(0);
            // It rears back, leaning away from its victim: the root is never mirrored.
            expect(Math.sign(scene.tweens.of(a.root)[0]!.props.angle as number)).toBe(-ahead);
            scene.time.advance(IMPACT_MS);
            for (const t of moves()) expect(((t.props.x as number) - a.home.x) * ahead).toBeLessThanOrEqual(0);
            scene.time.advance(1000);
        }
    });

    it('sends a shot from the attacker that lands on the impact and is cleared away after', async () => {
        const { stage, scene, actor, named } = await start(castOf('fire'));
        stage.strike('fighter', 'enemy', ranged());
        scene.time.advance(FIRE_MS - 1);
        expect(named('fire:shot')).toEqual([]);

        scene.time.advance(1);
        const [shot] = named('fire:shot');
        expect(shot).toBeDefined();
        expect(shot!.texture).toBe('cp-fx-fireball');
        expect(shot!.x).toBeGreaterThan(actor('fighter').home.x);
        // Its trail follows it, and its flight ends on the impact, at the victim's front.
        const trail = scene.objects.find((o) => o.kind === 'particles' && o.config.follow)!;
        const flight = scene.tweens.running.find((t) => 't' in t.props)!;
        expect(FIRE_MS + flight.duration).toBe(IMPACT_MS);
        scene.tweens.finish(flight);
        expect(shot!.x).toBeCloseTo(actor('enemy').home.x - actor('enemy').size * 0.15);

        scene.time.advance(IMPACT_MS - FIRE_MS);
        expect(shot!.destroyed).toBe(true);
        expect(trail.emitting).toBe(false);
        expect(named('fire:impact')).toHaveLength(1);
        scene.time.advance(1000);
        expect(trail.destroyed).toBe(true);
        expect(scene.objects.filter((o) => o.name && !o.destroyed)).toEqual([]);
    });

    it('draws lightning instead, which leaps just before the impact, flickers across it and is gone by the end of the show', async () => {
        const { stage, scene, named } = await start(castOf('electric'));
        const show = ranged();
        stage.strike('fighter', 'enemy', show);
        // It gathers as the attacker rears back.
        expect(named('electric:charge')).toHaveLength(1);
        scene.time.advance(FIRE_MS);
        expect(named('electric:bolt')).toEqual([]);

        scene.time.advance(IMPACT_MS - FIRE_MS - 30);
        const [bolt] = named('electric:bolt');
        expect(bolt!.strokes).toBeGreaterThan(0);
        expect(bolt!.clears).toBe(1);
        scene.time.advance(30);
        expect(named('electric:impact')).toHaveLength(1);
        scene.time.advance(110);
        // Drawn three times on new paths.
        expect(bolt!.clears).toBe(3);

        scene.time.advance(showLength(show) - IMPACT_MS - 110);
        expect(bolt!.destroyed).toBe(true);
        expect(named('electric:shot')).toEqual([]);
    });

    it('has the shooter home before the show is over, after a hard blow and after lightning', async () => {
        for (const element of ['fire', 'electric'] as const)
            for (const freezeMs of [0, 90, 140]) {
                const { stage, scene, actor } = await start(castOf(element));
                const show = ranged({ freezeMs, shake: freezeMs ? 9 : 0 });
                stage.strike('fighter', 'enemy', show);
                scene.time.advance(IMPACT_MS);
                const home = scene.tweens.of(actor('fighter').root).find((t) => t.ease === 'Back.Out')!;
                expect(home.props.x).toBe(actor('fighter').home.x);
                expect(IMPACT_MS + home.delay + home.duration).toBeLessThanOrEqual(showLength(show));
            }
    });
});

describe('a blow struck up close or swept', () => {
    it('leaves a mark across the victim in the attacker element as the blow lands', async () => {
        const { stage, scene, named } = await start(castOf('nature'));
        stage.strike('fighter', 'enemy', showOf());
        scene.time.advance(IMPACT_MS);
        const [mark] = named('nature:mark');
        expect(mark!.texture).toBe('cp-fx-claw');
        expect(mark!.tint).toBe(0x7dff6a);
        expect(named('nature:shot')).toEqual([]);
        scene.time.advance(400);
        expect(mark!.destroyed).toBe(true);
    });

    it('lunges a long weapon less far, and sweeps it down onto the victim with a slash', async () => {
        const melee = await start(castOf('cosmic'));
        melee.stage.strike('fighter', 'enemy', showOf());
        const lungeOf = (s: typeof melee) => Math.max(...s.scene.tweens.of(s.actor('fighter').root).map((t) => t.props.x as number)) - s.actor('fighter').home.x;

        const reach = await start(castOf('cosmic'));
        reach.stage.strike('fighter', 'enemy', showOf({ delivery: 'reach' }));
        expect(lungeOf(reach)).toBeCloseTo(lungeOf(melee) * REACH_LUNGE);

        reach.scene.time.advance(IMPACT_MS - 120);
        expect(reach.named('cosmic:swipe')).toEqual([]);
        reach.scene.time.advance(10);
        const [swipe] = reach.named('cosmic:swipe');
        expect(swipe!.strokes).toBeGreaterThan(0);
        reach.scene.time.advance(110);
        expect(reach.named('cosmic:mark')[0]!.texture).toBe('cp-fx-slash');
        reach.scene.time.advance(200);
        expect(swipe!.destroyed).toBe(true);
    });
});

describe("each element's look", () => {
    it('shoots and bursts in a way of its own', async () => {
        const heads: Record<string, string | undefined> = {};
        for (const element of ELEMENTS) {
            const { stage, scene, named, names } = await start(castOf(element));
            stage.strike('fighter', 'enemy', ranged());
            scene.time.advance(IMPACT_MS);
            expect(names()).toContain(`${element}:impact`);
            heads[element] = element === 'electric' ? named('electric:bolt')[0]?.kind : named(`${element}:shot`)[0]?.texture;
            // Nothing of another element's.
            expect([...names()].filter((name) => !name.startsWith(`${element}:`))).toEqual([]);
        }
        expect(heads).toEqual({
            fire: 'cp-fx-fireball',
            water: 'cp-fx-water-orb',
            electric: 'graphics',
            nature: 'cp-fx-leaf',
            shadow: 'cp-fx-shadow-orb',
            cosmic: 'cp-fx-meteor',
        });
    });

    it('drops a meteor out of the sky onto the victim, shot or struck up close, and leaves a crater ringed with stardust', async () => {
        const shot = await start(castOf('cosmic'));
        shot.stage.strike('fighter', 'enemy', ranged());
        shot.scene.time.advance(FIRE_MS);
        const [meteor] = shot.named('cosmic:shot');
        // Not from the attacker, at x 100 and level with the victim: high over the field, past the
        // middle, coming down on the victim at x 300.
        expect(meteor!.texture).toBe('cp-fx-meteor');
        expect(meteor!.y).toBeLessThan(0);
        expect(meteor!.x).toBeGreaterThan(200);
        shot.scene.time.advance(IMPACT_MS - FIRE_MS);
        expect(shot.named('cosmic:crater').length).toBeGreaterThan(0);
        expect(shot.named('cosmic:stardust').length).toBeGreaterThan(0);
        // It fell as the shot, so none drops after it.
        expect(shot.named('cosmic:meteor')).toEqual([]);

        const close = await start(castOf('cosmic'));
        close.stage.strike('fighter', 'enemy', showOf());
        close.scene.time.advance(IMPACT_MS);
        expect(close.named('cosmic:meteor')[0]!.texture).toBe('cp-fx-meteor');
        expect(close.named('cosmic:crater')).toEqual([]);
        close.scene.time.advance(160);
        expect(close.named('cosmic:crater').length).toBeGreaterThan(0);
    });

    it('sends nature three leaves spiralling, and shadow tendrils and darkness', async () => {
        const nature = await start(castOf('nature'));
        nature.stage.strike('fighter', 'enemy', ranged());
        nature.scene.time.advance(FIRE_MS);
        expect(nature.named('nature:shot')).toHaveLength(3);

        const shadow = await start(castOf('shadow'));
        shadow.stage.strike('fighter', 'enemy', showOf());
        shadow.scene.time.advance(IMPACT_MS);
        expect(shadow.named('shadow:tendrils')).toHaveLength(1);
        expect(shadow.named('shadow:impact')[0]!.texture).toBe('cp-fx-shadow-orb');
    });

    it('strikes a pet without traits in its show colours, with the plain burst', async () => {
        const { stage, scene, named, names } = await start(castOf());
        const show = ranged();
        stage.strike('fighter', 'enemy', show);
        scene.time.advance(FIRE_MS);
        expect(named('neutral:shot')[0]!.tint).toBe(show.palette[0]);
        const before = scene.objects.length;
        scene.time.advance(IMPACT_MS - FIRE_MS);
        expect([...names()].some((name) => name.endsWith(':impact'))).toBe(false);
        // The plain burst: sparks and a ring.
        const made = scene.objects.slice(before);
        expect(made.some((o) => o.kind === 'particles' && o.texture === 'cp-spark')).toBe(true);
        expect(made.some((o) => o.texture === 'cp-ring')).toBe(true);
    });

    it('bursts bigger with more power, fizzles small, and shrinks on a small tile', async () => {
        const sizeOf = async (show: StrikeShow, size = 80) => {
            const { stage, scene, named } = await start(castOf('fire'), undefined, {
                fighter: { x: 100, y: 100, size },
                enemy: { x: 300, y: 100, size },
            });
            stage.strike('fighter', 'enemy', show);
            scene.time.advance(IMPACT_MS);
            const [flash] = named('fire:impact');
            return scene.tweens.of(flash!)[0]!.props.scale as number;
        };
        const plain = await sizeOf(showOf());
        expect(await sizeOf(showOf({ power: 1.4 }))).toBeGreaterThan(plain);
        expect(await sizeOf(showOf({ landed: false, power: 0.5 }))).toBeLessThan(plain);
        expect(await sizeOf(showOf(), 40)).toBeLessThan(plain);
    });
});

describe('a hidden tab', () => {
    it('drops a shot that had not left yet when the tab comes back', async () => {
        const { stage, scene, game, names } = await start(castOf('water'));
        stage.strike('fighter', 'enemy', ranged());
        scene.time.advance(FIRE_MS / 2);
        // Hidden here, Phaser's clock stood still; the tab is back.
        game.events.emit(CoreEvents.VISIBLE);

        scene.time.advance(2000);
        expect(names().has('water:shot')).toBe(false);
        expect(names().has('water:impact')).toBe(false);
    });

    it('clears a shot in flight and lightning mid-flicker at once, and draws no more of them', async () => {
        for (const element of ['cosmic', 'electric'] as const) {
            const { stage, scene, game, named } = await start(castOf(element));
            stage.strike('fighter', 'enemy', ranged());
            scene.time.advance(IMPACT_MS - 10);
            const flying = [...named(`${element}:shot`), ...named('electric:bolt')];
            expect(flying.length).toBeGreaterThan(0);

            game.events.emit(CoreEvents.VISIBLE);
            for (const effect of flying) expect(effect.destroyed).toBe(true);
            // Nothing goes on moving what is gone.
            expect(scene.tweens.running.filter((t) => 't' in t.props)).toEqual([]);
            const clears = flying.map((effect) => effect.clears);
            scene.time.advance(2000);
            expect(flying.map((effect) => effect.clears)).toEqual(clears);
            expect(named(`${element}:impact`)).toEqual([]);
        }
    });
});

/**
 * Ruleset layout 5's events (docs/battle-protocol.md §F, "Item effects: ruleset layout 5"): each
 * kind that is not a blow plays `still` on its pet with a look of its own, and a blow draws what
 * its item flags say over the struck pet.
 */
describe('layout 5 events', () => {
    const still = (kind: number, staging: StrikeShow['staging'], flags = 0, landed = true): StrikeShow =>
        showOf({ delivery: 'still', staging, landed, effect: { kind, flags } });
    const LOOKS: [keyof typeof EVENT_KINDS, StrikeShow['staging'], string][] = [
        ['area', 'spill', 'spill:hit'],
        ['volley', 'spill', 'spill:hit'],
        ['guardian', 'spill', 'guardian:shield'],
        ['burn', 'aura', 'burn:tick'],
        ['decay', 'aura', 'decay:tick'],
        ['blast', 'aura', 'blast:wave'],
        ['thorns', 'return', 'thorns:barbs'],
        ['spellMirror', 'return', 'mirror:return'],
        ['reflect', 'return', 'reflect:return'],
        ['regeneration', 'heal', 'regen:motes'],
        ['medic', 'heal', 'medic:mend'],
        ['lifesteal', 'heal', 'lifesteal:drain'],
        ['cleanse', 'status', 'cleanse:wash'],
        ['lostTurn', 'status', 'stun:stars'],
        ['fizzle', 'status', 'fizzle:puff'],
    ];

    it.each(LOOKS)('draws a %s as %s, named %s, with nobody lunging', async (kind, staging, name) => {
        const { stage, scene, actor, named } = await start(castOf('fire', 'water'));
        const a = actor('fighter');
        stage.strike('fighter', 'enemy', still(EVENT_KINDS[kind], staging, 0, staging !== 'heal' && staging !== 'status'));
        // Nothing winds up: the pet it came from never moves.
        expect(scene.tweens.of(a.root).filter((t) => typeof t.props.x === 'number')).toEqual([]);
        expect(named(name)).toEqual([]);
        scene.time.advance(IMPACT_MS);
        expect(named(name).length).toBeGreaterThan(0);
        // It is not drawn as a blow in either pet's element.
        expect(named('fire:impact')).toEqual([]);
        scene.time.advance(1500);
        expect(scene.objects.filter((o) => o.name && !o.destroyed)).toEqual([]);
    });

    it('gives every event kind but a blow a look of its own', () => {
        const drawn = new Set(LOOKS.map(([kind]) => kind));
        const blows = new Set(['strike', 'extraStrike']);
        expect(Object.keys(EVENT_KINDS).filter((kind) => !blows.has(kind) && !drawn.has(kind as keyof typeof EVENT_KINDS))).toEqual([]);
    });

    it("draws what an item made of a blow over the struck pet, beside the blow's own impact", async () => {
        const { stage, scene, names } = await start(castOf('fire', 'water'));
        const flags = EVENT_FLAGS.stun | EVENT_FLAGS.armourBreak | EVENT_FLAGS.secondLife | EVENT_FLAGS.execute;
        stage.strike('fighter', 'enemy', showOf({ staging: 'strike', effect: { kind: EVENT_KINDS.strike, flags } }));
        scene.time.advance(IMPACT_MS);
        expect(names()).toContain('fire:impact');
        // The marks come as the blow's burst fades, which would swallow them.
        expect(names().has('stun:stars')).toBe(false);
        scene.time.advance(MARK_DELAY_MS);
        for (const name of ['stun:stars', 'break:shards', 'life:rise', 'execute:slash']) expect(names()).toContain(name);
        expect(names().has('silence:seal')).toBe(false);
    });

    it('marks a dodged blow and draws no blow landing', async () => {
        const { stage, scene, names } = await start(castOf('fire', 'water'));
        stage.strike('fighter', 'enemy', showOf({ staging: 'strike', landed: false, damage: 0, effect: { kind: EVENT_KINDS.strike, flags: EVENT_FLAGS.dodged } } as Partial<StrikeShow>));
        scene.time.advance(IMPACT_MS + MARK_DELAY_MS);
        expect(names()).toContain('dodge:whiff');
    });
});
