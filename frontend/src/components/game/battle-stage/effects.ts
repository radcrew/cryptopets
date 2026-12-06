// How a blow looks on the battle stage (`stage.ts`), by its attacker's element: what a shot looks
// like in flight (a fireball, a water orb, spiralling leaves, a shadow orb or a comet; lightning
// does not fly, it leaps), the mark a weapon leaves, the sweep of a long weapon, and the burst
// where the blow lands. A pet without traits strikes in the neutral colours its show already
// chose. Every texture is painted here in code. Like the stage, this is only ever reached through
// the stage's dynamic import, so Phaser stays in a battle's own chunk.
import Phaser from 'phaser';

import type { StrikeShow } from './choreography';

type Point = { x: number; y: number };
type Burst = Phaser.Types.GameObjects.Particles.ParticleEmitterConfig;
type GameObject = Phaser.GameObjects.GameObject;

/** The elements, in the order a pet's traits number them. */
export const ELEMENTS = ['fire', 'water', 'electric', 'nature', 'shadow', 'cosmic'] as const;
export type Element = (typeof ELEMENTS)[number];

/** A pet's element, or null for a pet without traits (or with one this does not know), which
 *  then strikes in the neutral colours of its show. */
export const elementOf = (traits?: { element: number }): Element | null => (traits ? ELEMENTS[traits.element] : undefined) ?? null;

/** Each element's colours, brightest first, from the palettes its pets are painted in
 *  (`rigs/look.ts`): molten orange and ember red, aqua and deep teal, yellow lightning and violet,
 *  verdant green and moss, violet and indigo, and starlit pink, violet and cyan. */
const COLOURS: Record<Element, readonly [number, number, number, number]> = {
    fire: [0xfff3b0, 0xffb347, 0xff6a2a, 0xff3d2e],
    water: [0xe6fbff, 0x8ff8ff, 0x36b5c8, 0x2f7dff],
    electric: [0xffffff, 0xfff27a, 0xffd23f, 0xb58cff],
    nature: [0xefffb8, 0xc4ef6e, 0x7dff6a, 0x3fbf5a],
    shadow: [0xe2ccff, 0xc39bff, 0x8b5cff, 0x5c3ba8],
    cosmic: [0xffffff, 0xa6f0ff, 0xff9af0, 0xb58cff],
};
/** The colour a weapon's mark and a long weapon's sweep glow in. */
const EDGE: Record<Element, number> = { fire: 0xff8a3c, water: 0x5ad8ff, electric: 0xffe94a, nature: 0x7dff6a, shadow: 0xa66bff, cosmic: 0xff9af0 };
/** Shadow's smoke, drawn over the scene rather than added to it, so it darkens what it covers. */
const SMOKE = [0x0c0614, 0x1a0f2a, 0x2a1840];
/** A shadow orb's trail, a deeper violet than its smoke so it shows against the night. */
const SHADOW_TRAIL = [0x2a1840, 0x3d2266, 0x52308a];

/** Lightning is drawn this many times on a new path, this often, then is gone. */
const FLICKER_MS = 55;
const FLICKERS = 3;

/** A blank canvas, `width` by `height` pixels, to paint a texture on. */
export const canvasOf = (width: number, height = width) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

/** Paints a texture, where the browser hands out a 2D context to paint with. */
const paint = (width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const canvas = canvasOf(width, height);
    const g = canvas.getContext('2d');
    if (g) draw(g);
    return canvas;
};

/** A soft, round glow of `rgb` (as "r,g,b") at `alpha` in its middle, fading out by radius `r`. */
const glowAt = (g: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number) => {
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, `rgba(${rgb},${alpha})`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = glow;
    g.fillRect(x - r, y - r, r * 2, r * 2);
};

/** A four-pointed star: points `long` from its middle, waists `short`, turned by `turn`. */
const starPath = (g: CanvasRenderingContext2D, x: number, y: number, long: number, short: number, turn = 0) => {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
        const angle = turn + (i * Math.PI) / 4 - Math.PI / 2;
        const r = i % 2 === 0 ? long : short;
        g.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
    }
    g.closePath();
};

/** A fireball flying right: a white-hot core, its flame streaming back behind it. */
const FIREBALL_CORE = 70 / 96;
const drawFireball = () =>
    paint(96, 56, (g) => {
        const flame = g.createLinearGradient(0, 0, 90, 0);
        flame.addColorStop(0, 'rgba(255,61,46,0)');
        flame.addColorStop(0.5, 'rgba(255,106,42,0.8)');
        flame.addColorStop(0.85, 'rgba(255,179,71,1)');
        flame.addColorStop(1, 'rgba(255,243,176,1)');
        g.fillStyle = flame;
        g.shadowColor = 'rgba(255,120,40,0.9)';
        g.shadowBlur = 8;
        g.beginPath();
        g.moveTo(2, 28);
        g.quadraticCurveTo(34, 12, 68, 10);
        g.arc(68, 28, 18, -Math.PI / 2, Math.PI / 2);
        g.quadraticCurveTo(34, 44, 2, 28);
        g.fill();
        g.shadowBlur = 0;
        const core = g.createRadialGradient(70, 28, 0, 70, 28, 17);
        core.addColorStop(0, 'rgba(255,255,255,1)');
        core.addColorStop(0.5, 'rgba(255,243,176,0.95)');
        core.addColorStop(1, 'rgba(255,179,71,0)');
        g.fillStyle = core;
        g.beginPath();
        g.arc(70, 28, 17, 0, Math.PI * 2);
        g.fill();
    });

