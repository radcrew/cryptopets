// How a blow looks on the battle stage (`stage.ts`), by its attacker's element. As the attacker
// gathers itself its element rises off it, and a rune circle turns under the feet of a pet that
// casts or shoots. A shot flies (a fireball streaming flame, a water orb shedding drops and bubbles,
// spiralling leaves and petals, a shadow orb in violet fire, or a comet trailing stars; lightning does
// not fly, it leaps), a weapon leaves its mark and a long one sweeps, and where the blow lands each
// element finishes it its own way: a column of fire erupts, a geyser bursts up, lightning falls from
// the sky, thorned vines whip up out of the floor, a void swirls shut, or stars fall. Every finisher
// leaves a shockwave flat on the floor, and a critical hit blooms in the element's light. A pet
// without traits strikes in the neutral colours its show already chose. Every texture is painted
// here in code. Like the stage, this is only ever reached through the stage's dynamic import, so
// Phaser stays in a battle's own chunk.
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
/** The colour a weapon's mark, a long weapon's sweep and a rune circle glow in. */
const EDGE: Record<Element, number> = { fire: 0xff8a3c, water: 0x5ad8ff, electric: 0xffe94a, nature: 0x7dff6a, shadow: 0xa66bff, cosmic: 0xff9af0 };
/** Shadow's smoke, drawn over the scene rather than added to it, so it darkens what it covers. */
const SMOKE = [0x0c0614, 0x1a0f2a, 0x2a1840];
/** A shadow orb's trail, a deeper violet than its smoke so it shows against the night. */
const SHADOW_TRAIL = [0x2a1840, 0x3d2266, 0x52308a];
/** The flowers among nature's leaves. */
const PETALS = [0xffc4e6, 0xff9fd2, 0xfff0f8];
/** Violet fire, for shadow. */
const VIOLET_FIRE = [0xe2ccff, 0xa66bff, 0x6b3fd6];

/** Lightning is drawn this many times on a new path, this often, then is gone. */
const FLICKER_MS = 55;
const FLICKERS = 5;

/** How flat a circle on the floor looks from the camera: its height over its width. */
const FLAT = 0.42;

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

const TAU = Math.PI * 2;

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
        g.arc(70, 28, 17, 0, TAU);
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
        g.arc(32, 32, 18, 0, TAU);
        g.fill();
        g.strokeStyle = 'rgba(230,251,255,0.9)';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.ellipse(25, 24, 6, 3.5, -0.6, 0, TAU);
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
        g.arc(32, 32, 15, 0, TAU);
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

/** A tongue of flame, pointing up: solid, so a tint shows its colour on a pale floor, with a soft
 *  edge and a paler heart. */
const drawFlame = () =>
    paint(32, 44, (g) => {
        const tongue = () => {
            g.beginPath();
            g.moveTo(16, 3);
            g.bezierCurveTo(24, 14, 28, 24, 25, 33);
            g.quadraticCurveTo(16, 43, 7, 33);
            g.bezierCurveTo(4, 24, 9, 14, 16, 3);
        };
        g.shadowColor = 'rgba(255,255,255,0.9)';
        g.shadowBlur = 5;
        g.fillStyle = 'rgba(255,255,255,0.92)';
        tongue();
        g.fill();
        g.shadowBlur = 0;
        const heart = g.createRadialGradient(16, 32, 0, 16, 30, 9);
        heart.addColorStop(0, 'rgba(255,255,255,1)');
        heart.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = heart;
        g.fillRect(0, 0, 32, 44);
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

/** A bubble: a thin bright skin with a glint. */
const drawBubble = () =>
    paint(32, 32, (g) => {
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.beginPath();
        g.arc(16, 16, 12, 0, TAU);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.95)';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.ellipse(11, 11, 3.5, 2, -0.7, 0, TAU);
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

/** A blossom's petal, notched at its tip. */
const drawPetal = () =>
    paint(20, 14, (g) => {
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(1, 7);
        g.bezierCurveTo(6, 0, 15, 0, 19, 4);
        g.lineTo(16, 7);
        g.lineTo(19, 10);
        g.bezierCurveTo(15, 14, 6, 14, 1, 7);
        g.fill();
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
            g.arc(x, y, r, 0, TAU);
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
        g.arc(WAVE + 8, WAVE + 8, WAVE, 0, TAU);
        g.stroke();
    });

/** A magic circle, white so each element tints it: two rings with runes between them, a
 *  six-pointed star inside and a small ring at its heart. Its radius is `RUNE` texture pixels. */
const RUNE = 118;
const drawRune = () =>
    paint(256, 256, (g) => {
        const c = 128;
        glowAt(g, c, c, 120, '255,255,255', 0.22);
        g.strokeStyle = '#ffffff';
        g.fillStyle = '#ffffff';
        g.shadowColor = '#ffffff';
        g.shadowBlur = 8;
        g.lineWidth = 5;
        g.beginPath();
        g.arc(c, c, RUNE, 0, TAU);
        g.stroke();
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(c, c, 96, 0, TAU);
        g.stroke();
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * TAU;
            g.save();
            g.translate(c + Math.cos(a) * 107, c + Math.sin(a) * 107);
            g.rotate(a + Math.PI / 2);
            g.fillRect(-1.5, -6, 3, 12);
            if (i % 2 === 0) g.fillRect(-5, -1.5, 10, 3);
            else {
                g.beginPath();
                g.arc(0, -3, 3, 0, TAU);
                g.fill();
            }
            g.restore();
        }
        g.lineWidth = 3;
        for (const turn of [0, Math.PI]) {
            g.beginPath();
            for (let i = 0; i < 3; i++) {
                const a = turn - Math.PI / 2 + (i * TAU) / 3;
                g.lineTo(c + Math.cos(a) * 92, c + Math.sin(a) * 92);
            }
            g.closePath();
            g.stroke();
        }
        g.lineWidth = 2;
        g.beginPath();
        g.arc(c, c, 38, 0, TAU);
        g.stroke();
    });

/** A column of light, brightest down its middle and fading out toward its top, standing on its
 *  foot: a pillar of fire, a geyser's spout, the glow of a rune circle. */
const BEAM_W = 64;
const BEAM_H = 256;
const drawBeam = () =>
    paint(BEAM_W, BEAM_H, (g) => {
        const across = g.createLinearGradient(0, 0, BEAM_W, 0);
        across.addColorStop(0, 'rgba(255,255,255,0)');
        across.addColorStop(0.3, 'rgba(255,255,255,0.45)');
        across.addColorStop(0.5, 'rgba(255,255,255,1)');
        across.addColorStop(0.7, 'rgba(255,255,255,0.45)');
        across.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = across;
        g.fillRect(0, 0, BEAM_W, BEAM_H);
        g.globalCompositeOperation = 'destination-in';
        const up = g.createLinearGradient(0, 0, 0, BEAM_H);
        up.addColorStop(0, 'rgba(0,0,0,0)');
        up.addColorStop(0.45, 'rgba(0,0,0,1)');
        up.addColorStop(1, 'rgba(0,0,0,1)');
        g.fillStyle = up;
        g.fillRect(0, 0, BEAM_W, BEAM_H);
    });

/** A burst of light with long rays: a critical hit's bloom and the nova where a star lands. Its
 *  glow reaches `FLARE` texture pixels from its middle. */
const FLARE = 64;
const drawFlare = () =>
    paint(FLARE * 2, FLARE * 2, (g) => {
        glowAt(g, FLARE, FLARE, FLARE, '255,255,255', 0.55);
        g.fillStyle = '#ffffff';
        starPath(g, FLARE, FLARE, FLARE - 2, 3);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.75)';
        starPath(g, FLARE, FLARE, FLARE * 0.55, 2.5, Math.PI / 4);
        g.fill();
        glowAt(g, FLARE, FLARE, 16, '255,255,255', 1);
    });

/** A whirl of three arms closing on its middle: shadow's void, drawn dark over the scene. Its
 *  arms reach `VORTEX` texture pixels from its middle. */
const VORTEX = 120;
const drawVortex = () =>
    paint(256, 256, (g) => {
        const c = 128;
        for (let arm = 0; arm < 3; arm++) {
            for (let i = 0; i < 260; i++) {
                const t = i / 260;
                const a = (arm * TAU) / 3 + t * TAU * 1.15;
                const r = 8 + t * (VORTEX - 14);
                g.fillStyle = `rgba(255,255,255,${0.35 * (1 - t * 0.7)})`;
                g.beginPath();
                g.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, 2 + t * 11, 0, TAU);
                g.fill();
            }
        }
        glowAt(g, c, c, 34, '255,255,255', 1);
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
        'cp-fx-bubble': drawBubble,
        'cp-fx-leaf': drawLeaf,
        'cp-fx-petal': drawPetal,
        'cp-fx-puff': drawPuff,
        'cp-fx-claw': () => drawMarks(CLAW_WIDTH, 96, [30, 50, 70], 6.5, false),
        'cp-fx-claw-core': () => drawMarks(CLAW_WIDTH, 96, [30, 50, 70], 6.5, true),
        'cp-fx-slash': () => drawMarks(SLASH_WIDTH, 48, [30], 8, false),
        'cp-fx-slash-core': () => drawMarks(SLASH_WIDTH, 48, [30], 8, true),
        'cp-fx-wave': drawWave,
        'cp-fx-rune': drawRune,
        'cp-fx-beam': drawBeam,
        'cp-fx-flare': drawFlare,
        'cp-fx-vortex': drawVortex,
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
    /** `light` for a head that is only a glow, added to what is under it. */
    heads: { texture: string; scale: number; origin?: number; tint?: number; light?: boolean }[];
    /** How high it arcs over the line, as a share of the distance it flies. */
    arc?: number;
    /** How far it weaves to either side of the line, in design pixels. */
    weave?: number;
    /** How far its heads circle the line as they fly, in design pixels: leaves spiralling. */
    orbit?: number;
    /** How many turns each head spins in flight; without, it faces the way it flies. */
    spin?: number;
    /** The trails it leaves, and how long each trail's last particles live. */
    trails: { texture: string; life: number; config: Burst }[];
};

/** Light, added to what is under it: bright cores, sparks and flashes. On the islands' pale floor
 *  and bright sky anything coloured drawn this way washes out to white, so the coloured body of
 *  every effect (flames, water, leaves, stars, circles and rings) is drawn in its own colour
 *  (`NORMAL`), with only its hot middle added. */
const ADD = Phaser.BlendModes.ADD;
const NORMAL = Phaser.BlendModes.NORMAL;
const FADE = { start: 1, end: 0 };
const AROUND = { min: 0, max: 360 };

/** Each element's shot; `u` is device pixels per design pixel. */
const shotLook = (element: Element | null, u: number, palette: readonly number[]): ShotLook => {
    switch (element) {
        case 'fire': {
            const c = COLOURS.fire;
            return {
                heads: [{ texture: 'cp-fx-fireball', scale: 1.25 * u, origin: FIREBALL_CORE }],
                arc: 0.06,
                trails: [
                    {
                        texture: 'cp-fx-flame',
                        life: 460,
                        config: { frequency: 6, quantity: 2, lifespan: { min: 240, max: 460 }, speed: { min: 10 * u, max: 50 * u }, gravityY: -220 * u, rotate: { min: -20, max: 20 }, scale: { start: 1.2 * u, end: 0.1 * u }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: NORMAL },
                    },
                    {
                        texture: 'cp-spark',
                        life: 520,
                        config: { frequency: 8, quantity: 2, lifespan: { min: 260, max: 520 }, speed: { min: 30 * u, max: 110 * u }, angle: AROUND, gravityY: -160 * u, scale: { start: 0.5 * u, end: 0 }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: ADD },
                    },
                ],
            };
        }
        case 'water': {
            const c = COLOURS.water;
            return {
                heads: [{ texture: 'cp-fx-water-orb', scale: 1.3 * u }],
                arc: 0.14,
                trails: [
                    {
                        texture: 'cp-fx-drop',
                        life: 560,
                        config: { frequency: 9, lifespan: { min: 320, max: 560 }, speed: { min: 5 * u, max: 40 * u }, angle: { min: 60, max: 120 }, gravityY: 760 * u, scale: { start: 0.8 * u, end: 0.35 * u }, alpha: { start: 0.95, end: 0 }, tint: [c[0], c[1], c[2]], blendMode: NORMAL },
                    },
                    {
                        texture: 'cp-fx-bubble',
                        life: 620,
                        config: { frequency: 22, lifespan: { min: 380, max: 620 }, speed: { min: 10 * u, max: 40 * u }, angle: { min: -120, max: -60 }, scale: { start: 0.35 * u, end: 0.7 * u }, alpha: { start: 0.95, end: 0 }, tint: [c[0], c[1]], blendMode: NORMAL },
                    },
                ],
            };
        }
        case 'nature': {
            const c = COLOURS.nature;
            return {
                heads: [c[1], c[2], c[0]].map((tint) => ({ texture: 'cp-fx-leaf', scale: 1.4 * u, tint })),
                arc: 0.04,
                orbit: 30,
                spin: 3,
                trails: [
                    {
                        texture: 'cp-fx-petal',
                        life: 700,
                        config: { frequency: 16, lifespan: { min: 400, max: 700 }, speed: { min: 10 * u, max: 50 * u }, angle: AROUND, gravityY: 120 * u, rotate: AROUND, scale: { start: 0.9 * u, end: 0.4 * u }, alpha: FADE, tint: [...PETALS] },
                    },
                    {
                        texture: 'cp-spark',
                        life: 620,
                        config: { frequency: 12, lifespan: { min: 300, max: 620 }, speed: { min: 5 * u, max: 30 * u }, gravityY: -30 * u, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [c[0], c[1], c[2]], blendMode: ADD },
                    },
                ],
            };
        }
        case 'shadow':
            return {
                heads: [{ texture: 'cp-fx-shadow-orb', scale: 1.4 * u }],
                arc: 0.03,
                weave: 12,
                trails: [
                    {
                        texture: 'cp-fx-puff',
                        life: 640,
                        config: { frequency: 9, lifespan: { min: 340, max: 640 }, speed: { min: 6 * u, max: 26 * u }, scale: { start: 0.7 * u, end: 1.5 * u }, alpha: { start: 0.9, end: 0 }, tint: SHADOW_TRAIL, blendMode: Phaser.BlendModes.NORMAL },
                    },
                    {
                        texture: 'cp-fx-flame',
                        life: 420,
                        config: { frequency: 10, quantity: 2, lifespan: { min: 220, max: 420 }, speed: { min: 10 * u, max: 40 * u }, gravityY: -180 * u, scale: { start: 0.95 * u, end: 0.1 * u }, alpha: FADE, tint: VIOLET_FIRE, blendMode: NORMAL },
                    },
                ],
            };
        case 'cosmic':
            return {
                heads: [{ texture: 'cp-fx-comet', scale: 1.2 * u }],
                spin: 2,
                trails: [
                    {
                        texture: 'cp-fx-star',
                        life: 620,
                        config: { frequency: 8, quantity: 3, lifespan: { min: 300, max: 620 }, speed: { min: 8 * u, max: 50 * u }, scale: { start: 0.7 * u, end: 0 }, rotate: AROUND, alpha: FADE, tint: [...COLOURS.cosmic], blendMode: NORMAL },
                    },
                    {
                        texture: 'cp-spark',
                        life: 420,
                        config: { frequency: 10, lifespan: { min: 200, max: 420 }, speed: { min: 20 * u, max: 70 * u }, angle: AROUND, scale: { start: 0.6 * u, end: 0 }, alpha: FADE, tint: [COLOURS.cosmic[1], COLOURS.cosmic[3]], blendMode: ADD },
                    },
                ],
            };
        default:
            // A pet without an element (and lightning, which never flies) shoots a glowing mote in
            // its show's colours.
            return {
                heads: [{ texture: 'cp-spark', scale: 1.1 * u, tint: palette[0], light: true }],
                trails: [
                    {
                        texture: 'cp-spark',
                        life: 360,
                        config: { frequency: 14, lifespan: { min: 200, max: 360 }, speed: { min: 10 * u, max: 40 * u }, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [...palette], blendMode: ADD },
                    },
                ],
            };
    }
};

/** What rises off an attacker of each element as it gathers itself: embers, bubbles, crackling
 *  sparks, leaves and petals, smoke, or stardust. */
const auraOf = (element: Element | null, u: number, palette: readonly number[]): { texture: string; config: Burst; life: number } => {
    const rising = { angle: { min: -110, max: -70 } };
    switch (element) {
        case 'fire':
            return { texture: 'cp-fx-flame', life: 600, config: { ...rising, lifespan: { min: 350, max: 600 }, speed: { min: 60 * u, max: 160 * u }, gravityY: -140 * u, scale: { start: 1 * u, end: 0.1 * u }, alpha: FADE, tint: [...COLOURS.fire], blendMode: NORMAL } };
        case 'water':
            return { texture: 'cp-fx-bubble', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 40 * u, max: 110 * u }, scale: { start: 0.35 * u, end: 0.75 * u }, alpha: { start: 1, end: 0 }, tint: [COLOURS.water[1], COLOURS.water[2], COLOURS.water[3]], blendMode: NORMAL } };
        case 'electric':
            return { texture: 'cp-spark', life: 260, config: { angle: AROUND, lifespan: { min: 120, max: 260 }, speed: { min: 120 * u, max: 300 * u }, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [...COLOURS.electric], blendMode: ADD } };
        case 'nature':
            return { texture: 'cp-fx-leaf', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 50 * u, max: 130 * u }, rotate: AROUND, scale: { start: 0.9 * u, end: 0.4 * u }, alpha: FADE, tint: [...COLOURS.nature], blendMode: NORMAL } };
        case 'shadow':
            return { texture: 'cp-fx-puff', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 30 * u, max: 90 * u }, scale: { start: 0.6 * u, end: 1.4 * u }, alpha: { start: 0.85, end: 0 }, tint: [...SMOKE, ...SHADOW_TRAIL], blendMode: Phaser.BlendModes.NORMAL } };
        case 'cosmic':
            return { texture: 'cp-fx-star', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 40 * u, max: 120 * u }, rotate: AROUND, scale: { start: 0.6 * u, end: 0 }, alpha: FADE, tint: [...COLOURS.cosmic], blendMode: NORMAL } };
        default:
            return { texture: 'cp-spark', life: 500, config: { ...rising, lifespan: { min: 300, max: 500 }, speed: { min: 40 * u, max: 110 * u }, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [...palette], blendMode: ADD } };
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
 * `water:impact`, `nature:vines` and so on), and each is sized by the pet it leaves or lands on, so
 * a pet on a team battle's small tile is hit by a smaller fireball than a duel's. What an effect
 * sets off later goes through the stage's `later`, so a stage woken from a hidden tab drops it;
 * clearing an effect away does not, so nothing outlives its moment. Everything is gone within a
 * second of the blow.
 */