/** A ball of water: deep at its rim, bright where the light catches it, with a glint of white. */
const drawWaterOrb = () =>
    paint(64, 64, (g) => {
        glowAt(g, 32, 32, 32, '90,216,255', 0.55);
        const ball = g.createRadialGradient(26, 24, 2, 32, 32, 18);
        ball.addColorStop(0, 'rgba(230,251,255,1)');
        ball.addColorStop(0.4, 'rgba(143,248,255,0.95)');
        ball.addColorStop(1, 'rgba(47,125,255,0.9)');
        g.fillStyle = ball;
        g.beginPath();
        g.arc(32, 32, 18, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(230,251,255,0.9)';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.ellipse(25, 24, 6, 3.5, -0.6, 0, Math.PI * 2);
        g.fill();
    });

/** A ball of darkness in a violet halo, drawn over the scene rather than added to it, so its
 *  middle is truly dark. */
const drawShadowOrb = () =>
    paint(64, 64, (g) => {
        const halo = g.createRadialGradient(32, 32, 12, 32, 32, 32);
        halo.addColorStop(0, 'rgba(139,92,255,0.95)');
        halo.addColorStop(0.45, 'rgba(110,60,210,0.5)');
        halo.addColorStop(1, 'rgba(60,20,120,0)');
        g.fillStyle = halo;
        g.fillRect(0, 0, 64, 64);
        const core = g.createRadialGradient(30, 30, 0, 32, 32, 15);
        core.addColorStop(0, 'rgba(5,1,10,1)');
        core.addColorStop(0.8, 'rgba(26,12,44,1)');
        core.addColorStop(1, 'rgba(60,30,100,1)');
        g.fillStyle = core;
        g.beginPath();
        g.arc(32, 32, 15, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(195,155,255,0.9)';
        g.lineWidth = 1.5;
        g.stroke();
    });

/** A bright star in a pink glow: a comet's head, and the starburst where it lands. */
const drawComet = () =>
    paint(64, 64, (g) => {
        glowAt(g, 32, 32, 31, '255,154,240', 0.6);
        g.shadowColor = 'rgba(166,240,255,1)';
        g.shadowBlur = 8;
        g.fillStyle = '#ffffff';
        starPath(g, 32, 32, 28, 5);
        g.fill();
        g.fillStyle = 'rgba(255,220,250,0.9)';
        starPath(g, 32, 32, 14, 3, Math.PI / 4);
        g.fill();
    });

/** A small white star, tinted for a comet's trail and a starburst's twinkles. */
const drawStar = () =>
    paint(32, 32, (g) => {
        glowAt(g, 16, 16, 15, '255,255,255', 0.45);
        g.fillStyle = '#ffffff';
        starPath(g, 16, 16, 14, 3);
        g.fill();
    });

/** A tongue of flame, pointing up, hottest low in its middle. */
const drawFlame = () =>
    paint(24, 36, (g) => {
        const heat = g.createRadialGradient(12, 26, 0, 12, 24, 16);
        heat.addColorStop(0, 'rgba(255,255,255,1)');
        heat.addColorStop(0.6, 'rgba(255,255,255,0.75)');
        heat.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = heat;
        g.beginPath();
        g.moveTo(12, 1);
        g.bezierCurveTo(19, 12, 23, 20, 20, 28);
        g.quadraticCurveTo(12, 37, 4, 28);
        g.bezierCurveTo(1, 20, 5, 12, 12, 1);
        g.fill();
    });

/** A droplet, pointing up. */
const drawDrop = () =>
    paint(16, 22, (g) => {
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.moveTo(8, 1);
        g.bezierCurveTo(10, 7, 15, 11, 15, 15);
        g.arc(8, 15, 7, 0, Math.PI);
        g.bezierCurveTo(1, 11, 6, 7, 8, 1);
        g.fill();
    });

/** A leaf pointing right, its midrib darker so a tint shows it. */
const drawLeaf = () =>
    paint(32, 16, (g) => {
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(1, 8);
        g.quadraticCurveTo(14, -3, 31, 8);
        g.quadraticCurveTo(14, 19, 1, 8);
        g.fill();
        g.strokeStyle = 'rgb(120,120,120)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(3, 8);
        g.lineTo(28, 8);
        g.stroke();
    });

/** A lumpy puff of smoke, from a few soft blobs. */
const drawPuff = () =>
    paint(48, 48, (g) => {
        const blobs = [
            [24, 26, 15],
            [16, 22, 10],
            [32, 21, 11],
            [22, 15, 9],
            [30, 31, 10],
        ] as const;
        for (const [x, y, r] of blobs) {
            const blob = g.createRadialGradient(x, y, 0, x, y, r);
            blob.addColorStop(0, 'rgba(255,255,255,0.7)');
            blob.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = blob;
            g.beginPath();
            g.arc(x, y, r, 0, Math.PI * 2);
            g.fill();
        }
    });

/** One mark a blade or claw leaves, running right from `x0` to `x1`, bowed a little, widest in
 *  its middle at `width`. */
const streak = (g: CanvasRenderingContext2D, x0: number, x1: number, y: number, width: number) => {
    const mid = (x0 + x1) / 2;
    g.beginPath();
    g.moveTo(x0, y);
    g.quadraticCurveTo(mid, y - 12 - width, x1, y);
    g.quadraticCurveTo(mid, y - 12 + width, x0, y);
    g.fill();
};

/** Three claw marks side by side, for a blow struck up close, or one long slash, for a long
 *  weapon's: glowing, or (`core`) only their thin, white-hot middles, laid over the glow. */
const CLAW_WIDTH = 128;
const SLASH_WIDTH = 160;
const drawMarks = (width: number, height: number, ys: readonly number[], thick: number, core: boolean) =>
    paint(width, height, (g) => {
        g.fillStyle = '#ffffff';
        if (!core) {
            g.shadowColor = '#ffffff';
            g.shadowBlur = 10;
        }
        for (const y of ys) streak(g, 8, width - 8, y, core ? thick * 0.35 : thick);
    });

/** A soft ring, widened and faded for a wave. Its radius is `WAVE` texture pixels. */
const WAVE = 60;
const drawWave = () =>
    paint(WAVE * 2 + 16, WAVE * 2 + 16, (g) => {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 5;
        g.shadowColor = '#ffffff';
        g.shadowBlur = 6;
        g.beginPath();
        g.arc(WAVE + 8, WAVE + 8, WAVE, 0, Math.PI * 2);
        g.stroke();
    });

/** Paints every effect's texture, once per stage, as it is made. */
export const paintEffects = (scene: Phaser.Scene) => {
    const textures: Record<string, () => HTMLCanvasElement> = {
        'cp-fx-fireball': drawFireball,
        'cp-fx-water-orb': drawWaterOrb,
        'cp-fx-shadow-orb': drawShadowOrb,
        'cp-fx-comet': drawComet,
        'cp-fx-star': drawStar,
        'cp-fx-flame': drawFlame,
        'cp-fx-drop': drawDrop,
        'cp-fx-leaf': drawLeaf,
        'cp-fx-puff': drawPuff,
        'cp-fx-claw': () => drawMarks(CLAW_WIDTH, 96, [30, 50, 70], 6.5, false),
        'cp-fx-claw-core': () => drawMarks(CLAW_WIDTH, 96, [30, 50, 70], 6.5, true),
        'cp-fx-slash': () => drawMarks(SLASH_WIDTH, 48, [30], 8, false),
        'cp-fx-slash-core': () => drawMarks(SLASH_WIDTH, 48, [30], 8, true),
        'cp-fx-wave': drawWave,
    };
    for (const [key, draw] of Object.entries(textures)) scene.textures.addCanvas(key, draw());
};

/** Strokes a line through `points` in the graphics' current line style. */
const polyline = (g: Phaser.GameObjects.Graphics, points: readonly Point[]) => {
    g.beginPath();
    points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
    g.strokePath();
};

/** What a shot looks like in flight. */
type ShotLook = {
    /** What flies, one image each. */
    heads: { texture: string; scale: number; origin?: number; tint?: number; dark?: boolean }[];
    /** How high it arcs over the line, as a share of the distance it flies. */
    arc?: number;
    /** How far it weaves to either side of the line, in design pixels. */
    weave?: number;
    /** How far its heads circle the line as they fly, in design pixels: leaves spiralling. */
    orbit?: number;
    /** How many turns each head spins in flight; without, it faces the way it flies. */
    spin?: number;
    /** The trail it leaves, and how long the trail's last particles live. */
    trail: { texture: string; life: number; config: Burst };
};

const ADD = Phaser.BlendModes.ADD;
const FADE = { start: 1, end: 0 };

/** Each element's shot; `u` is device pixels per design pixel. */
const shotLook = (element: Element | null, u: number, palette: readonly number[]): ShotLook => {
    switch (element) {
        case 'fire': {
            const c = COLOURS.fire;
            return {
                heads: [{ texture: 'cp-fx-fireball', scale: 0.85 * u, origin: FIREBALL_CORE }],
                arc: 0.06,
                trail: {
                    texture: 'cp-spark',
                    life: 420,
                    config: { frequency: 8, quantity: 2, lifespan: { min: 200, max: 420 }, speed: { min: 15 * u, max: 60 * u }, gravityY: -160 * u, scale: { start: 0.6 * u, end: 0 }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: ADD },
                },
            };
        }
        case 'water': {
            const c = COLOURS.water;
            return {
                heads: [{ texture: 'cp-fx-water-orb', scale: 0.9 * u }],
                arc: 0.14,
                trail: {
                    texture: 'cp-fx-drop',
                    life: 520,
                    config: { frequency: 12, lifespan: { min: 300, max: 520 }, speed: { min: 5 * u, max: 30 * u }, angle: { min: 60, max: 120 }, gravityY: 700 * u, scale: { start: 0.65 * u, end: 0.3 * u }, alpha: { start: 0.95, end: 0 }, tint: [c[0], c[1], c[2]], blendMode: ADD },
                },
            };
        }
        case 'nature': {
            const c = COLOURS.nature;
            return {
                heads: [c[1], c[2], c[0]].map((tint) => ({ texture: 'cp-fx-leaf', scale: 1.15 * u, tint })),
                arc: 0.04,
                orbit: 24,
                spin: 3,
                trail: {
                    texture: 'cp-spark',
                    life: 600,
                    config: { frequency: 14, lifespan: { min: 300, max: 600 }, speed: { min: 5 * u, max: 25 * u }, gravityY: -30 * u, scale: { start: 0.42 * u, end: 0 }, alpha: FADE, tint: [c[0], c[1], c[2]], blendMode: ADD },
                },
            };
        }
        case 'shadow':
            return {
                heads: [{ texture: 'cp-fx-shadow-orb', scale: 1 * u, dark: true }],
                arc: 0.03,
                weave: 10,
                trail: {
                    texture: 'cp-fx-puff',
                    life: 600,
                    config: { frequency: 10, lifespan: { min: 320, max: 600 }, speed: { min: 6 * u, max: 26 * u }, scale: { start: 0.55 * u, end: 1.3 * u }, alpha: { start: 0.9, end: 0 }, tint: SHADOW_TRAIL, blendMode: Phaser.BlendModes.NORMAL },
                },
            };
        case 'cosmic':
            return {
                heads: [{ texture: 'cp-fx-comet', scale: 0.85 * u }],
                spin: 2,
                trail: {
                    texture: 'cp-fx-star',
                    life: 520,
                    config: { frequency: 12, quantity: 2, lifespan: { min: 260, max: 520 }, speed: { min: 8 * u, max: 40 * u }, scale: { start: 0.55 * u, end: 0 }, rotate: { min: 0, max: 360 }, alpha: FADE, tint: [...COLOURS.cosmic], blendMode: ADD },
                },
            };
        default:
            // A pet without an element (and lightning, which never flies) shoots a glowing mote in
            // its show's colours.
            return {
                heads: [{ texture: 'cp-spark', scale: 1.1 * u, tint: palette[0] }],
                trail: {
                    texture: 'cp-spark',
                    life: 360,
                    config: { frequency: 14, lifespan: { min: 200, max: 360 }, speed: { min: 10 * u, max: 40 * u }, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [...palette], blendMode: ADD },
                },
            };
    }
};

/** What the stage lends its effects. */
export type EffectHost = {
    scene: Phaser.Scene;
    /** Device pixels per CSS pixel. */
    k: number;
    /** Runs `then` after `ms` of the stage's own time, unless the stage wakes from a hidden tab
     *  first. */
    later(ms: number, then: () => void): void;
    /** Fires `count` particles at once from a point, then clears the emitter away. */
    emit(x: number, y: number, texture: string, count: number, config: Burst, lifeMs: number): void;
    /** Keeps an effect in hand until it ends, so a stage woken from a hidden tab can clear it. */
    own<T extends GameObject>(object: T): T;
};

/**
 * Draws the strikes' effects. Each is named for what it is (`fire:shot`, `electric:bolt`,
 * `water:impact`, `nature:mark` and so on), and each is sized by the pet it leaves or lands on, so
 * a pet on a team battle's small tile is hit by a smaller fireball than a duel's. What an effect
 * sets off later goes through the stage's `later`, so a stage woken from a hidden tab drops it;
 * clearing an effect away does not, so nothing outlives its moment.
 */
export class StrikeEffects {
    private readonly host: EffectHost;

    constructor(host: EffectHost) {
        this.host = host;
    }

    private get scene() {
        return this.host.scene;
    }

    /** Device pixels per design pixel for a pet `size` stage pixels across: effects are designed
     *  around a pet 110 CSS pixels across, and shrink or grow with it, within reason. */
    private unit(size: number) {
        const { k } = this.host;
        return Math.min(1.4 * k, Math.max(0.5 * k, size / 110));
    }

    /** Clears `objects` away `ms` from now, and any tween still moving them. */
    private spend(objects: GameObject | GameObject[], ms: number) {
        this.scene.time.delayedCall(ms, () => {
            for (const object of [objects].flat()) {
                this.scene.tweens.killTweensOf(object);
                object.destroy();
            }
        });
    }

    /** Runs `step` with its progress, 0 to 1, over `ms`, for as long as `owner` lasts. */
    private drive(owner: GameObject, ms: number, ease: string, step: (t: number) => void) {
        const progress = { t: 0 };
        step(0);
        this.scene.tweens.add({ targets: progress, t: 1, duration: ms, ease, onUpdate: () => step(progress.t) });
        owner.once('destroy', () => this.scene.tweens.killTweensOf(progress));
    }

    /** Fires `count` particles of `texture` from `at`. */
    private burst(at: Point, texture: string, count: number, config: Burst, lifeMs: number) {
        this.host.emit(at.x, at.y, texture, Math.round(count), config, lifeMs);
    }

    /** A glow that swells and fades at once: the heat of a blow, or lightning's flash. */
    private flash(at: Point, colour: number, scale: number, ms: number, name = '') {
        const glow = this.host.own(this.scene.add.image(at.x, at.y, 'cp-spark')).setTint(colour).setBlendMode(ADD).setScale(scale * 0.3).setDepth(5.1).setName(name);
        this.scene.tweens.add({ targets: glow, scale, alpha: 0, duration: ms, ease: 'Quad.Out' });
        this.spend(glow, ms);
    }

    /** A ring widening to `radius` stage pixels as it fades; `squash` flattens it into a splash. */
    private wave(at: Point, colour: number, radius: number, ms: number, squash = 1) {
        const ring = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-wave')).setTint(colour).setBlendMode(ADD).setScale(0.1, 0.1 * squash).setDepth(5);
        this.scene.tweens.add({ targets: ring, scaleX: radius / WAVE, scaleY: (radius * squash) / WAVE, alpha: 0, duration: ms, ease: 'Cubic.Out' });
        this.spend(ring, ms);
    }

    /**
     * A shot from `from` that lands on `to` `flightMs` from now: a fireball arcing a little, a
     * water orb lobbed high and dripping, three leaves spiralling round the line, a shadow orb
     * weaving in its own smoke, a spinning comet trailing stars, or a mote in the show's colours.
     * It is spent as it lands; its trail stops there and its last particles fade.
     */
    shot(element: Element | null, from: Point, to: Point, flightMs: number, size: number, palette: readonly number[]) {
        const { scene } = this;
        const u = this.unit(size);
        const look = shotLook(element, u, palette);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy) || 1;
        // Square to the line, for weaving and spiralling.
        const nx = -dy / dist;
        const ny = dx / dist;
        const heads = look.heads.map((head) =>
            this.host
                .own(scene.add.image(from.x, from.y, head.texture))
                .setOrigin(head.origin ?? 0.5, 0.5)
                .setScale(head.scale)
                .setTint(head.tint ?? 0xffffff)
                .setBlendMode(head.dark ? Phaser.BlendModes.NORMAL : ADD)
                .setDepth(5.2)
                .setName(`${element ?? 'neutral'}:shot`),
        );
        // The trail follows the middle of the shot, wherever its heads circle.
        const middle = { x: from.x, y: from.y };
        const trail = this.host.own(scene.add.particles(0, 0, look.trail.texture, { ...look.trail.config, follow: middle })).setDepth(5);
        const { arc = 0, weave = 0, orbit = 0, spin = 0 } = look;
        const path = (t: number) => {
            const side = weave * u * Math.sin(t * Math.PI * 3) * (1 - t);
            const lift = arc * dist * Math.sin(Math.PI * t);
            return { x: from.x + dx * t + nx * side, y: from.y + dy * t + ny * side - lift };
        };
        this.drive(heads[0]!, flightMs, 'Linear', (t) => {
            const here = path(t);
            const before = path(Math.min(t, 0.95));
            const after = path(Math.min(t, 0.95) + 0.05);
            const heading = Math.atan2(after.y - before.y, after.x - before.x);
            middle.x = here.x;
            middle.y = here.y;
            heads.forEach((head, i) => {
                const turn = t * Math.PI * 4 + (i * Math.PI * 2) / heads.length;
                const r = orbit * u * (1 - 0.6 * t);
                head.setPosition(here.x + nx * r * Math.sin(turn), here.y + ny * r * Math.sin(turn) - r * 0.45 * Math.cos(turn));
                head.setRotation(spin ? t * spin * Math.PI * 2 + i * 2 : heading);
                // A leaf circling toward the viewer grows a little, and shrinks going away.
                if (orbit) head.setScale(look.heads[i]!.scale * (1 + 0.25 * Math.cos(turn)));
            });
        });
        this.spend(heads, flightMs);
        scene.time.delayedCall(flightMs, () => trail.stop());
        this.spend(trail, flightMs + look.trail.life);
    }

    /** A jagged line from `from` to `to`, kinked at random a little to either side. */
    private jagged(from: Point, to: Point, u: number): Point[] {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy) || 1;
        const steps = Math.max(4, Math.round(dist / (24 * u)));
        const kink = Math.min(16 * u, dist * 0.12);
        const points = [from];
        for (let i = 1; i < steps; i++) {
            const t = i / steps;
            const off = (Math.random() * 2 - 1) * kink;
            points.push({ x: from.x + dx * t - (dy / dist) * off, y: from.y + dy * t + (dx / dist) * off });
        }
        points.push(to);
        return points;
    }

    /** Lightning along `points`: a violet glow, a yellow body and a white core. */
    private lightning(g: Phaser.GameObjects.Graphics, points: Point[], u: number, strength: number) {
        const c = COLOURS.electric;
        g.lineStyle(12 * u, c[3], 0.35 * strength);
        polyline(g, points);
        g.lineStyle(5 * u, c[1], 0.9 * strength);
        polyline(g, points);
        g.lineStyle(2 * u, c[0], strength);
        polyline(g, points);
    }

    /** Lightning, which does not fly: a jagged bolt leaps from `from` to `to` at once, with two
     *  forks, flickers as it is drawn again on new paths, and is gone. */
    bolt(from: Point, to: Point, size: number) {
        const u = this.unit(size);
        const g = this.host.own(this.scene.add.graphics()).setBlendMode(ADD).setDepth(5.2).setName('electric:bolt');
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        const dist = Math.hypot(to.x - from.x, to.y - from.y);
        const draw = (strength: number) => {
            g.clear();
            const main = this.jagged(from, to, u);
            this.lightning(g, main, u, strength);
            for (const side of [-1, 1]) {
                const at = main[1 + Math.floor(Math.random() * (main.length - 2))]!;
                const turn = angle + side * (0.4 + Math.random() * 0.5);
                const length = dist * (0.12 + Math.random() * 0.14);
                const end = { x: at.x + Math.cos(turn) * length, y: at.y + Math.sin(turn) * length };
                this.lightning(g, this.jagged(at, end, u * 0.6), u * 0.55, strength * 0.8);
            }
        };
        draw(1);
        for (let i = 1; i < FLICKERS; i++) this.host.later(i * FLICKER_MS, () => draw(i % 2 === 1 ? 0.5 : 1));
        this.spend(g, FLICKERS * FLICKER_MS);
        this.flash(from, COLOURS.electric[1], 1.6 * u, 140);
    }

    /** Lightning gathering round a pet as it rears back: sparks crackling about it until `ms`
     *  from now, when it lets fly. */
    charge(at: Point, size: number, ms: number) {
        const u = this.unit(size);
        const c = COLOURS.electric;
        const near = { min: -0.35 * size, max: 0.35 * size };
        const sparks = this.host
            .own(
                this.scene.add.particles(at.x, at.y, 'cp-spark', {
                    x: near,
                    y: near,
                    frequency: 30,
                    quantity: 2,
                    lifespan: { min: 90, max: 180 },
                    speed: { min: 30 * u, max: 110 * u },
                    scale: { start: 0.35 * u, end: 0 },
                    alpha: FADE,
                    tint: [c[0], c[1], c[3]],
                    blendMode: ADD,
                }),
            )
            .setDepth(5)
            .setName('electric:charge');
        this.scene.time.delayedCall(ms, () => sparks.stop());
        this.spend(sparks, ms + 200);
    }

    /**
     * A long weapon's sweep: a bright arc swung forward over the top from `from`, coming down on
     * `to` at the end of `ms` with a fading trail behind it, and fading as the blow lands.
     */
    swipe(element: Element | null, from: Point, to: Point, ms: number, size: number, palette: readonly number[]) {
        const u = this.unit(size);
        const colour = element ? EDGE[element] : (palette[0] ?? 0xffffff);
        const g = this.host.own(this.scene.add.graphics()).setBlendMode(ADD).setDepth(5.1).setName(`${element ?? 'neutral'}:swipe`);
        // The circle through both ends that bows upward by a fifth of the way between them, but
        // never higher than half a pet; its middle lies below the line between them.
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const chord = Math.hypot(dx, dy) || 1;
        const up = dx / chord > 0 ? { x: dy / chord, y: -dx / chord } : { x: -dy / chord, y: dx / chord };
        const bow = Math.min(chord * 0.2, size * 0.5);
        const radius = (chord * chord) / (8 * bow) + bow / 2;
        const centre = { x: (from.x + to.x) / 2 - up.x * (radius - bow), y: (from.y + to.y) / 2 - up.y * (radius - bow) };
        const start = Math.atan2(from.y - centre.y, from.x - centre.x);
        let sweep = Math.atan2(to.y - centre.y, to.x - centre.x) - start;
        if (sweep > Math.PI) sweep -= Math.PI * 2;
        if (sweep < -Math.PI) sweep += Math.PI * 2;
        this.drive(g, ms, 'Quad.In', (t) => {
            // Its head runs a little past the victim; its trail reaches back most of the way.
            const head = start + sweep * 1.1 * t;
            const tail = head - sweep * 0.75 * Math.min(1, 0.25 + t);
            g.clear();
            const pieces = 12;
            for (let i = 0; i < pieces; i++) {
                const a0 = tail + ((head - tail) * i) / pieces;
                const a1 = tail + ((head - tail) * (i + 1)) / pieces;
                const w = (i + 1) / pieces;
                for (const [width, tint, alpha] of [
                    [22 * u * w, colour, 0.6 * w],
                    [6 * u * w, 0xffffff, 0.95 * w],
                ] as const) {
                    g.lineStyle(width, tint, alpha);
                    g.beginPath();
                    g.arc(centre.x, centre.y, radius, a0, a1, sweep < 0);
                    g.strokePath();
                }
            }
        });
        this.scene.tweens.add({ targets: g, alpha: 0, delay: ms, duration: 180 });
        this.spend(g, ms + 180);
    }

    /**
     * The mark a weapon leaves across its victim as the blow lands, slanting down and away from
     * the attacker: three claw marks up close, one long slash at the end of a long weapon's
     * sweep. It slices in along its length, then fades.
     */
    mark(element: Element | null, at: Point, size: number, ux: number, uy: number, show: StrikeShow) {
        const reach = show.delivery === 'reach';
        const colour = element ? EDGE[element] : (show.palette[0] ?? 0xffffff);
        const facing = ux < 0 ? -1 : 1;
        const angle = Math.atan2(uy, ux) + facing * 0.75;
        const length = size * (reach ? 1.4 : 1.25) * Math.sqrt(show.power);
        const texture = reach ? 'cp-fx-slash' : 'cp-fx-claw';
        const scale = length / (reach ? SLASH_WIDTH : CLAW_WIDTH);
        const start = { x: at.x - (Math.cos(angle) * length) / 2, y: at.y - (Math.sin(angle) * length) / 2 };
        const layers = [
            this.host.own(this.scene.add.image(start.x, start.y, texture)).setTint(colour).setName(`${element ?? 'neutral'}:mark`),
            this.host.own(this.scene.add.image(start.x, start.y, `${texture}-core`)),
        ];
        for (const layer of layers) {
            layer.setOrigin(0, 0.5).setRotation(angle).setFlipY(facing < 0).setBlendMode(ADD).setDepth(5.2).setScale(scale * 0.1, scale);
            this.scene.tweens.add({ targets: layer, scaleX: scale, duration: 70, ease: 'Quad.Out' });
            this.scene.tweens.add({ targets: layer, alpha: 0, delay: 120, duration: 240 });
        }
        this.spend(layers, 380);
    }

    /**
     * The burst where a blow lands on a pet `size` across, in the attacker's element and as big
     * as the show's power: an advantage, a critical hit or a knockout makes it bigger, and a blow
     * that did no damage only fizzles. Returns false for a pet without an element, whose burst
     * the stage draws in its show's colours.
     */
    hit(element: Element | null, at: Point, size: number, show: StrikeShow): boolean {
        if (!element) return false;
        const u = this.unit(size);
        const p = show.power;
        // Particles grow more slowly than they multiply, so a big burst is fuller, not blurrier.
        const grown = Math.sqrt(p);
        const name = `${element}:impact`;
        const c = COLOURS[element];
        const around = { min: 0, max: 360 };
        switch (element) {
            case 'fire':
                // A pop of orange heat (orange, so the struck pet's own white flash does not wash it
                // out), tongues of flame licking up out of it, and embers flung wide that drift up as
                // they cool.
                this.flash(at, c[2], 2.2 * u * p, 220, name);
                this.burst(at, 'cp-fx-flame', 16 * p, { lifespan: { min: 350, max: 700 }, speed: { min: 80 * u * p, max: 300 * u * p }, angle: { min: -175, max: -5 }, gravityY: -380 * u, scale: { start: 1.5 * u * grown, end: 0.2 * u }, alpha: FADE, tint: [c[0], c[1], c[2]], blendMode: ADD }, 600);
                this.burst(at, 'cp-spark', 24 * p, { lifespan: { min: 450, max: 900 }, speed: { min: 140 * u * p, max: 480 * u * p }, angle: around, gravityY: -80 * u, scale: { start: 0.42 * u, end: 0 }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: ADD }, 900);
                if (show.landed) this.wave(at, c[2], 80 * u * p, show.shake > 0 ? 460 : 340);
                break;
            case 'water':
                // A splash: a flat crown of water and a ring, droplets thrown up that fall back
                // under their own weight, and a fine spray hanging in the air.
                this.flash(at, c[1], 1.6 * u * p, 180, name);
                if (show.landed) {
                    this.wave(at, c[1], 95 * u * p, 440, 0.42);
                    this.wave(at, c[2], 55 * u * p, 360);
                }
                this.burst(at, 'cp-fx-drop', 26 * p, { lifespan: { min: 500, max: 850 }, speed: { min: 200 * u * p, max: 480 * u * p }, angle: { min: -165, max: -15 }, gravityY: 1100 * u, scale: { start: 0.95 * u * grown, end: 0.5 * u }, alpha: { start: 1, end: 0.1 }, tint: [c[0], c[1], c[2]], blendMode: ADD }, 850);
                this.burst(at, 'cp-spark', 12 * p, { lifespan: { min: 350, max: 600 }, speed: { min: 40 * u * p, max: 170 * u * p }, angle: around, scale: { start: 0.4 * u, end: 1.4 * u }, alpha: { start: 0.6, end: 0 }, tint: [c[0], c[1]], blendMode: ADD }, 600);
                break;
            case 'electric':
                // A bright flash, sparks crackling off in every direction, and small arcs of
                // lightning playing over the pet.
                this.flash(at, c[0], 3 * u * p, 140, name);
                this.burst(at, 'cp-spark', 30 * p, { lifespan: { min: 120, max: 320 }, speed: { min: 240 * u * p, max: 620 * u * p }, angle: around, scale: { start: 0.3 * u, end: 0 }, alpha: FADE, tint: [c[0], c[1], c[3]], blendMode: ADD }, 320);
                this.burst(at, 'cp-shard', 8 * p, { lifespan: { min: 160, max: 320 }, speed: { min: 200 * u * p, max: 460 * u * p }, angle: around, rotate: around, scale: { start: 0.45 * u, end: 0.1 * u }, alpha: FADE, tint: [c[1], c[2]], blendMode: ADD }, 320);
                if (show.landed) {
                    this.crackle(at, size, u);
                    this.wave(at, c[3], 70 * u * p, 320);
                }
                break;
            case 'nature':
                // A burst of leaves that flutter down, and spores drifting up and winking out.
                this.flash(at, c[2], 1.8 * u * p, 200, name);
                this.burst(at, 'cp-fx-leaf', 18 * p, { lifespan: { min: 600, max: 1000 }, speed: { min: 140 * u * p, max: 400 * u * p }, angle: around, gravityY: 260 * u, rotate: around, scale: { start: 1.25 * u * grown, end: 0.7 * u }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: ADD }, 1000);
                this.burst(at, 'cp-spark', 16 * p, { lifespan: { min: 700, max: 1200 }, speed: { min: 30 * u * p, max: 130 * u * p }, angle: around, gravityY: -50 * u, scale: { start: 0.4 * u, end: 0.15 * u }, alpha: FADE, tint: [c[0], c[1]], blendMode: ADD }, 1200);
                if (show.landed) this.wave(at, c[3], 75 * u * p, 380);
                break;
            case 'shadow': {
                // Darkness swells over the pet and fades, black smoke billows from it, and dark
                // tendrils lash out and draw back.
                const dark = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-shadow-orb')).setScale(0.4 * u).setDepth(5.1).setName(name);
                this.scene.tweens.add({ targets: dark, scale: 2.2 * u * p, alpha: 0, duration: 300, ease: 'Cubic.Out' });
                this.spend(dark, 300);
                this.burst(at, 'cp-fx-puff', 16 * p, { lifespan: { min: 550, max: 900 }, speed: { min: 40 * u * p, max: 190 * u * p }, angle: around, gravityY: -40 * u, scale: { start: 0.8 * u * grown, end: 2 * u * grown }, alpha: { start: 0.9, end: 0 }, tint: [...SMOKE, ...SHADOW_TRAIL], blendMode: Phaser.BlendModes.NORMAL }, 900);
                this.burst(at, 'cp-spark', 14 * p, { lifespan: { min: 300, max: 600 }, speed: { min: 100 * u * p, max: 320 * u * p }, angle: around, scale: { start: 0.3 * u, end: 0 }, alpha: FADE, tint: [c[1], c[2]], blendMode: ADD }, 600);
                if (show.landed) {
                    this.tendrils(at, size * grown, u);
                    this.wave(at, c[2], 75 * u * p, 400);
                }
                break;
            }
            case 'cosmic': {
                // A star flaring and turning as it fades, star shards flung out, twinkles left
                // hanging where it struck, and two rings.
                const star = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-comet')).setBlendMode(ADD).setScale(0.3 * u).setDepth(5.1).setName(name);
                this.scene.tweens.add({ targets: star, scale: 2.4 * u * p, angle: 60, alpha: 0, duration: 320, ease: 'Cubic.Out' });
                this.spend(star, 320);
                this.burst(at, 'cp-fx-star', 20 * p, { lifespan: { min: 400, max: 700 }, speed: { min: 170 * u * p, max: 480 * u * p }, angle: around, rotate: around, scale: { start: 0.9 * u * grown, end: 0 }, alpha: FADE, tint: [...c], blendMode: ADD }, 700);
                const near = { min: -0.5 * size, max: 0.5 * size };
                this.burst(at, 'cp-fx-star', 10 * p, { x: near, y: near, lifespan: { min: 700, max: 1100 }, speed: { min: 10 * u, max: 50 * u }, scale: { start: 0.6 * u, end: 0.25 * u }, alpha: { values: [0, 1, 0.15, 1, 0] }, tint: [...c], blendMode: ADD }, 1100);
                if (show.landed) {
                    this.wave(at, c[2], 85 * u * p, 420);
                    this.wave(at, c[1], 55 * u * p, 560);
                }
                break;
            }
        }
        return true;
    }

    /** Small arcs of lightning playing over a struck pet, drawn again twice, then gone. */
    private crackle(at: Point, size: number, u: number) {
        const c = COLOURS.electric;
        const g = this.host.own(this.scene.add.graphics()).setBlendMode(ADD).setDepth(5.1).setName('electric:arcs');
        const draw = () => {
            g.clear();
            for (let arc = 0; arc < 4; arc++) {
                const start = Math.random() * Math.PI * 2;
                const r = size * (0.42 + Math.random() * 0.18);
                const points = Array.from({ length: 6 }, (_, j) => {
                    const angle = start + j * 0.17;
                    const out = r * (0.85 + Math.random() * 0.3);
                    return { x: at.x + Math.cos(angle) * out, y: at.y + Math.sin(angle) * out };
                });
                g.lineStyle(5 * u, c[3], 0.45);
                polyline(g, points);
                g.lineStyle(1.8 * u, c[0], 1);
                polyline(g, points);
            }
        };
        draw();
        this.host.later(60, draw);
        this.host.later(120, draw);
        this.spend(g, 190);
    }

    /** Dark tendrils lashing out from a struck pet as far as `reach`, tapering, and drawing back. */
    private tendrils(at: Point, reach: number, u: number) {
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.1).setName('shadow:tendrils');
        const arms = Array.from({ length: 6 }, (_, i) => ({
            angle: (i / 6) * Math.PI * 2 + Math.random() * 0.6,
            length: reach * (0.6 + Math.random() * 0.35),
            phase: Math.random() * Math.PI * 2,
        }));
        const joints = 8;
        this.drive(g, 150, 'Cubic.Out', (grow) => {
            g.clear();
            for (const arm of arms) {
                const cos = Math.cos(arm.angle);
                const sin = Math.sin(arm.angle);
                const points = Array.from({ length: joints + 1 }, (_, j) => {
                    const along = (arm.length * grow * j) / joints;
                    const bend = Math.sin(j * 0.9 + arm.phase) * 7 * u * (j / joints);
                    return { x: at.x + cos * along - sin * bend, y: at.y + sin * along + cos * bend };
                });
                for (let j = 0; j < joints; j++) {
                    const a = points[j]!;
                    const b = points[j + 1]!;
                    const taper = 1 - j / joints;
                    g.lineStyle(8 * u * taper, SMOKE[0]!, 0.9);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                    g.lineStyle(2.6 * u * taper, COLOURS.shadow[1], 0.95);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                }
            }
        });
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 200, duration: 240 });
        this.spend(g, 460);
    }
}