export class StrikeEffects {
    private readonly host: EffectHost;

    constructor(host: EffectHost) {
        this.host = host;
    }

    private get scene() {
        return this.host.scene;
    }

    /** How big a finisher is drawn for a pet `size` stage pixels across: as big as the pet, up to a
     *  team pet's size and a half, so a duel's large pets are not swallowed by their own blows. */
    private room(size: number) {
        return Math.min(size, 160 * this.host.k);
    }

    /** Device pixels per design pixel for a pet `size` stage pixels across: effects are designed
     *  around a pet 85 CSS pixels across, and shrink or grow with it, within reason. */
    private unit(size: number) {
        const { k } = this.host;
        return Math.min(1.7 * k, Math.max(0.6 * k, size / 85));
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
        const ring = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-wave')).setTint(colour).setBlendMode(NORMAL).setScale(0.1, 0.1 * squash).setDepth(5);
        this.scene.tweens.add({ targets: ring, scaleX: radius / WAVE, scaleY: (radius * squash) / WAVE, alpha: 0, duration: ms, ease: 'Cubic.Out' });
        this.spend(ring, ms);
    }

    /** A shockwave running out over the floor from a pet's feet, under every pet: two rings, the
     *  second slower, as wide as `radius` stage pixels. */
    private quake(feet: Point, colours: readonly [number, number], radius: number, name: string) {
        for (const [i, colour] of colours.entries()) {
            const ring = this.host
                .own(this.scene.add.image(feet.x, feet.y, 'cp-fx-wave'))
                .setTint(colour)
                .setBlendMode(NORMAL)
                .setScale(0.15, 0.15 * FLAT)
                .setDepth(0.9)
                .setName(name);
            const size = (radius * (i === 0 ? 1 : 0.7)) / WAVE;
            const ms = i === 0 ? 520 : 680;
            this.scene.tweens.add({ targets: ring, scaleX: size, scaleY: size * FLAT, alpha: 0, duration: ms, ease: 'Cubic.Out' });
            this.spend(ring, ms);
        }
    }

    /** A column of light rising from `feet` to `height` stage pixels and fading: fire's pillar,
     *  a geyser's spout. */
    private column(feet: Point, colour: number, width: number, height: number, ms: number, name: string, core = true) {
        const layers = [
            { tint: colour, blend: NORMAL, across: 1, alpha: 0.85 },
            ...(core ? [{ tint: 0xffffff, blend: ADD, across: 0.4, alpha: 0.9 }] : []),
        ];
        for (const layer of layers) {
            const beam = this.host
                .own(this.scene.add.image(feet.x, feet.y, 'cp-fx-beam'))
                .setOrigin(0.5, 1)
                .setTint(layer.tint)
                .setBlendMode(layer.blend)
                .setAlpha(layer.alpha)
                .setDepth(5.05)
                .setScale((width * layer.across) / BEAM_W, 0.05)
                .setName(name);
            this.scene.tweens.add({ targets: beam, scaleY: height / BEAM_H, duration: ms * 0.3, ease: 'Cubic.Out' });
            this.scene.tweens.add({ targets: beam, alpha: 0, scaleX: (width * layer.across * 0.4) / BEAM_W, delay: ms * 0.3, duration: ms * 0.7, ease: 'Quad.In' });
            this.spend(beam, ms);
        }
    }

    /** A billowing cloud bursting from `at` in `tints`, swelling as it fades: a fireball's flame, a
     *  spray of water, pollen, a nebula. `rise` lifts it as it goes, as heat and smoke do. */
    private cloud(at: Point, tints: readonly number[], count: number, u: number, p: number, life: number, rise = 0) {
        this.burst(
            at,
            'cp-fx-puff',
            count * p,
            {
                lifespan: { min: life * 0.6, max: life },
                speed: { min: 60 * u * p, max: 230 * u * p },
                angle: AROUND,
                gravityY: -rise * u,
                rotate: AROUND,
                scale: { start: 1.3 * u * Math.sqrt(p), end: 3.2 * u * Math.sqrt(p) },
                alpha: { start: 0.95, end: 0 },
                tint: [...tints],
                blendMode: NORMAL,
            },
            life,
        );
    }

    /** A bloom of the element's light over the whole fight, from where a critical hit lands. */
    private bloom(at: Point, colour: number, name: string) {
        const cam = this.scene.cameras.main;
        const reach = Math.max(cam.width, cam.height) * 1.3;
        const light = this.host.own(this.scene.add.image(at.x, at.y, 'cp-spark')).setTint(colour).setBlendMode(ADD).setAlpha(0.7).setScale(reach / 64).setDepth(5.3).setName(name);
        this.scene.tweens.add({ targets: light, alpha: 0, duration: 320, ease: 'Quad.Out' });
        this.spend(light, 320);
    }

    /**
     * The attacker gathering itself, from the strike's start until its blow lands `ms` later: its
     * element rising off it, and, for a pet that casts or shoots (`casting`), a rune circle in its
     * element's colour opening and turning on the floor under its feet, with a column of its light.
     */
    cast(element: Element | null, feet: Point, size: number, casting: boolean, ms: number, palette: readonly number[]) {
        const u = this.unit(size);
        const name = `${element ?? 'neutral'}:cast`;
        const room = this.room(size);
        const tint = element ? EDGE[element] : (palette[0] ?? 0xffffff);
        const aura = auraOf(element, u, palette);
        const near = { min: -0.38 * size, max: 0.38 * size };
        const rising = this.host
            .own(this.scene.add.particles(feet.x, feet.y - size * 0.35, aura.texture, { ...aura.config, x: near, y: { min: -0.3 * size, max: 0.3 * size }, frequency: element === 'electric' ? 24 : 40, quantity: 2 }))
            .setDepth(5)
            .setName(name);
        this.scene.time.delayedCall(ms, () => rising.stop());
        this.spend(rising, ms + aura.life);
        if (!casting) return;
        // The circle turns on the floor: it spins inside a holder that lays it flat, as a circle
        // flattened first would spin as an ellipse.
        const circle = this.scene.add.image(0, 0, 'cp-fx-rune').setTint(tint).setBlendMode(NORMAL).setScale(0.2);
        const holder = this.host.own(this.scene.add.container(feet.x, feet.y, [circle])).setScale(1, FLAT).setDepth(0.9).setAlpha(0).setName(name);
        const across = (room * 0.75) / RUNE;
        this.scene.tweens.add({ targets: holder, alpha: 1, duration: 140, ease: 'Quad.Out' });
        this.scene.tweens.add({ targets: circle, scale: across, duration: 200, ease: 'Back.Out' });
        this.scene.tweens.add({ targets: circle, rotation: Math.PI * 0.9, duration: ms + 380, ease: 'Sine.InOut' });
        this.scene.tweens.add({ targets: holder, alpha: 0, delay: ms, duration: 360, ease: 'Quad.In' });
        this.spend(holder, ms + 380);
        this.column(feet, tint, room * 0.9, room * 1.5, ms + 260, name, false);
    }

    /**
     * A shot from `from` that lands on `to` `flightMs` from now: a fireball arcing a little and
     * streaming flame, a water orb lobbed high shedding drops and bubbles, three leaves spiralling
     * round the line in a drift of petals, a shadow orb weaving in its own smoke and violet fire, a
     * spinning comet trailing stars, or a mote in the show's colours. It is spent as it lands; its
     * trails stop there and their last particles fade.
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
                .setBlendMode(head.light ? ADD : NORMAL)
                .setDepth(5.2)
                .setName(`${element ?? 'neutral'}:shot`),
        );
        // The trails follow the middle of the shot, wherever its heads circle.
        const middle = { x: from.x, y: from.y };
        const trails = look.trails.map((trail) => this.host.own(scene.add.particles(0, 0, trail.texture, { ...trail.config, follow: middle })).setDepth(5));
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
        scene.time.delayedCall(flightMs, () => trails.forEach((trail) => trail.stop()));
        look.trails.forEach((trail, i) => this.spend(trails[i]!, flightMs + trail.life));
    }

    /** A jagged line from `from` to `to`, kinked at random a little to either side. */
    private jagged(from: Point, to: Point, u: number): Point[] {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy) || 1;
        const steps = Math.max(4, Math.round(dist / (22 * u)));
        const kink = Math.min(18 * u, dist * 0.12);
        const points = [from];
        for (let i = 1; i < steps; i++) {
            const t = i / steps;
            const off = (Math.random() * 2 - 1) * kink;
            points.push({ x: from.x + dx * t - (dy / dist) * off, y: from.y + dy * t + (dx / dist) * off });
        }
        points.push(to);
        return points;
    }

    /** Lightning along `points`: a wide violet glow, a yellow body and a white core. */
    private lightning(g: Phaser.GameObjects.Graphics, points: Point[], u: number, strength: number) {
        const c = COLOURS.electric;
        g.lineStyle(20 * u, c[3], 0.3 * strength);
        polyline(g, points);
        g.lineStyle(8 * u, c[1], 0.9 * strength);
        polyline(g, points);
        g.lineStyle(3 * u, c[0], strength);
        polyline(g, points);
    }

    /** Lightning with forks along `from` to `to`, drawn again on a new path at every flicker. */
    private forked(g: Phaser.GameObjects.Graphics, from: Point, to: Point, u: number, forks: number, name: string) {
        g.setName(name);
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        const dist = Math.hypot(to.x - from.x, to.y - from.y);
        const draw = (strength: number) => {
            g.clear();
            const main = this.jagged(from, to, u);
            this.lightning(g, main, u, strength);
            for (let f = 0; f < forks; f++) {
                const side = f % 2 === 0 ? -1 : 1;
                const at = main[1 + Math.floor(Math.random() * (main.length - 2))]!;
                const turn = angle + side * (0.4 + Math.random() * 0.6);
                const length = dist * (0.12 + Math.random() * 0.18);
                const end = { x: at.x + Math.cos(turn) * length, y: at.y + Math.sin(turn) * length };
                this.lightning(g, this.jagged(at, end, u * 0.6), u * 0.5, strength * 0.8);
            }
        };
        draw(1);
        for (let i = 1; i < FLICKERS; i++) this.host.later(i * FLICKER_MS, () => draw(i % 2 === 1 ? 0.55 : 1));
        this.spend(g, FLICKERS * FLICKER_MS);
    }

    /** Lightning, which does not fly: a jagged bolt leaps from `from` to `to` at once, with four
     *  forks, flickers as it is drawn again on new paths, and is gone. */
    bolt(from: Point, to: Point, size: number) {
        const u = this.unit(size);
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.2);
        this.forked(g, from, to, u, 4, 'electric:bolt');
        this.flash(from, COLOURS.electric[1], 2 * u, 160);
    }

    /** Lightning gathering round a pet as it rears back: sparks crackling about it until `ms`
     *  from now, when it lets fly. */
    charge(at: Point, size: number, ms: number) {
        const u = this.unit(size);
        const c = COLOURS.electric;
        const near = { min: -0.4 * size, max: 0.4 * size };
        const sparks = this.host
            .own(
                this.scene.add.particles(at.x, at.y, 'cp-spark', {
                    x: near,
                    y: near,
                    frequency: 20,
                    quantity: 3,
                    lifespan: { min: 90, max: 200 },
                    speed: { min: 40 * u, max: 140 * u },
                    scale: { start: 0.45 * u, end: 0 },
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
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.1).setName(`${element ?? 'neutral'}:swipe`);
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
                    [30 * u * w, colour, 0.6 * w],
                    [8 * u * w, 0xffffff, 0.95 * w],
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
        const length = size * (reach ? 1.7 : 1.5) * Math.sqrt(show.power);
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
            this.scene.tweens.add({ targets: layer, alpha: 0, delay: 140, duration: 240 });
        }
        this.spend(layers, 400);
    }

    /**
     * The burst where a blow lands on a pet `size` across standing at `feet`, in the attacker's
     * element and as big as the show's power: an advantage, a critical hit or a knockout makes it
     * bigger, and a blow that did no damage only fizzles. A blow that landed is finished in the
     * element's own way, with a shockwave over the floor, and a critical hit blooms. Returns false
     * for a pet without an element, whose burst the stage draws in its show's colours.
     */
    hit(element: Element | null, at: Point, size: number, show: StrikeShow, feet: Point = { x: at.x, y: at.y + size / 2 }): boolean {
        if (!element) return false;
        const u = this.unit(size);
        const p = show.power;
        // Particles grow more slowly than they multiply, so a big burst is fuller, not blurrier.
        const grown = Math.sqrt(p);
        const name = `${element}:impact`;
        const c = COLOURS[element];
        const landed = show.landed;
        const room = this.room(size);
        switch (element) {
            case 'fire':
                // A pop of orange heat (orange, so the struck pet's own white flash does not wash it
                // out), tongues of flame licking up out of it, and embers flung wide that drift up as
                // they cool. A blow that lands erupts: a pillar of fire from under the pet.
                this.flash(at, c[2], 2.6 * u * p, 240, name);
                this.burst(at, 'cp-fx-flame', 22 * p, { lifespan: { min: 380, max: 760 }, speed: { min: 90 * u * p, max: 340 * u * p }, angle: { min: -175, max: -5 }, gravityY: -400 * u, scale: { start: 1.7 * u * grown, end: 0.2 * u }, alpha: FADE, tint: [c[0], c[1], c[2]], blendMode: NORMAL }, 760);
                this.burst(at, 'cp-spark', 30 * p, { lifespan: { min: 450, max: 900 }, speed: { min: 160 * u * p, max: 520 * u * p }, angle: AROUND, gravityY: -80 * u, scale: { start: 0.5 * u, end: 0 }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: ADD }, 900);
                this.cloud(at, [c[1], c[2], c[3], c[2]], 16, u, p, 520, 120);
                this.host.later(140, () => this.cloud(at, [0x4a2a1c, 0x2e1a12, 0x5c4034], 10, u, p, 800, 160));
                if (landed) this.eruption(feet, room, u, p);
                break;
            case 'water':
                // A splash: a flat crown of water and a ring, droplets thrown up that fall back under
                // their own weight, and a fine spray hanging in the air. A blow that lands bursts up
                // as a geyser from under the pet.
                this.flash(at, c[1], 2 * u * p, 200, name);
                this.burst(at, 'cp-fx-drop', 28 * p, { lifespan: { min: 500, max: 850 }, speed: { min: 220 * u * p, max: 520 * u * p }, angle: { min: -165, max: -15 }, gravityY: 1100 * u, scale: { start: 1.05 * u * grown, end: 0.5 * u }, alpha: { start: 1, end: 0.1 }, tint: [c[0], c[1], c[2]], blendMode: NORMAL }, 850);
                this.burst(at, 'cp-spark', 14 * p, { lifespan: { min: 350, max: 600 }, speed: { min: 40 * u * p, max: 170 * u * p }, angle: AROUND, scale: { start: 0.45 * u, end: 1.5 * u }, alpha: { start: 0.6, end: 0 }, tint: [c[0], c[1]], blendMode: ADD }, 600);
                this.cloud(at, [c[1], c[2], c[3]], 12, u, p, 560, -60);
                if (landed) {
                    this.wave(at, c[1], 95 * u * p, 440, 0.42);
                    this.geyser(feet, room, u, p);
                }
                break;
            case 'electric':
                // A bright flash, sparks crackling off in every direction, and small arcs of
                // lightning playing over the pet. A blow that lands brings a bolt down from the sky.
                this.flash(at, c[0], 3.4 * u * p, 160, name);
                this.burst(at, 'cp-spark', 38 * p, { lifespan: { min: 120, max: 340 }, speed: { min: 260 * u * p, max: 680 * u * p }, angle: AROUND, scale: { start: 0.38 * u, end: 0 }, alpha: FADE, tint: [c[0], c[1], c[3]], blendMode: ADD }, 340);
                this.burst(at, 'cp-shard', 10 * p, { lifespan: { min: 160, max: 340 }, speed: { min: 220 * u * p, max: 500 * u * p }, angle: AROUND, rotate: AROUND, scale: { start: 0.5 * u, end: 0.1 * u }, alpha: FADE, tint: [c[1], c[2]], blendMode: ADD }, 340);
                if (landed) {
                    this.crackle(at, size, u);
                    this.thunder(feet, room, u, p);
                }
                break;
            case 'nature':
                // A burst of leaves and petals that flutter down, and spores drifting up and winking
                // out. A blow that lands whips thorned vines up out of the floor round the pet.
                this.flash(at, c[2], 2.1 * u * p, 220, name);
                this.burst(at, 'cp-fx-leaf', 22 * p, { lifespan: { min: 600, max: 1000 }, speed: { min: 160 * u * p, max: 440 * u * p }, angle: AROUND, gravityY: 260 * u, rotate: AROUND, scale: { start: 1.35 * u * grown, end: 0.7 * u }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: NORMAL }, 1000);
                this.burst(at, 'cp-fx-petal', 16 * p, { lifespan: { min: 600, max: 1000 }, speed: { min: 120 * u * p, max: 360 * u * p }, angle: AROUND, gravityY: 200 * u, rotate: AROUND, scale: { start: 1.2 * u * grown, end: 0.6 * u }, alpha: FADE, tint: [...PETALS] }, 1000);
                this.burst(at, 'cp-spark', 16 * p, { lifespan: { min: 700, max: 1000 }, speed: { min: 30 * u * p, max: 130 * u * p }, angle: AROUND, gravityY: -50 * u, scale: { start: 0.4 * u, end: 0.15 * u }, alpha: FADE, tint: [c[0], c[1]], blendMode: ADD }, 1000);
                this.cloud(at, [c[1], c[0], 0xffe27a], 10, u, p, 700, 40);
                if (landed) this.vines(feet, room, u, p);
                break;
            case 'shadow': {
                // Darkness swells over the pet and fades, black smoke billows from it, and dark
                // tendrils lash out and draw back. A blow that lands opens a void that swirls shut
                // over the pet, with violet fire rising round it.
                const dark = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-shadow-orb')).setScale(0.4 * u).setDepth(5.1).setName(name);
                this.scene.tweens.add({ targets: dark, scale: 2.6 * u * p, alpha: 0, duration: 320, ease: 'Cubic.Out' });
                this.spend(dark, 320);
                this.burst(at, 'cp-fx-puff', 18 * p, { lifespan: { min: 550, max: 900 }, speed: { min: 40 * u * p, max: 210 * u * p }, angle: AROUND, gravityY: -40 * u, scale: { start: 0.9 * u * grown, end: 2.2 * u * grown }, alpha: { start: 0.9, end: 0 }, tint: [...SMOKE, ...SHADOW_TRAIL], blendMode: Phaser.BlendModes.NORMAL }, 900);
                this.burst(at, 'cp-spark', 16 * p, { lifespan: { min: 300, max: 600 }, speed: { min: 110 * u * p, max: 340 * u * p }, angle: AROUND, scale: { start: 0.35 * u, end: 0 }, alpha: FADE, tint: [c[1], c[2]], blendMode: ADD }, 600);
                if (landed) {
                    this.tendrils(at, size * grown, u);
                    this.voidOver(at, feet, room, u, p);
                }
                break;
            }
            case 'cosmic': {
                // A star flaring and turning as it fades, star shards flung out, twinkles left hanging
                // where it struck, and two rings. A blow that lands bursts into a nova, and stars
                // fall round the pet.
                const star = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-comet')).setBlendMode(ADD).setScale(0.3 * u).setDepth(5.1).setName(name);
                this.scene.tweens.add({ targets: star, scale: 2.8 * u * p, angle: 60, alpha: 0, duration: 340, ease: 'Cubic.Out' });
                this.spend(star, 340);
                this.burst(at, 'cp-fx-star', 24 * p, { lifespan: { min: 400, max: 720 }, speed: { min: 180 * u * p, max: 520 * u * p }, angle: AROUND, rotate: AROUND, scale: { start: 1 * u * grown, end: 0 }, alpha: FADE, tint: [...c], blendMode: NORMAL }, 720);
                const near = { min: -0.5 * size, max: 0.5 * size };
                this.burst(at, 'cp-fx-star', 12 * p, { x: near, y: near, lifespan: { min: 700, max: 1000 }, speed: { min: 10 * u, max: 50 * u }, scale: { start: 0.65 * u, end: 0.25 * u }, alpha: { values: [0, 1, 0.15, 1, 0] }, tint: [...c], blendMode: NORMAL }, 1000);
                this.cloud(at, [c[2], c[3], 0x6a4cff], 12, u, p, 700);
                if (landed) this.nova(at, feet, room, u, p);
                break;
            }
        }
        if (landed) this.quake(feet, [EDGE[element], c[1]], room * 1.1 * grown, `${element}:quake`);
        if (landed && show.shake >= 9) this.bloom(at, EDGE[element], `${element}:bloom`);
        return true;
    }

    /** Fire's finisher: a pillar of fire erupting from under the pet, flames roaring up it and
     *  embers thrown high. */
    private eruption(feet: Point, size: number, u: number, p: number) {
        const c = COLOURS.fire;
        const grown = Math.sqrt(p);
        this.column(feet, c[2], size * 1.5 * grown, size * 2.6 * grown, 640, 'fire:eruption');
        const base = { x: { min: -0.3 * size, max: 0.3 * size } };
        this.burst(feet, 'cp-fx-flame', 34 * p, { ...base, lifespan: { min: 320, max: 640 }, speed: { min: 280 * u * p, max: 640 * u * p }, angle: { min: -100, max: -80 }, gravityY: -240 * u, scale: { start: 2 * u * grown, end: 0.3 * u }, alpha: FADE, tint: [...c], blendMode: NORMAL }, 640);
        this.burst(feet, 'cp-spark', 24 * p, { ...base, lifespan: { min: 500, max: 900 }, speed: { min: 300 * u * p, max: 720 * u * p }, angle: { min: -120, max: -60 }, gravityY: 420 * u, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [c[0], c[1]], blendMode: ADD }, 900);
        // Scorched floor where it rose, fading.
        const scorch = this.host.own(this.scene.add.image(feet.x, feet.y, 'cp-spark')).setTint(0x2a1206).setScale((size * 1.2) / 64, ((size * 1.2) / 64) * FLAT).setAlpha(0.75).setDepth(0.9).setName('fire:eruption');
        this.scene.tweens.add({ targets: scorch, alpha: 0, delay: 300, duration: 600 });
        this.spend(scorch, 900);
    }

    /** Water's finisher: a geyser bursting up from under the pet and raining back down, with
     *  bubbles rising round it. */
    private geyser(feet: Point, size: number, u: number, p: number) {
        const c = COLOURS.water;
        const grown = Math.sqrt(p);
        this.column(feet, c[3], size * 0.9 * grown, size * 2.3 * grown, 580, 'water:geyser');
        const base = { x: { min: -0.16 * size, max: 0.16 * size } };
        this.burst(feet, 'cp-fx-drop', 36 * p, { ...base, lifespan: { min: 650, max: 950 }, speed: { min: 420 * u * p, max: 820 * u * p }, angle: { min: -100, max: -80 }, gravityY: 1400 * u, scale: { start: 1.2 * u * grown, end: 0.5 * u }, alpha: { start: 1, end: 0.2 }, tint: [c[1], c[2], c[3]], blendMode: NORMAL }, 950);
        this.burst(feet, 'cp-fx-bubble', 14 * p, { x: { min: -0.5 * size, max: 0.5 * size }, lifespan: { min: 600, max: 950 }, speed: { min: 40 * u, max: 120 * u }, angle: { min: -110, max: -70 }, scale: { start: 0.4 * u, end: 0.9 * u }, alpha: { start: 1, end: 0 }, tint: [c[1], c[2]], blendMode: NORMAL }, 950);
    }

    /** Electric's finisher: a bolt falling out of the sky onto the pet, flickering, with a flash
     *  where it strikes the floor. */
    private thunder(feet: Point, size: number, u: number, p: number) {
        const c = COLOURS.electric;
        const sky = { x: feet.x + (Math.random() - 0.5) * size * 0.8, y: Math.min(0, feet.y - size * 6) };
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.25);
        this.forked(g, sky, feet, u * 1.1 * Math.sqrt(p), 3, 'electric:thunder');
        this.flash(feet, c[1], 3 * u * p, 260);
        this.burst(feet, 'cp-spark', 20 * p, { lifespan: { min: 150, max: 360 }, speed: { min: 200 * u, max: 520 * u }, angle: { min: -170, max: -10 }, scale: { start: 0.4 * u, end: 0 }, alpha: FADE, tint: [c[0], c[1], c[3]], blendMode: ADD }, 360);
    }

    /** Nature's finisher: thorned vines whipping up out of the floor round the pet, curling over
     *  it, then sinking back. */
    private vines(feet: Point, size: number, u: number, p: number) {
        const c = COLOURS.nature;
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.05).setName('nature:vines');
        const count = 5;
        const stems = Array.from({ length: count }, (_, i) => {
            const across = (i / (count - 1) - 0.5) * size * 1.1;
            return {
                x: feet.x + across,
                y: feet.y + Math.abs(across) * 0.12,
                height: size * (0.9 + Math.random() * 0.6) * Math.sqrt(p),
                lean: -across / (size * 1.1),
                phase: Math.random() * Math.PI * 2,
            };
        });
        const joints = 12;
        this.drive(g, 240, 'Back.Out', (grow) => {
            g.clear();
            for (const stem of stems) {
                const points = Array.from({ length: joints + 1 }, (_, j) => {
                    const t = (j / joints) * grow;
                    const curl = Math.sin(t * 5 + stem.phase) * size * 0.12 * t;
                    return { x: stem.x + stem.lean * size * 0.6 * t * t + curl, y: stem.y - stem.height * t };
                });
                for (let j = 0; j < joints; j++) {
                    const a = points[j]!;
                    const b = points[j + 1]!;
                    const taper = 1 - j / joints;
                    g.lineStyle(9 * u * taper + 1.5 * u, c[3], 0.95);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                    g.lineStyle(3.5 * u * taper + 0.8 * u, c[1], 0.95);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                    // A thorn every other joint, pointing out and up.
                    if (j % 2 === 1) {
                        const side = j % 4 === 1 ? 1 : -1;
                        g.lineStyle(2.4 * u * taper + 0.6 * u, c[0], 0.95);
                        g.lineBetween(b.x, b.y, b.x + side * 9 * u * taper, b.y - 6 * u * taper);
                    }
                }
            }
        });
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 460, duration: 360 });
        this.spend(g, 820);
    }

    /** Shadow's finisher: a void opening over the pet and swirling shut, violet fire rising from
     *  the floor round it. */
    private voidOver(at: Point, feet: Point, size: number, u: number, p: number) {
        const reach = (size * 1.1 * Math.sqrt(p)) / VORTEX;
        const swirl = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-vortex')).setTint(0x14081f).setScale(0.1).setAlpha(0.95).setDepth(5.05).setName('shadow:void');
        this.scene.tweens.add({ targets: swirl, scale: reach, duration: 160, ease: 'Cubic.Out' });
        this.scene.tweens.add({ targets: swirl, rotation: -Math.PI * 2.4, duration: 760, ease: 'Quad.In' });
        this.scene.tweens.add({ targets: swirl, scale: 0.05, alpha: 0, delay: 380, duration: 380, ease: 'Back.In' });
        this.spend(swirl, 760);
        const rim = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-vortex')).setTint(COLOURS.shadow[2]).setBlendMode(NORMAL).setScale(0.1).setAlpha(0.85).setDepth(5.04).setName('shadow:void');
        this.scene.tweens.add({ targets: rim, scale: reach * 1.15, rotation: -Math.PI * 1.6, alpha: 0, duration: 620, ease: 'Cubic.Out' });
        this.spend(rim, 620);
        this.burst(feet, 'cp-fx-flame', 26 * p, { x: { min: -0.5 * size, max: 0.5 * size }, lifespan: { min: 400, max: 760 }, speed: { min: 120 * u, max: 300 * u }, angle: { min: -100, max: -80 }, gravityY: -200 * u, scale: { start: 1.4 * u, end: 0.2 * u }, alpha: FADE, tint: VIOLET_FIRE, blendMode: NORMAL }, 760);
    }

    /** Cosmic's finisher: a nova bursting from the pet and a rain of stars falling round it. */
    private nova(at: Point, feet: Point, size: number, u: number, p: number) {
        const c = COLOURS.cosmic;
        const flare = this.host.own(this.scene.add.image(at.x, at.y, 'cp-fx-flare')).setBlendMode(ADD).setTint(c[1]).setScale(0.2).setDepth(5.15).setName('cosmic:nova');
        this.scene.tweens.add({ targets: flare, scale: (size * 1.6 * Math.sqrt(p)) / FLARE, angle: 45, alpha: 0, duration: 520, ease: 'Cubic.Out' });
        this.spend(flare, 520);
        const fall = this.host
            .own(
                this.scene.add.particles(feet.x, feet.y - size * 2.4, 'cp-fx-star', {
                    x: { min: -0.9 * size, max: 0.9 * size },
                    frequency: 30,
                    quantity: 2,
                    lifespan: { min: 280, max: 420 },
                    speed: { min: 520 * u, max: 820 * u },
                    angle: { min: 80, max: 100 },
                    rotate: AROUND,
                    scale: { start: 0.75 * u, end: 0.3 * u },
                    alpha: { start: 1, end: 0.2 },
                    tint: [c[2], c[3], c[1]],
                    blendMode: NORMAL,
                }),
            )
            .setDepth(5.1)
            .setName('cosmic:starfall');
        this.scene.time.delayedCall(320, () => fall.stop());
        this.spend(fall, 320 + 420);
    }

    /** Small arcs of lightning playing over a struck pet, drawn again twice, then gone. */
    private crackle(at: Point, size: number, u: number) {
        const c = COLOURS.electric;
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.1).setName('electric:arcs');
        const draw = () => {
            g.clear();
            for (let arc = 0; arc < 5; arc++) {
                const start = Math.random() * Math.PI * 2;
                const r = size * (0.42 + Math.random() * 0.2);
                const points = Array.from({ length: 6 }, (_, j) => {
                    const angle = start + j * 0.17;
                    const out = r * (0.85 + Math.random() * 0.3);
                    return { x: at.x + Math.cos(angle) * out, y: at.y + Math.sin(angle) * out };
                });
                g.lineStyle(6 * u, c[3], 0.45);
                polyline(g, points);
                g.lineStyle(2.2 * u, c[0], 1);
                polyline(g, points);
            }
        };
        draw();
        this.host.later(60, draw);
        this.host.later(120, draw);
        this.host.later(180, draw);
        this.spend(g, 250);
    }

    /** Dark tendrils lashing out from a struck pet as far as `reach`, tapering, and drawing back. */
    private tendrils(at: Point, reach: number, u: number) {
        const g = this.host.own(this.scene.add.graphics()).setDepth(5.1).setName('shadow:tendrils');
        const arms = Array.from({ length: 7 }, (_, i) => ({
            angle: (i / 7) * Math.PI * 2 + Math.random() * 0.6,
            length: reach * (0.7 + Math.random() * 0.4),
            phase: Math.random() * Math.PI * 2,
        }));
        const joints = 8;
        this.drive(g, 160, 'Cubic.Out', (grow) => {
            g.clear();
            for (const arm of arms) {
                const cos = Math.cos(arm.angle);
                const sin = Math.sin(arm.angle);
                const points = Array.from({ length: joints + 1 }, (_, j) => {
                    const along = (arm.length * grow * j) / joints;
                    const bend = Math.sin(j * 0.9 + arm.phase) * 8 * u * (j / joints);
                    return { x: at.x + cos * along - sin * bend, y: at.y + sin * along + cos * bend };
                });
                for (let j = 0; j < joints; j++) {
                    const a = points[j]!;
                    const b = points[j + 1]!;
                    const taper = 1 - j / joints;
                    g.lineStyle(10 * u * taper, SMOKE[0]!, 0.9);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                    g.lineStyle(3.2 * u * taper, COLOURS.shadow[1], 0.95);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                }
            }
        });
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 220, duration: 260 });
        this.spend(g, 480);
    }
}
