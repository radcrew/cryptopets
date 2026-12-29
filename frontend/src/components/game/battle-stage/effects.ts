// How a blow looks on the battle stage (`stage.ts`), by its attacker's element.
//
// Every effect is drawn on one of two layers of its own, the floor's under the pets and the air's
// over them, each with a soft bloom, so light glows without brightening the pets or the floor.
// Coloured parts are drawn in their own colour rather than added, since added colour washes out to
// white on the islands' pale floor and bright sky; the bloom gives them their light. Sparks and
// embers are thin streaks turned along the way they fly, shots leave tapered ribbons, and rings on
// the floor are thin and laid flat.
//
// As the attacker gathers itself its element rises off it, and a pet that casts or shoots stands on
// a rune circle, its ring of runes and its star turning opposite ways. A shot flies (a fireball, a
// water orb in a twin spiral, spiralling leaves, a shadow orb trailing ink, a meteor falling out of
// the sky onto the victim; lightning does not fly, it leaps), a weapon leaves its mark and a long one sweeps. Where the blow lands a cross of
// light flares, and a blow that did damage is finished in its element's way: a crown of fire and a
// pillar, a bubble of water bursting into spray and ripples, a bolt from the sky, a blossom opening
// under the pet with vines and falling petals, an ink pool with shadow claws, a crossing rend and
// the dark falling in on itself, or a meteor's crater ringed with stardust under the pet. A
// shockwave runs over the floor and a critical hit blooms. A pet without traits strikes in the
// neutral colours its show already chose. Every texture is painted here in code. Like the stage,
// this is only ever reached through the stage's dynamic import, so Phaser stays in a battle's own
// chunk.
import Phaser from 'phaser';

import { EVENT_FLAGS, EVENT_KINDS } from '@shared/core';

import type { StrikeShow } from './choreography';

type Point = { x: number; y: number };
type Burst = Phaser.Types.GameObjects.Particles.ParticleEmitterConfig;
type GameObject = Phaser.GameObjects.GameObject;
/** A pet an event touches: where its middle is, where its feet are, and how big it is drawn. */
export type EventSpot = { at: Point; feet: Point; size: number };
type Particle = Phaser.GameObjects.Particles.Particle;

/** The elements, in the order a pet's traits number them. */
export const ELEMENTS = ['fire', 'water', 'electric', 'nature', 'shadow', 'cosmic'] as const;
export type Element = (typeof ELEMENTS)[number];

/** A pet's element, or null for a pet without traits (or with one this does not know), which
 *  then strikes in the neutral colours of its show. */
export const elementOf = (traits?: { element: number }): Element | null => (traits ? ELEMENTS[traits.element] : undefined) ?? null;

/** Each element's colours, brightest first, from the palettes its pets are painted in
 *  (`rigs/look.ts`): molten orange and ember red, aqua and deep teal, yellow lightning and violet,
 *  verdant green and moss, violet and indigo, and a meteor's white-gold fire, violet and deep
 *  indigo. */
const COLOURS: Record<Element, readonly [number, number, number, number]> = {
    fire: [0xfff3b0, 0xffb347, 0xff6a2a, 0xff3d2e],
    water: [0xe6fbff, 0x8ff8ff, 0x36b5c8, 0x2f7dff],
    electric: [0xffffff, 0xfff27a, 0xffd23f, 0xb58cff],
    nature: [0xefffb8, 0xc4ef6e, 0x7dff6a, 0x3fbf5a],
    shadow: [0xe2ccff, 0xc39bff, 0x8b5cff, 0x5c3ba8],
    cosmic: [0xfff4d6, 0xffc94a, 0x9b6bff, 0x4b2ca8],
};
/** The colour a weapon's mark, a long weapon's sweep, a rune circle and a shockwave glow in. */
const EDGE: Record<Element, number> = { fire: 0xff8a3c, water: 0x5ad8ff, electric: 0xffe94a, nature: 0x7dff6a, shadow: 0xa66bff, cosmic: 0x9b6bff };
/** The cross of light where a blow lands. */
const FLASH: Record<Element, number> = { fire: 0xffa24a, water: 0x9feeff, electric: 0xfff3a0, nature: 0xc8ff8a, shadow: 0xc9a2ff, cosmic: 0xffe7a8 };
/** Shadow's ink and smoke, drawn over what is under them, so they darken it. */
const INK = [0x0b0612, 0x150b22, 0x22133a];
/** The flowers among nature's leaves. */
const PETALS = [0xffc4e6, 0xff9fd2, 0xfff0f8];
/** A shot's ribbon, from the end of its tail to its head. */
const RIBBONS: Record<Element, readonly number[]> = {
    fire: [0xff3d2e, 0xff6a2a, 0xffb347, 0xfff3b0],
    water: [0x2f7dff, 0x36b5c8, 0x8ff8ff, 0xe6fbff],
    electric: [0xb58cff, 0xffd23f, 0xfff27a, 0xffffff],
    nature: [0x3fbf5a, 0x7dff6a, 0xc4ef6e, 0xefffb8],
    shadow: [0x150b22, 0x2a1840, 0x5c3ba8, 0xa66bff],
    cosmic: [0x2a1a6e, 0x6a3fd0, 0xffb347, 0xfff4d6],
};

/** How long a meteor dropped onto a pet struck up close takes to fall. */
const METEOR_DROP_MS = 150;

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

/** A meteor plunging right: a rock white-hot on its leading face and dark behind, cracked with
 *  gold, wrapped in gold fire that streams back into violet. */
const METEOR_CORE = 86 / 112;
const drawMeteor = () =>
    paint(112, 56, (g) => {
        glowAt(g, 86, 28, 28, '155,107,255', 0.55);
        const outer = g.createLinearGradient(0, 0, 106, 0);
        outer.addColorStop(0, 'rgba(75,44,168,0)');
        outer.addColorStop(0.45, 'rgba(106,63,208,0.8)');
        outer.addColorStop(1, 'rgba(155,107,255,1)');
        g.fillStyle = outer;
        g.beginPath();
        g.moveTo(0, 28);
        g.quadraticCurveTo(46, 8, 86, 8);
        g.arc(86, 28, 20, -Math.PI / 2, Math.PI / 2);
        g.quadraticCurveTo(46, 48, 0, 28);
        g.fill();
        const inner = g.createLinearGradient(26, 0, 102, 0);
        inner.addColorStop(0, 'rgba(255,179,71,0)');
        inner.addColorStop(0.55, 'rgba(255,201,74,0.95)');
        inner.addColorStop(1, 'rgba(255,244,214,1)');
        g.fillStyle = inner;
        g.beginPath();
        g.moveTo(26, 28);
        g.quadraticCurveTo(58, 15, 86, 14);
        g.arc(86, 28, 14, -Math.PI / 2, Math.PI / 2);
        g.quadraticCurveTo(58, 41, 26, 28);
        g.fill();
        const rock = g.createRadialGradient(95, 27, 1, 88, 28, 12);
        rock.addColorStop(0, 'rgba(255,250,232,1)');
        rock.addColorStop(0.3, 'rgba(255,190,90,1)');
        rock.addColorStop(0.7, 'rgba(90,46,138,1)');
        rock.addColorStop(1, 'rgba(36,18,74,1)');
        g.fillStyle = rock;
        g.beginPath();
        for (const [x, y] of [[98, 26], [95, 19], [88, 17], [81, 20], [78, 28], [81, 35], [89, 38], [96, 33]]) g.lineTo(x!, y!);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(255,214,120,0.95)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(84, 21);
        g.lineTo(88, 27);
        g.lineTo(84, 33);
        g.moveTo(88, 27);
        g.lineTo(93, 29);
        g.stroke();
    });

/** A small white star, tinted for twinkles. */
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
        g.shadowColor = 'rgba(255,255,255,0.9)';
        g.shadowBlur = 5;
        g.fillStyle = 'rgba(255,255,255,0.92)';
        g.beginPath();
        g.moveTo(16, 3);
        g.bezierCurveTo(24, 14, 28, 24, 25, 33);
        g.quadraticCurveTo(16, 43, 7, 33);
        g.bezierCurveTo(4, 24, 9, 14, 16, 3);
        g.fill();
        g.shadowBlur = 0;
        const heart = g.createRadialGradient(16, 32, 0, 16, 30, 9);
        heart.addColorStop(0, 'rgba(255,255,255,1)');
        heart.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = heart;
        g.fillRect(0, 0, 32, 44);
    });

/** A droplet, pointing up, with a glint. */
const drawDrop = () =>
    paint(16, 24, (g) => {
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.moveTo(8, 1);
        g.bezierCurveTo(10, 8, 15, 12, 15, 16);
        g.arc(8, 16, 7, 0, Math.PI);
        g.bezierCurveTo(1, 12, 6, 8, 8, 1);
        g.fill();
    });

/** A bubble: a clear middle, a bright skin and a glint. Its radius is `BUBBLE` texture pixels. */
const BUBBLE = 28;
const drawBubble = () =>
    paint(64, 64, (g) => {
        const skin = g.createRadialGradient(32, 32, BUBBLE * 0.55, 32, 32, BUBBLE);
        skin.addColorStop(0, 'rgba(255,255,255,0.05)');
        skin.addColorStop(0.85, 'rgba(255,255,255,0.4)');
        skin.addColorStop(1, 'rgba(255,255,255,0.95)');
        g.fillStyle = skin;
        g.beginPath();
        g.arc(32, 32, BUBBLE, 0, TAU);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.ellipse(22, 21, 7, 3.5, -0.75, 0, TAU);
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

/** A spark's streak, flying right: a bright round head and a tail fading behind it. A streak is
 *  turned along the way it flies (`ALONG`), so a burst of them reads as speed. */
const drawStreak = () =>
    paint(64, 12, (g) => {
        const along = g.createLinearGradient(0, 0, 64, 0);
        along.addColorStop(0, 'rgba(255,255,255,0)');
        along.addColorStop(0.65, 'rgba(255,255,255,0.65)');
        along.addColorStop(1, 'rgba(255,255,255,1)');
        g.fillStyle = along;
        g.beginPath();
        g.moveTo(0, 6);
        g.quadraticCurveTo(38, 2, 60, 2.6);
        g.arc(60, 6, 3.4, -Math.PI / 2, Math.PI / 2);
        g.quadraticCurveTo(38, 10, 0, 6);
        g.fill();
    });

/** A wisp of smoke, taller than wide, soft all round. */
const drawWisp = () =>
    paint(32, 72, (g) => {
        g.save();
        g.scale(1, 2.25);
        const wisp = g.createRadialGradient(16, 16, 0, 16, 16, 15);
        wisp.addColorStop(0, 'rgba(255,255,255,0.85)');
        wisp.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = wisp;
        g.fillRect(0, 0, 32, 32);
        g.restore();
    });

/** A pool: solid in the middle and fading to nothing at its edge, laid flat on the floor for
 *  shadow's ink and fire's scorch. Its radius is `POOL` texture pixels. */
const POOL = 64;
const drawPool = () =>
    paint(POOL * 2, POOL * 2, (g) => {
        const pool = g.createRadialGradient(POOL, POOL, 0, POOL, POOL, POOL);
        pool.addColorStop(0, 'rgba(255,255,255,1)');
        pool.addColorStop(0.6, 'rgba(255,255,255,0.85)');
        pool.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = pool;
        g.fillRect(0, 0, POOL * 2, POOL * 2);
    });

/** A crescent, its horns pointing left: shadow's rend. It is `CRESCENT` texture pixels from horn
 *  to horn. */
const CRESCENT = 112;
const drawCrescent = () =>
    paint(128, 128, (g) => {
        const horn = Math.atan2(56, 42);
        g.shadowColor = 'rgba(255,255,255,0.9)';
        g.shadowBlur = 7;
        g.fillStyle = 'rgba(255,255,255,0.9)';
        g.beginPath();
        g.arc(64, 64, 56, -Math.PI / 2, Math.PI / 2, false);
        g.arc(22, 64, 70, horn, -horn, true);
        g.closePath();
        g.fill();
        g.shadowBlur = 0;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(22, 64, 70, horn, -horn, true);
        g.stroke();
    });

/** A flower of eight petals round a small heart, white for a tint: nature's blossom, opened flat
 *  on the floor. Its petals reach `BLOSSOM` texture pixels from its middle. */
const BLOSSOM = 60;
const drawBlossom = () =>
    paint(128, 128, (g) => {
        for (let i = 0; i < 8; i++) {
            g.save();
            g.translate(64, 64);
            g.rotate((i / 8) * TAU);
            const petal = g.createLinearGradient(0, 0, 0, -BLOSSOM);
            petal.addColorStop(0, 'rgba(255,255,255,0.55)');
            petal.addColorStop(1, 'rgba(255,255,255,1)');
            g.fillStyle = petal;
            g.beginPath();
            g.moveTo(0, -4);
            g.bezierCurveTo(-15, -20, -12, -BLOSSOM + 6, 0, -BLOSSOM);
            g.bezierCurveTo(12, -BLOSSOM + 6, 15, -20, 0, -4);
            g.fill();
            g.restore();
        }
        glowAt(g, 64, 64, 14, '255,255,255', 1);
    });

/** A thin soft ring, widened and faded for a wave. Its radius is `WAVE` texture pixels. */
const WAVE = 60;
const drawWave = () =>
    paint(WAVE * 2 + 16, WAVE * 2 + 16, (g) => {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 3;
        g.shadowColor = '#ffffff';
        g.shadowBlur = 5;
        g.beginPath();
        g.arc(WAVE + 8, WAVE + 8, WAVE, 0, TAU);
        g.stroke();
    });

/** A rune circle's outer ring: two rings with runes between them. Its radius is `RUNE` texture
 *  pixels. The star inside it is a texture of its own, so the two can turn opposite ways. */
const RUNE = 118;
const drawRuneRing = () =>
    paint(256, 256, (g) => {
        const c = 128;
        g.strokeStyle = '#ffffff';
        g.fillStyle = '#ffffff';
        g.lineWidth = 3.5;
        g.beginPath();
        g.arc(c, c, RUNE, 0, TAU);
        g.stroke();
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(c, c, 98, 0, TAU);
        g.stroke();
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * TAU;
            g.save();
            g.translate(c + Math.cos(a) * 108, c + Math.sin(a) * 108);
            g.rotate(a + Math.PI / 2);
            const kind = i % 3;
            if (kind === 0) {
                g.fillRect(-1, -5, 2, 10);
                g.fillRect(-4, -1, 8, 2);
            } else if (kind === 1) {
                g.beginPath();
                g.arc(0, 0, 2.6, 0, TAU);
                g.fill();
            } else {
                g.beginPath();
                g.moveTo(-3.5, 4);
                g.lineTo(0, -4.5);
                g.lineTo(3.5, 4);
                g.closePath();
                g.fill();
            }
            g.restore();
        }
    });

/** A rune circle's heart: a six-pointed star in a small ring. */
const drawRuneStar = () =>
    paint(256, 256, (g) => {
        const c = 128;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.2;
        for (const turn of [0, Math.PI]) {
            g.beginPath();
            for (let i = 0; i < 3; i++) {
                const a = turn - Math.PI / 2 + (i * TAU) / 3;
                g.lineTo(c + Math.cos(a) * 90, c + Math.sin(a) * 90);
            }
            g.closePath();
            g.stroke();
        }
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(c, c, 44, 0, TAU);
        g.stroke();
        glowAt(g, c, c, 40, '255,255,255', 0.35);
    });

/** A column of light, brightest down its middle and fading out toward its top, standing on its
 *  foot: a pillar of fire, a geyser's spout, the glow over a rune circle. */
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

/** A cross of light with long thin rays: where a blow lands, a nova. Its rays reach `FLARE`
 *  texture pixels from its middle. */
const FLARE = 64;
const drawFlare = () =>
    paint(FLARE * 2, FLARE * 2, (g) => {
        glowAt(g, FLARE, FLARE, FLARE * 0.6, '255,255,255', 0.6);
        g.fillStyle = '#ffffff';
        starPath(g, FLARE, FLARE, FLARE - 2, 2.2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.7)';
        starPath(g, FLARE, FLARE, FLARE * 0.5, 1.8, Math.PI / 4);
        g.fill();
        glowAt(g, FLARE, FLARE, 12, '255,255,255', 1);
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
            g.shadowBlur = 8;
        }
        for (const y of ys) streak(g, 8, width - 8, y, core ? thick * 0.3 : thick);
    });

/** Paints every effect's texture, once per stage, as it is made. */
export const paintEffects = (scene: Phaser.Scene) => {
    const textures: Record<string, () => HTMLCanvasElement> = {
        'cp-fx-fireball': drawFireball,
        'cp-fx-water-orb': drawWaterOrb,
        'cp-fx-shadow-orb': drawShadowOrb,
        'cp-fx-meteor': drawMeteor,
        'cp-fx-star': drawStar,
        'cp-fx-flame': drawFlame,
        'cp-fx-drop': drawDrop,
        'cp-fx-bubble': drawBubble,
        'cp-fx-leaf': drawLeaf,
        'cp-fx-petal': drawPetal,
        'cp-fx-streak': drawStreak,
        'cp-fx-wisp': drawWisp,
        'cp-fx-pool': drawPool,
        'cp-fx-crescent': drawCrescent,
        'cp-fx-blossom': drawBlossom,
        'cp-fx-claw': () => drawMarks(CLAW_WIDTH, 96, [30, 50, 70], 5.5, false),
        'cp-fx-claw-core': () => drawMarks(CLAW_WIDTH, 96, [30, 50, 70], 5.5, true),
        'cp-fx-slash': () => drawMarks(SLASH_WIDTH, 48, [30], 7, false),
        'cp-fx-slash-core': () => drawMarks(SLASH_WIDTH, 48, [30], 7, true),
        'cp-fx-wave': drawWave,
        'cp-fx-rune-ring': drawRuneRing,
        'cp-fx-rune-star': drawRuneStar,
        'cp-fx-beam': drawBeam,
        'cp-fx-flare': drawFlare,
    };
    for (const [key, draw] of Object.entries(textures)) scene.textures.addCanvas(key, draw());
};

/** Plain points, which Graphics draws as it would vectors. */
const asVectors = (points: Point[]) => points as unknown as Phaser.Math.Vector2[];

/** Strokes a line through `points` in the graphics' current line style. */
const polyline = (g: Phaser.GameObjects.Graphics, points: readonly Point[]) => {
    g.beginPath();
    points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
    g.strokePath();
};

const ADD = Phaser.BlendModes.ADD;
const NORMAL = Phaser.BlendModes.NORMAL;
const FADE = { start: 1, end: 0 };
const AROUND = { min: 0, max: 360 };
/** Turns a particle along the way it flies, every frame, so a streak leads with its head. */
const ALONG = { onUpdate: (p: Particle) => (Math.atan2(p.velocityY, p.velocityX) * 180) / Math.PI };
/** The same for a texture drawn pointing up (a flame, a drop). */
const UPRIGHT = { onUpdate: (p: Particle) => (Math.atan2(p.velocityY, p.velocityX) * 180) / Math.PI + 90 };

/** What a shot looks like in flight. */
type ShotLook = {
    /** What flies, one image each. `light` for a head that is only a glow, added to what is
     *  under it. */
    heads: { texture: string; scale: number; origin?: number; tint?: number; light?: boolean }[];
    /** How high it arcs over the line, as a share of the distance it flies. */
    arc?: number;
    /** How far it weaves to either side of the line, in design pixels. */
    weave?: number;
    /** How far its heads circle the line as they fly, in design pixels: leaves spiralling. */
    orbit?: number;
    /** How many turns each head spins in flight; without, it faces the way it flies. */
    spin?: number;
    /** Drops onto its target out of the sky, gathering speed, rather than flying from the
     *  attacker: a meteor. */
    fall?: boolean;
    /** The tapered ribbon it leaves: its colours from tail to head, its width at the head in design
     *  pixels, a paler core down its middle, and `helix` for two strands twisting round the line
     *  that far apart. */
    ribbon: { stops: readonly number[]; width: number; core?: number; helix?: number };
    /** The particles it sheds, and how long each kind's last ones live. */
    trails: { texture: string; life: number; config: Burst }[];
};

/** Each element's shot; `u` is device pixels per design pixel. */
const shotLook = (element: Element | null, u: number, palette: readonly number[]): ShotLook => {
    switch (element) {
        case 'fire': {
            const c = COLOURS.fire;
            return {
                heads: [{ texture: 'cp-fx-fireball', scale: 1.15 * u, origin: FIREBALL_CORE }],
                arc: 0.06,
                ribbon: { stops: RIBBONS.fire, width: 22, core: 0xfff3b0 },
                trails: [
                    {
                        texture: 'cp-fx-streak',
                        life: 520,
                        config: { frequency: 16, lifespan: { min: 300, max: 520 }, speed: { min: 40 * u, max: 130 * u }, angle: AROUND, gravityY: -220 * u, rotate: ALONG, scale: { start: 0.55 * u, end: 0.1 * u }, alpha: FADE, tint: [c[0], c[1], c[2]], blendMode: ADD },
                    },
                ],
            };
        }
        case 'water': {
            const c = COLOURS.water;
            return {
                heads: [{ texture: 'cp-fx-water-orb', scale: 1.2 * u }],
                arc: 0.14,
                ribbon: { stops: RIBBONS.water, width: 7, core: 0xffffff, helix: 11 },
                trails: [
                    {
                        texture: 'cp-fx-drop',
                        life: 560,
                        config: { frequency: 22, lifespan: { min: 320, max: 560 }, speed: { min: 10 * u, max: 50 * u }, angle: { min: 60, max: 120 }, gravityY: 900 * u, rotate: UPRIGHT, scale: { start: 0.7 * u, end: 0.35 * u }, alpha: { start: 0.95, end: 0 }, tint: [c[1], c[2], c[3]], blendMode: NORMAL },
                    },
                ],
            };
        }
        case 'nature': {
            const c = COLOURS.nature;
            return {
                heads: [c[1], c[2], c[0]].map((tint) => ({ texture: 'cp-fx-leaf', scale: 1.3 * u, tint })),
                arc: 0.04,
                orbit: 30,
                spin: 3,
                ribbon: { stops: RIBBONS.nature, width: 5, helix: 16 },
                trails: [
                    {
                        texture: 'cp-fx-petal',
                        life: 760,
                        config: { frequency: 24, lifespan: { min: 460, max: 760 }, speed: { min: 10 * u, max: 40 * u }, angle: AROUND, gravityY: 90 * u, rotate: AROUND, scale: { start: 0.85 * u, end: 0.45 * u }, alpha: FADE, tint: [...PETALS], blendMode: NORMAL },
                    },
                ],
            };
        }
        case 'shadow':
            return {
                heads: [{ texture: 'cp-fx-shadow-orb', scale: 1.25 * u }],
                arc: 0.03,
                weave: 10,
                ribbon: { stops: RIBBONS.shadow, width: 20, core: 0xc39bff },
                trails: [
                    {
                        texture: 'cp-fx-wisp',
                        life: 700,
                        config: { frequency: 18, lifespan: { min: 420, max: 700 }, speed: { min: 10 * u, max: 30 * u }, angle: { min: -110, max: -70 }, gravityY: -40 * u, scale: { start: 0.55 * u, end: 1.1 * u }, alpha: { start: 0.8, end: 0 }, tint: [...INK], blendMode: NORMAL },
                    },
                ],
            };
        case 'cosmic': {
            const c = COLOURS.cosmic;
            return {
                heads: [{ texture: 'cp-fx-meteor', scale: 1.7 * u, origin: METEOR_CORE }],
                fall: true,
                ribbon: { stops: RIBBONS.cosmic, width: 24, core: c[0] },
                trails: [
                    {
                        texture: 'cp-fx-wisp',
                        life: 720,
                        config: { frequency: 20, lifespan: { min: 420, max: 720 }, speed: { min: 8 * u, max: 30 * u }, angle: AROUND, scale: { start: 0.45 * u, end: 1.1 * u }, alpha: { start: 0.55, end: 0 }, tint: [c[3], 0x34206e, c[2]], blendMode: NORMAL },
                    },
                    {
                        texture: 'cp-fx-streak',
                        life: 460,
                        config: { frequency: 14, lifespan: { min: 260, max: 460 }, speed: { min: 40 * u, max: 140 * u }, angle: AROUND, rotate: ALONG, scale: { start: 0.55 * u, end: 0.1 * u }, alpha: FADE, tint: [c[0], c[1], 0xffb347], blendMode: NORMAL },
                    },
                    {
                        texture: 'cp-fx-star',
                        life: 620,
                        config: { frequency: 30, lifespan: { min: 360, max: 620 }, speed: { min: 6 * u, max: 30 * u }, rotate: AROUND, scale: { start: 0.45 * u, end: 0 }, alpha: { values: [0, 1, 0.3, 1, 0] }, tint: [c[1], c[2]], blendMode: NORMAL },
                    },
                ],
            };
        }
        default:
            // A pet without an element (and lightning, which never flies) shoots a glowing mote in
            // its show's colours.
            return {
                heads: [{ texture: 'cp-spark', scale: 1.1 * u, tint: palette[0], light: true }],
                ribbon: { stops: palette.length > 0 ? palette : [0xffffff], width: 8 },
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
 *  sparks, leaves, wisps of smoke, or stardust. */
const auraOf = (element: Element | null, u: number, palette: readonly number[]): { texture: string; config: Burst; life: number } => {
    const rising = { angle: { min: -105, max: -75 } };
    switch (element) {
        case 'fire':
            return { texture: 'cp-fx-streak', life: 560, config: { ...rising, lifespan: { min: 320, max: 560 }, speed: { min: 70 * u, max: 160 * u }, gravityY: -120 * u, rotate: ALONG, scale: { start: 0.55 * u, end: 0.1 * u }, alpha: FADE, tint: [...COLOURS.fire], blendMode: ADD } };
        case 'water':
            return { texture: 'cp-fx-bubble', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 40 * u, max: 100 * u }, scale: { start: 0.18 * u, end: 0.36 * u }, alpha: { start: 1, end: 0 }, tint: [COLOURS.water[1], COLOURS.water[2]], blendMode: NORMAL } };
        case 'electric':
            return { texture: 'cp-fx-streak', life: 200, config: { angle: AROUND, lifespan: { min: 90, max: 200 }, speed: { min: 140 * u, max: 320 * u }, rotate: ALONG, scale: { start: 0.45 * u, end: 0 }, alpha: FADE, tint: [...COLOURS.electric], blendMode: ADD } };
        case 'nature':
            return { texture: 'cp-fx-leaf', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 50 * u, max: 120 * u }, rotate: AROUND, scale: { start: 0.8 * u, end: 0.4 * u }, alpha: FADE, tint: [COLOURS.nature[1], COLOURS.nature[3]], blendMode: NORMAL } };
        case 'shadow':
            return { texture: 'cp-fx-wisp', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 40 * u, max: 90 * u }, scale: { start: 0.5 * u, end: 1 * u }, alpha: { start: 0.75, end: 0 }, tint: [...INK], blendMode: NORMAL } };
        case 'cosmic':
            return { texture: 'cp-fx-star', life: 700, config: { ...rising, lifespan: { min: 450, max: 700 }, speed: { min: 30 * u, max: 90 * u }, rotate: AROUND, scale: { start: 0.5 * u, end: 0 }, alpha: { values: [0, 1, 0.3, 1, 0] }, tint: [...COLOURS.cosmic], blendMode: ADD } };
        default:
            return { texture: 'cp-spark', life: 500, config: { ...rising, lifespan: { min: 300, max: 500 }, speed: { min: 40 * u, max: 110 * u }, scale: { start: 0.4 * u, end: 0 }, alpha: FADE, tint: [...palette], blendMode: ADD } };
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
    /** Keeps an effect in hand until it ends, so a stage woken from a hidden tab can clear it. */
    own<T extends GameObject>(object: T): T;
};

/**
 * Draws the strikes' effects. Each is named for what it is (`fire:shot`, `electric:bolt`,
 * `water:impact`, `shadow:rend` and so on), and each is sized by the pet it leaves or lands on, so a
 * pet on a team battle's small tile is hit by a smaller fireball than a duel's. What an effect sets
 * off later goes through the stage's `later`, so a stage woken from a hidden tab drops it; clearing
 * an effect away does not, so nothing outlives its moment. Every named effect is gone within a
 * second of the blow.
 */
export class StrikeEffects {
    private readonly host: EffectHost;
    /** The floor's effects, under the pets, and the air's, over them. */
    private readonly floor: Phaser.GameObjects.Layer;
    private readonly air: Phaser.GameObjects.Layer;

    constructor(host: EffectHost) {
        this.host = host;
        this.floor = host.scene.add.layer().setDepth(0.9);
        this.air = host.scene.add.layer().setDepth(5);
        this.glow(this.floor, 0.6);
        this.glow(this.air, 0.6);
    }

    private get scene() {
        return this.host.scene;
    }

    /** A soft bloom over a layer: a blurred copy of it added over it, so its light glows. Where the
     *  GPU has no filters the effects are drawn without it. */
    private glow(layer: Phaser.GameObjects.Layer, amount: number) {
        try {
            layer.enableFilters();
            const bloom = layer.filters?.internal.addParallelFilters();
            if (!bloom) return;
            bloom.top.addBlur(0, 2, 2, 1.1);
            bloom.blend.blendMode = ADD;
            bloom.blend.amount = amount;
        } catch {
            // No bloom here; the effects still draw.
        }
    }

    /** Puts an effect on the air's layer, or the floor's, and keeps it in hand. */
    private put<T extends GameObject>(object: T, floor = false): T {
        (floor ? this.floor : this.air).add(object);
        return this.host.own(object);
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

    /** Fires `count` particles of `texture` from `at` at once, on the air's layer or the floor's. */
    private burst(at: Point, texture: string, count: number, config: Burst, lifeMs: number, floor = false) {
        const n = Math.round(count);
        if (n <= 0) return;
        const emitter = this.put(this.scene.add.particles(at.x, at.y, texture, { ...config, emitting: false }), floor).setDepth(5);
        emitter.explode(n);
        this.spend(emitter, lifeMs + 60);
    }

    /** A soft glow that swells and fades at once: the heat round a blow. */
    private flash(at: Point, colour: number, scale: number, ms: number, name = '') {
        const glow = this.put(this.scene.add.image(at.x, at.y, 'cp-spark')).setTint(colour).setBlendMode(ADD).setScale(scale * 0.3).setDepth(5.1).setName(name);
        this.scene.tweens.add({ targets: glow, scale, alpha: 0, duration: ms, ease: 'Quad.Out' });
        this.spend(glow, ms);
    }

    /** A cross of light flaring `reach` stage pixels at once and fading as it turns a little: where
     *  a blow lands. */
    private cross(at: Point, colour: number, reach: number, ms: number, name = '') {
        const flare = this.put(this.scene.add.image(at.x, at.y, 'cp-fx-flare')).setTint(colour).setBlendMode(ADD).setScale(0.15).setDepth(5.3).setName(name);
        this.scene.tweens.add({ targets: flare, scale: reach / FLARE, alpha: 0, angle: 18, duration: ms, ease: 'Cubic.Out' });
        this.spend(flare, ms);
    }

    /** A thin ring widening to `radius` stage pixels as it fades: upright in the air, or laid flat
     *  on the floor (`floor`). */
    private ring(at: Point, colour: number, radius: number, ms: number, floor = false, name = '') {
        const squash = floor ? FLAT : 1;
        const ring = this.put(this.scene.add.image(at.x, at.y, 'cp-fx-wave'), floor).setTint(colour).setScale(0.12, 0.12 * squash).setDepth(5).setName(name);
        this.scene.tweens.add({ targets: ring, scaleX: radius / WAVE, scaleY: (radius * squash) / WAVE, alpha: 0, duration: ms, ease: 'Cubic.Out' });
        this.spend(ring, ms);
    }

    /** A shockwave running out over the floor from a pet's feet: a crisp ring and a quicker white
     *  one inside it, as wide as `radius` stage pixels. */
    private quake(feet: Point, colour: number, radius: number, name: string) {
        this.ring(feet, colour, radius, 520, true, name);
        this.ring(feet, 0xffffff, radius * 0.7, 380, true, name);
    }

    /** A column of light rising from `feet` to `height` stage pixels and narrowing as it fades: a
     *  coloured body, and a brighter core of `core`'s colour where one is given. */
    private column(feet: Point, colour: number, width: number, height: number, ms: number, name: string, core?: number) {
        const layers = [
            { tint: colour, blend: NORMAL, across: 1, alpha: 0.85 },
            ...(core !== undefined ? [{ tint: core, blend: ADD, across: 0.3, alpha: 0.7 }] : []),
        ];
        for (const layer of layers) {
            const beam = this.put(this.scene.add.image(feet.x, feet.y, 'cp-fx-beam'))
                .setOrigin(0.5, 1)
                .setTint(layer.tint)
                .setBlendMode(layer.blend)
                .setAlpha(layer.alpha)
                .setDepth(5.05)
                .setScale((width * layer.across) / BEAM_W, 0.05)
                .setName(name);
            this.scene.tweens.add({ targets: beam, scaleY: height / BEAM_H, duration: ms * 0.3, ease: 'Cubic.Out' });
            this.scene.tweens.add({ targets: beam, alpha: 0, scaleX: (width * layer.across * 0.3) / BEAM_W, delay: ms * 0.3, duration: ms * 0.7, ease: 'Quad.In' });
            this.spend(beam, ms);
        }
    }

    /** A bloom of the element's light over the whole fight, from where a critical hit lands. */
    private bloom(at: Point, colour: number, name: string) {
        const cam = this.scene.cameras.main;
        const reach = Math.max(cam.width, cam.height) * 1.3;
        const light = this.put(this.scene.add.image(at.x, at.y, 'cp-spark')).setTint(colour).setBlendMode(ADD).setAlpha(0.6).setScale(reach / 64).setDepth(5.3).setName(name);
        this.scene.tweens.add({ targets: light, alpha: 0, duration: 340, ease: 'Quad.Out' });
        this.spend(light, 340);
    }

    /**
     * The attacker gathering itself, from the strike's start until its blow lands `ms` later: its
     * element rising off it, and, for a pet that casts or shoots (`casting`), a rune circle opening
     * on the floor under its feet, its ring of runes and its star turning opposite ways, with a
     * faint column of its light.
     */
    cast(element: Element | null, feet: Point, size: number, casting: boolean, ms: number, palette: readonly number[]) {
        const u = this.unit(size);
        const name = `${element ?? 'neutral'}:cast`;
        const room = this.room(size);
        const tint = element ? EDGE[element] : (palette[0] ?? 0xffffff);
        const aura = auraOf(element, u, palette);
        const rising = this.put(
            this.scene.add.particles(feet.x, feet.y - size * 0.35, aura.texture, {
                ...aura.config,
                x: { min: -0.38 * size, max: 0.38 * size },
                y: { min: -0.3 * size, max: 0.3 * size },
                frequency: element === 'electric' ? 22 : 45,
                quantity: element === 'electric' ? 2 : 1,
            }),
        )
            .setDepth(5)
            .setName(name);
        this.scene.time.delayedCall(ms, () => rising.stop());
        this.spend(rising, ms + aura.life);
        if (!casting) return;
        // The circle turns on the floor: its parts spin inside a holder that lays them flat, as a
        // circle flattened first would spin as an ellipse.
        const ring = this.scene.add.image(0, 0, 'cp-fx-rune-ring').setTint(tint).setScale(0.3);
        const star = this.scene.add.image(0, 0, 'cp-fx-rune-star').setTint(tint).setScale(0.3).setAlpha(0.9);
        const holder = this.put(this.scene.add.container(feet.x, feet.y, [ring, star]), true).setScale(1, FLAT).setDepth(1).setAlpha(0).setName(name);
        const across = (room * 0.72) / RUNE;
        this.scene.tweens.add({ targets: holder, alpha: 1, duration: 140, ease: 'Quad.Out' });
        this.scene.tweens.add({ targets: [ring, star], scale: across, duration: 240, ease: 'Back.Out' });
        this.scene.tweens.add({ targets: ring, rotation: Math.PI * 0.6, duration: ms + 380, ease: 'Sine.InOut' });
        this.scene.tweens.add({ targets: star, rotation: -Math.PI * 0.9, duration: ms + 380, ease: 'Sine.InOut' });
        this.scene.tweens.add({ targets: holder, alpha: 0, delay: ms, duration: 360, ease: 'Quad.In' });
        this.spend(holder, ms + 380);
        this.column(feet, tint, room * 0.8, room * 1.3, ms + 240, name);
    }

    /** A tapered ribbon along `path` from `tail` to `head` (shares of the flight), widest and
     *  brightest at the head: two strands twisting round the line for a helix. */
    private ribbon(g: Phaser.GameObjects.Graphics, look: ShotLook['ribbon'], path: (t: number) => Point, normal: Point, tail: number, head: number, u: number) {
        g.clear();
        if (head - tail <= 0.001) return;
        const steps = 18;
        const strands = look.helix ? [-1, 1] : [0];
        const { stops } = look;
        for (const strand of strands) {
            const points = Array.from({ length: steps + 1 }, (_, i) => {
                const t = tail + ((head - tail) * i) / steps;
                const at = path(t);
                const twist = strand * (look.helix ?? 0) * u * Math.sin(t * Math.PI * 6) * (0.3 + 0.7 * (i / steps));
                return { x: at.x + normal.x * twist, y: at.y + normal.y * twist };
            });
            for (let i = 1; i <= steps; i++) {
                const w = i / steps;
                const colour = stops[Math.min(stops.length - 1, Math.floor(w * stops.length))]!;
                g.lineStyle(look.width * u * (0.12 + 0.88 * w), colour, 0.15 + 0.85 * w);
                g.lineBetween(points[i - 1]!.x, points[i - 1]!.y, points[i]!.x, points[i]!.y);
            }
            if (look.core !== undefined) {
                for (let i = Math.ceil(steps / 2); i <= steps; i++) {
                    const w = i / steps;
                    g.lineStyle(look.width * u * 0.28 * w, look.core, w);
                    g.lineBetween(points[i - 1]!.x, points[i - 1]!.y, points[i]!.x, points[i]!.y);
                }
            }
        }
    }

    /**
     * A shot from `launch` that lands on `to` `flightMs` from now: a fireball arcing a little in a
     * ribbon of flame and shedding embers, a water orb lobbed high in a twin spiral, three leaves
     * spiralling round the line in a drift of petals, a shadow orb weaving in a ribbon of ink, a
     * meteor plunging out of the sky onto its target in a ribbon of gold fire and violet smoke, or
     * a mote in the show's colours. It is spent as it lands; its ribbon draws in behind it, and its
     * last particles fade.
     */
    shot(element: Element | null, launch: Point, to: Point, flightMs: number, size: number, palette: readonly number[]) {
        const { scene } = this;
        const u = this.unit(size);
        const look = shotLook(element, u, palette);
        // A meteor appears high over the field, a little back toward the attacker, and plunges
        // onto its target from there.
        const across = to.x - launch.x;
        const from = look.fall ? { x: to.x - across * 0.35, y: to.y - Math.max(Math.abs(across) * 0.9, this.room(size) * 3) } : launch;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy) || 1;
        // Square to the line, for weaving and spiralling.
        const nx = -dy / dist;
        const ny = dx / dist;
        const heads = look.heads.map((head) =>
            this.put(scene.add.image(from.x, from.y, head.texture))
                .setOrigin(head.origin ?? 0.5, 0.5)
                .setScale(head.scale)
                .setTint(head.tint ?? 0xffffff)
                .setBlendMode(head.light ? ADD : NORMAL)
                .setDepth(5.2)
                .setName(`${element ?? 'neutral'}:shot`),
        );
        const ribbon = this.put(scene.add.graphics()).setDepth(5.15).setName(`${element ?? 'neutral'}:trail`);
        // The particles follow the middle of the shot, wherever its heads circle.
        const middle = { x: from.x, y: from.y };
        const trails = look.trails.map((trail) => this.put(scene.add.particles(0, 0, trail.texture, { ...trail.config, follow: middle })).setDepth(5));
        const { arc = 0, weave = 0, orbit = 0, spin = 0 } = look;
        // A fall gathers speed as it comes down.
        const pace = look.fall ? (t: number) => t * (0.45 + 0.55 * t) : (t: number) => t;
        const path = (step: number) => {
            const t = pace(step);
            const side = weave * u * Math.sin(t * Math.PI * 3) * (1 - t);
            const lift = arc * dist * Math.sin(Math.PI * t);
            return { x: from.x + dx * t + nx * side, y: from.y + dy * t + ny * side - lift };
        };
        const normal = { x: nx, y: ny };
        // The ribbon reaches back over half the flight.
        const reach = 0.5;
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
            if (ribbon.active) this.ribbon(ribbon, look.ribbon, path, normal, Math.max(0, t - reach), t, u);
        });
        this.spend(heads, flightMs);
        // Once the shot has landed its ribbon draws in behind it, its tail catching up.
        this.host.later(flightMs, () =>
            this.drive(ribbon, 150, 'Quad.Out', (s) => {
                if (ribbon.active) this.ribbon(ribbon, look.ribbon, path, normal, 1 - reach + reach * s, 1, u);
            }),
        );
        this.spend(ribbon, flightMs + 160);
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
        g.lineStyle(16 * u, c[3], 0.28 * strength);
        polyline(g, points);
        g.lineStyle(6 * u, c[1], 0.9 * strength);
        polyline(g, points);
        g.lineStyle(2.4 * u, c[0], strength);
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
        const g = this.put(this.scene.add.graphics()).setDepth(5.2);
        this.forked(g, from, to, u, 4, 'electric:bolt');
        this.flash(from, COLOURS.electric[1], 1.6 * u, 160);
    }

    /** Lightning gathering round a pet as it rears back: sparks crackling about it until `ms`
     *  from now, when it lets fly. */
    charge(at: Point, size: number, ms: number) {
        const u = this.unit(size);
        const c = COLOURS.electric;
        const near = { min: -0.4 * size, max: 0.4 * size };
        const sparks = this.put(
            this.scene.add.particles(at.x, at.y, 'cp-fx-streak', {
                x: near,
                y: near,
                frequency: 20,
                quantity: 2,
                lifespan: { min: 80, max: 180 },
                speed: { min: 60 * u, max: 160 * u },
                rotate: ALONG,
                scale: { start: 0.4 * u, end: 0 },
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
        const g = this.put(this.scene.add.graphics()).setDepth(5.1).setName(`${element ?? 'neutral'}:swipe`);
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
            const pieces = 14;
            for (let i = 0; i < pieces; i++) {
                const a0 = tail + ((head - tail) * i) / pieces;
                const a1 = tail + ((head - tail) * (i + 1)) / pieces;
                const w = (i + 1) / pieces;
                for (const [width, tint, alpha] of [
                    [22 * u * w, colour, 0.7 * w],
                    [5 * u * w, 0xffffff, 0.95 * w],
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
        const length = this.room(size) * (reach ? 1.6 : 1.4) * Math.sqrt(show.power);
        const texture = reach ? 'cp-fx-slash' : 'cp-fx-claw';
        const scale = length / (reach ? SLASH_WIDTH : CLAW_WIDTH);
        const start = { x: at.x - (Math.cos(angle) * length) / 2, y: at.y - (Math.sin(angle) * length) / 2 };
        const layers = [
            this.put(this.scene.add.image(start.x, start.y, texture)).setTint(colour).setName(`${element ?? 'neutral'}:mark`),
            this.put(this.scene.add.image(start.x, start.y, `${texture}-core`)),
        ];
        for (const layer of layers) {
            layer.setOrigin(0, 0.5).setRotation(angle).setFlipY(facing < 0).setBlendMode(ADD).setDepth(5.2).setScale(scale * 0.1, scale);
            this.scene.tweens.add({ targets: layer, scaleX: scale, duration: 70, ease: 'Quad.Out' });
            this.scene.tweens.add({ targets: layer, alpha: 0, delay: 140, duration: 240 });
        }
        this.spend(layers, 400);
    }

    /**
     * A ruleset layout 5 event that is not a blow, drawn on the pet it happened to (`v`), from the
     * pet it came from (`a`, the same pet for a heal on itself, a cleanse or a lost turn). Each kind
     * has a look and a name of its own:
     * - a splash or volley hit (`spill:hit`) bursts in its strike's colours from the striker's side,
     *   and a guardian's share (`guardian:shield`) breaks on a ring of blue light;
     * - a burn (`burn:tick`) licks up in flames, decay (`decay:tick`) rises in dark wisps over a
     *   sickly ring, and a blast (`blast:wave`) runs out over the floor as a shockwave;
     * - thorns (`thorns:barbs`) fly back at the striker, a spell mirror (`mirror:return`) flashes
     *   violet on the wearer and the caster, and a whole reflection (`reflect:return`) in gold;
     * - regeneration (`regen:motes`) rises in green motes, a medic's mending (`medic:mend`) in a
     *   column of soft light, and lifesteal (`lifesteal:drain`) in crimson;
     * - a cleanse (`cleanse:wash`) washes over its pet in white, a lost turn (`stun:stars`) circles
     *   its head with stars, and a fizzle (`fizzle:puff`) puffs grey off the caster.
     */
    event(kind: number, a: EventSpot, v: EventSpot, palette: readonly number[]) {
        const u = this.unit(v.size);
        const room = this.room(v.size);
        const head = { x: v.at.x, y: v.at.y - v.size * 0.35 };
        // From the pet the event came from toward the one it reached, for anything sent across.
        const dx = v.at.x - a.at.x;
        const dy = v.at.y - a.at.y;
        const away = dx === 0 && dy === 0 ? -90 : (Math.atan2(dy, dx) * 180) / Math.PI;
        const streaks = (at: Point, tint: number[], count: number, angle = AROUND) =>
            this.burst(at, 'cp-fx-streak', count, { lifespan: { min: 180, max: 420 }, speed: { min: 200 * u, max: 460 * u }, angle, rotate: ALONG, scale: { start: 0.6 * u, end: 0.1 * u }, alpha: FADE, tint, blendMode: ADD }, 420);
        const rising = (at: Point, texture: string, tint: number[], count: number) =>
            this.burst(at, texture, count, { x: { min: -0.25 * room, max: 0.25 * room }, lifespan: { min: 600, max: 1000 }, speed: { min: 40 * u, max: 110 * u }, angle: { min: -105, max: -75 }, gravityY: -60 * u, scale: { start: 0.55 * u, end: 0.05 * u }, alpha: FADE, tint, blendMode: ADD }, 1000);
        switch (kind) {
            case EVENT_KINDS.area:
            case EVENT_KINDS.volley:
                streaks(v.at, [...palette], 10, { min: away - 35, max: away + 35 });
                this.cross(v.at, palette[0] ?? 0xfff3d6, room * 0.7, 220, 'spill:hit');
                break;
            case EVENT_KINDS.guardian:
                this.ring(v.at, 0x7dd6ff, room * 0.75, 420, false, 'guardian:shield');
                this.cross(v.at, 0xd6f2ff, room * 0.6, 220, 'guardian:shield');
                break;
            case EVENT_KINDS.burn:
                this.burst(v.feet, 'cp-fx-flame', 9, { x: { min: -0.25 * room, max: 0.25 * room }, lifespan: { min: 320, max: 560 }, speed: { min: 80 * u, max: 180 * u }, angle: { min: -100, max: -80 }, gravityY: -160 * u, rotate: UPRIGHT, scale: { start: 1.1 * u, end: 0.2 * u }, alpha: FADE, tint: [0xffd27a, 0xff8a3c, 0xff5a2a], blendMode: NORMAL }, 560);
                this.cross(v.at, 0xff8a3c, room * 0.55, 220, 'burn:tick');
                break;
            case EVENT_KINDS.decay:
                rising(v.at, 'cp-fx-wisp', [0x3a2a44, 0x5a7a3a, 0x2a2030], 7);
                this.ring(v.feet, 0x6a8a3a, room * 0.7, 480, true, 'decay:tick');
                break;
            case EVENT_KINDS.blast:
                this.quake(v.feet, 0xffb347, room * 1.2, 'blast:wave');
                this.cross(v.at, 0xfff3d6, room * 0.85, 240, 'blast:wave');
                streaks(v.at, [0xffb347, 0xfff3d6], 12);
                break;
            case EVENT_KINDS.thorns:
                this.fling(a, v, [0x3f8f2a, 0x8fd16a, 0xd8f5b0], 10, 0x8fd16a, 'thorns:barbs');
                break;
            case EVENT_KINDS.spellMirror:
                this.ring(a.at, 0xb58cff, this.room(a.size) * 0.6, 360, false, 'mirror:return');
                this.fling(a, v, [0xb58cff, 0xe8dcff], 8, 0xb58cff, 'mirror:return');
                break;
            case EVENT_KINDS.reflect:
                this.ring(a.at, 0xffd25a, this.room(a.size) * 0.75, 420, false, 'reflect:return');
                this.fling(a, v, [0xffd25a, 0xfff3b0], 14, 0xfff3b0, 'reflect:return');
                break;
            case EVENT_KINDS.regeneration:
                rising(v.at, 'cp-spark', [0x74e3ad, 0xc8ff8a], 12);
                this.ring(v.feet, 0x74e3ad, room * 0.6, 520, true, 'regen:motes');
                break;
            case EVENT_KINDS.medic:
                this.column(v.feet, 0x74e3ad, room * 0.5, room * 1.6, 620, 'medic:mend', 0xffffff);
                rising(v.at, 'cp-spark', [0x74e3ad, 0xffffff], 8);
                break;
            case EVENT_KINDS.lifesteal:
                rising(v.at, 'cp-spark', [0xff5a6a, 0xffa0a8], 12);
                this.cross(v.at, 0xff5a6a, room * 0.45, 260, 'lifesteal:drain');
                break;
            case EVENT_KINDS.cleanse:
                this.ring(v.at, 0xffffff, room * 0.9, 520, false, 'cleanse:wash');
                rising(v.at, 'cp-fx-star', [0xffffff, 0xe8e2ff], 8);
                break;
            case EVENT_KINDS.lostTurn:
                this.stars(head, u);
                break;
            case EVENT_KINDS.fizzle:
                rising(a.at, 'cp-fx-wisp', [0x9a96a8, 0xc8c4d4], 6);
                this.ring(a.at, 0x9a96a8, this.room(a.size) * 0.4, 360, false, 'fizzle:puff');
                break;
        }
    }

    /**
     * What an item made of a blow, drawn over the struck pet with the blow itself: a dodge
     * (`dodge:whiff`), a stun's stars (`stun:stars`), a silence's seal (`silence:seal`), a doubled
     * block (`block:shield`), armour breaking (`break:shards`), a wound that cuts healing
     * (`wound:mark`), an ignite (`burn:ignite`), a slow (`slow:frost`), a second life rising
     * (`life:rise`), a last stand holding (`stand:hold`) and an execute (`execute:slash`).
     */
    marks(flags: number, v: EventSpot) {
        const u = this.unit(v.size);
        const room = this.room(v.size);
        const head = { x: v.at.x, y: v.at.y - v.size * 0.35 };
        const has = (bit: number) => (flags & bit) !== 0;
        if (has(EVENT_FLAGS.dodged)) {
            this.burst(v.at, 'cp-fx-streak', 6, { lifespan: { min: 160, max: 300 }, speed: { min: 260 * u, max: 420 * u }, angle: { min: -20, max: 20 }, rotate: ALONG, scale: { start: 0.5 * u, end: 0.1 * u }, alpha: FADE, tint: [0xffffff, 0xd6f2ff], blendMode: ADD }, 300);
            this.ring(v.at, 0xffffff, room * 0.5, 260, false, 'dodge:whiff');
        }
        if (has(EVENT_FLAGS.stun)) this.stars(head, u);
        if (has(EVENT_FLAGS.silence)) this.ring(head, 0xb58cff, room * 0.4, 420, false, 'silence:seal');
        if (has(EVENT_FLAGS.blockDoubled)) this.cross(v.at, 0x7dd6ff, room * 0.7, 240, 'block:shield');
        if (has(EVENT_FLAGS.armourBreak)) {
            this.burst(v.at, 'cp-fx-streak', 10, { lifespan: { min: 300, max: 600 }, speed: { min: 120 * u, max: 300 * u }, angle: { min: 20, max: 160 }, gravityY: 600 * u, rotate: ALONG, scale: { start: 0.5 * u, end: 0.1 * u }, alpha: FADE, tint: [0xb8b8c8, 0x8a8a9a], blendMode: NORMAL }, 600);
            this.cross(v.at, 0xb8b8c8, room * 0.55, 220, 'break:shards');
        }
        if (has(EVENT_FLAGS.healCut)) this.cross(v.at, 0x8a1a2a, room * 0.5, 320, 'wound:mark');
        if (has(EVENT_FLAGS.burn)) this.cross(v.at, 0xff8a3c, room * 0.45, 260, 'burn:ignite');
        if (has(EVENT_FLAGS.slow)) this.ring(v.feet, 0xb8e8ff, room * 0.8, 520, true, 'slow:frost');
        if (has(EVENT_FLAGS.secondLife)) this.column(v.feet, 0xffd25a, room * 0.6, room * 2, 700, 'life:rise', 0xfff3b0);
        if (has(EVENT_FLAGS.lastStand)) this.ring(v.at, 0xffd25a, room * 0.6, 520, false, 'stand:hold');
        if (has(EVENT_FLAGS.execute)) this.cross(v.at, 0xff3a3a, room * 1.1, 300, 'execute:slash');
    }

    /**
     * A volley flung from `a` at `v`, arriving as one, then breaking on `v` in a cross of
     * `flare`'s colour, all named `name`: what is sent back at a striker.
     */
    private fling(a: EventSpot, v: EventSpot, tint: number[], count: number, flare: number, name: string) {
        const u = this.unit(a.size);
        const dist = Math.hypot(v.at.x - a.at.x, v.at.y - a.at.y);
        const angle = (Math.atan2(v.at.y - a.at.y, v.at.x - a.at.x) * 180) / Math.PI;
        const flightMs = 260;
        // Fast enough to cover the distance in the flight, so the volley lands as one.
        const speed = (dist / flightMs) * 1000;
        this.burst(a.at, 'cp-fx-streak', count, { lifespan: { min: flightMs, max: flightMs + 40 }, speed: { min: speed * 0.95, max: speed * 1.05 }, angle: { min: angle - 6, max: angle + 6 }, rotate: ALONG, scale: { start: 0.9 * u, end: 0.5 * u }, alpha: { start: 1, end: 0.6 }, tint, blendMode: ADD }, flightMs + 40);
        this.flash(a.at, flare, 0.6 * u, 200, name);
        this.host.later(flightMs - 20, () => this.cross(v.at, flare, this.room(v.size) * 0.7, 240, name));
    }

    /** Stars circling over a stunned pet's head, `stun:stars`. */
    private stars(head: Point, u: number) {
        this.burst(head, 'cp-fx-star', 6, { lifespan: { min: 650, max: 850 }, speed: { min: 30 * u, max: 60 * u }, angle: AROUND, scale: { start: 0.8 * u, end: 0.35 * u }, alpha: FADE, rotate: { min: 0, max: 360 }, tint: [0xffe94a, 0xfff3b0], blendMode: ADD }, 850);
        this.ring(head, 0xffe94a, 36 * u, 650, false, 'stun:stars');
    }

    /**
     * Where a blow lands on a pet `size` across standing at `feet`, in the attacker's element and as
     * big as the show's power (an advantage, a critical hit or a knockout makes it bigger): a cross
     * of light, and for a blow that did damage the element's finisher, a shockwave over the floor
     * and, on a critical hit, a bloom over the fight. A blow that did no damage only flares and
     * throws a few sparks. Returns false for a pet without an element, whose burst the stage draws
     * in its show's colours.
     */
    hit(element: Element | null, at: Point, size: number, show: StrikeShow, feet: Point = { x: at.x, y: at.y + size / 2 }): boolean {
        if (!element) return false;
        const u = this.unit(size);
        const p = show.power;
        const grown = Math.sqrt(p);
        const name = `${element}:impact`;
        const c = COLOURS[element];
        const room = this.room(size);
        const landed = show.landed;
        // The cross of light, as big as the blow. Shadow's blow is darkness swelling instead.
        if (element === 'shadow') {
            const dark = this.put(this.scene.add.image(at.x, at.y, 'cp-fx-shadow-orb')).setScale(0.3 * u).setAlpha(0.75).setDepth(5.1).setName(name);
            this.scene.tweens.add({ targets: dark, scale: 1.2 * u * p, alpha: 0, duration: 180, ease: 'Cubic.Out' });
            this.spend(dark, 180);
            this.cross(at, FLASH.shadow, room * 0.9 * p, 220, 'shadow:flare');
        } else {
            this.cross(at, FLASH[element], room * (element === 'fire' ? 0.95 : 1.15) * p, landed ? 260 : 180, name);
        }
        // Sparks streaking away from the blow.
        this.burst(at, 'cp-fx-streak', (landed ? 14 : 5) * p, { lifespan: { min: 160, max: 380 }, speed: { min: 240 * u * grown, max: 560 * u * grown }, angle: AROUND, rotate: ALONG, scale: { start: 0.7 * u, end: 0.1 * u }, alpha: FADE, tint: [FLASH[element], c[1], EDGE[element]], blendMode: ADD }, 380);
        if (!landed) return true;
        switch (element) {
            case 'fire':
                this.inferno(at, feet, room, u, p);
                break;
            case 'water':
                this.tide(at, feet, room, u, p);
                break;
            case 'electric':
                this.crackle(at, size, u);
                this.thunder(feet, room, u, p);
                break;
            case 'nature':
                this.blossom(at, feet, room, u, p);
                break;
            case 'shadow':
                this.rend(at, feet, room, u, p);
                break;
            case 'cosmic':
                this.meteor(at, feet, room, u, p, show.delivery === 'ranged');
                break;
        }
        this.quake(feet, EDGE[element], room * 1.1 * grown, `${element}:quake`);
        if (show.shake >= 9) this.bloom(at, EDGE[element], `${element}:bloom`);
        return true;
    }

    /** Fire's finisher: a crown of flame bursting from the blow and licking up, a pillar of fire
     *  from under the pet with flames roaring up it, embers drifting up as they cool, a scorch on
     *  the floor, and smoke after. */
    private inferno(at: Point, feet: Point, room: number, u: number, p: number) {
        const c = COLOURS.fire;
        const grown = Math.sqrt(p);
        this.burst(at, 'cp-fx-flame', 14 * p, { lifespan: { min: 380, max: 640 }, speed: { min: 150 * u * grown, max: 320 * u * grown }, angle: { min: -175, max: -5 }, gravityY: -280 * u, rotate: UPRIGHT, scale: { start: 1.8 * u * grown, end: 0.3 * u }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: NORMAL }, 640);
        this.column(feet, c[2], room * 0.85 * grown, room * 2.3 * grown, 620, 'fire:eruption', c[0]);
        this.burst(feet, 'cp-fx-flame', 14 * p, { x: { min: -0.2 * room, max: 0.2 * room }, lifespan: { min: 300, max: 540 }, speed: { min: 260 * u * grown, max: 520 * u * grown }, angle: { min: -97, max: -83 }, gravityY: -200 * u, scale: { start: 1.3 * u * grown, end: 0.2 * u }, alpha: FADE, tint: [c[0], c[1], c[2]], blendMode: NORMAL }, 540);
        this.burst(at, 'cp-fx-streak', 16 * p, { lifespan: { min: 500, max: 900 }, speed: { min: 120 * u, max: 320 * u }, angle: { min: -160, max: -20 }, gravityY: -60 * u, rotate: ALONG, scale: { start: 0.5 * u, end: 0.1 * u }, alpha: FADE, tint: [c[0], c[1]], blendMode: ADD }, 900);
        const scorch = this.put(this.scene.add.image(feet.x, feet.y, 'cp-fx-pool'), true).setTint(0x2a1206).setScale((room * 0.6) / POOL, ((room * 0.6) / POOL) * FLAT).setAlpha(0.7).setDepth(0.5).setName('fire:eruption');
        this.scene.tweens.add({ targets: scorch, alpha: 0, delay: 360, duration: 540 });
        this.spend(scorch, 900);
        this.host.later(200, () =>
            this.burst(at, 'cp-fx-wisp', 6 * p, { x: { min: -0.25 * room, max: 0.25 * room }, lifespan: { min: 700, max: 1000 }, speed: { min: 30 * u, max: 70 * u }, angle: { min: -100, max: -80 }, scale: { start: 0.7 * u, end: 1.6 * u }, alpha: { start: 0.45, end: 0 }, tint: [0x4a3a34, 0x2e2420, 0x5c4c44], blendMode: NORMAL }, 1000),
        );
    }

    /** Water's finisher: a bubble of water swelling over the pet and bursting into spray, drops
     *  thrown up that fall back, a slim spout, and ripples running out over the floor. */
    private tide(at: Point, feet: Point, room: number, u: number, p: number) {
        const c = COLOURS.water;
        const grown = Math.sqrt(p);
        const dome = this.put(this.scene.add.image(at.x, at.y, 'cp-fx-bubble')).setTint(c[2]).setScale(0.15).setDepth(5.05).setName('water:dome');
        const full = (room * 0.7 * grown) / BUBBLE;
        this.scene.tweens.add({ targets: dome, scale: full, duration: 200, ease: 'Cubic.Out' });
        this.scene.tweens.add({ targets: dome, scale: full * 1.18, alpha: 0, delay: 200, duration: 130, ease: 'Quad.Out' });
        this.spend(dome, 330);
        this.host.later(200, () =>
            this.burst(at, 'cp-fx-drop', 22 * p, { x: { min: -0.4 * room, max: 0.4 * room }, y: { min: -0.4 * room, max: 0.3 * room }, lifespan: { min: 520, max: 820 }, speed: { min: 160 * u * grown, max: 380 * u * grown }, angle: { min: -160, max: -20 }, gravityY: 1200 * u, rotate: UPRIGHT, scale: { start: 0.95 * u, end: 0.5 * u }, alpha: { start: 1, end: 0.2 }, tint: [c[1], c[2], c[3]], blendMode: NORMAL }, 820),
        );
        this.column(feet, c[3], room * 0.55 * grown, room * 1.9 * grown, 520, 'water:geyser', c[0]);
        for (let i = 0; i < 3; i++) this.host.later(i * 110, () => this.ring(feet, i === 0 ? c[1] : c[2], room * (0.9 + i * 0.3) * grown, 620, true, 'water:ripple'));
    }

    /** Electric's finisher: a bolt falling out of the sky onto the pet, flickering, with sparks
     *  thrown up off the floor where it strikes. */
    private thunder(feet: Point, room: number, u: number, p: number) {
        const c = COLOURS.electric;
        const sky = { x: feet.x + (Math.random() - 0.5) * room * 0.6, y: Math.min(0, feet.y - room * 6) };
        const g = this.put(this.scene.add.graphics()).setDepth(5.25);
        this.forked(g, sky, feet, u * Math.sqrt(p), 3, 'electric:thunder');
        this.flash(feet, c[1], 2.4 * u * p, 260);
        this.burst(feet, 'cp-fx-streak', 16 * p, { lifespan: { min: 140, max: 320 }, speed: { min: 260 * u, max: 560 * u }, angle: { min: -170, max: -10 }, gravityY: 600 * u, rotate: ALONG, scale: { start: 0.6 * u, end: 0.1 * u }, alpha: FADE, tint: [c[0], c[1], c[3]], blendMode: ADD }, 320);
    }

    /** Nature's finisher: a blossom opening flat on the floor under the pet over a rosette of
     *  leaves, thorned vines curling up round it, and petals and leaves drifting down. */
    private blossom(at: Point, feet: Point, room: number, u: number, p: number) {
        const c = COLOURS.nature;
        const grown = Math.sqrt(p);
        const leaves = this.scene.add.image(0, 0, 'cp-fx-blossom').setTint(c[3]).setScale(0.1);
        const flower = this.scene.add.image(0, 0, 'cp-fx-blossom').setTint(0xffb3d9).setScale(0.1).setRotation(Math.PI / 8);
        const bed = this.put(this.scene.add.container(feet.x, feet.y, [leaves, flower]), true).setScale(1, FLAT).setDepth(1).setName('nature:bloom');
        const open = (room * 0.75 * grown) / BLOSSOM;
        this.scene.tweens.add({ targets: leaves, scale: open * 1.2, rotation: -0.5, duration: 320, ease: 'Back.Out' });
        this.scene.tweens.add({ targets: flower, scale: open * 0.85, rotation: Math.PI / 8 + 0.6, duration: 360, ease: 'Back.Out' });
        this.scene.tweens.add({ targets: bed, alpha: 0, delay: 480, duration: 380 });
        this.spend(bed, 860);
        this.vines(feet, room, u, p);
        this.burst({ x: at.x, y: at.y - room * 0.5 }, 'cp-fx-petal', 14 * p, { x: { min: -0.7 * room, max: 0.7 * room }, lifespan: { min: 700, max: 1000 }, speed: { min: 20 * u, max: 70 * u }, angle: { min: -120, max: -60 }, gravityY: 110 * u, rotate: AROUND, scale: { start: 1 * u, end: 0.6 * u }, alpha: { start: 1, end: 0 }, tint: [...PETALS], blendMode: NORMAL }, 1000);
        this.burst(at, 'cp-fx-leaf', 10 * p, { lifespan: { min: 600, max: 900 }, speed: { min: 140 * u, max: 320 * u }, angle: AROUND, gravityY: 240 * u, rotate: AROUND, scale: { start: 1.1 * u, end: 0.6 * u }, alpha: FADE, tint: [c[1], c[2], c[3]], blendMode: NORMAL }, 900);
    }

    /** Thorned vines curling up out of the floor round the pet, tapering, then fading. */
    private vines(feet: Point, room: number, u: number, p: number) {
        const c = COLOURS.nature;
        const g = this.put(this.scene.add.graphics()).setDepth(5.05).setName('nature:vines');
        const count = 4;
        const stems = Array.from({ length: count }, (_, i) => {
            const across = (i / (count - 1) - 0.5) * room * 1.05;
            return {
                x: feet.x + across,
                y: feet.y + Math.abs(across) * 0.1,
                height: room * (0.85 + Math.random() * 0.4) * Math.sqrt(p),
                lean: -across / (room * 1.05),
                phase: Math.random() * Math.PI * 2,
            };
        });
        const joints = 20;
        this.drive(g, 260, 'Back.Out', (grow) => {
            g.clear();
            for (const stem of stems) {
                const points = Array.from({ length: joints + 1 }, (_, j) => {
                    const t = (j / joints) * grow;
                    const curl = Math.sin(t * 4.5 + stem.phase) * room * 0.1 * t;
                    return { x: stem.x + stem.lean * room * 0.55 * t * t + curl, y: stem.y - stem.height * t };
                });
                for (let j = 0; j < joints; j++) {
                    const a = points[j]!;
                    const b = points[j + 1]!;
                    const taper = 1 - j / joints;
                    g.lineStyle(7 * u * taper + 1.2 * u, c[3], 1);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                    g.lineStyle(2.4 * u * taper + 0.6 * u, c[1], 1);
                    g.lineBetween(a.x, a.y, b.x, b.y);
                    // A thorn every few joints, pointing out and up, alternating sides.
                    if (j % 4 === 2) {
                        const side = (j / 4) % 2 < 1 ? 1 : -1;
                        g.lineStyle(2 * u * taper + 0.5 * u, c[0], 1);
                        g.lineBetween(b.x, b.y, b.x + side * 8 * u * taper, b.y - 5 * u * taper);
                    }
                }
            }
        });
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 480, duration: 340 });
        this.spend(g, 820);
    }

    /**
     * Shadow's finisher: ink spreading over the floor under the pet with a violet rim, shadow claws
     * rising from it to close round the pet and sinking back, two crescents of violet light crossing
     * as they cut through it, wisps of dark smoke, and the darkness falling in on itself, a ring
     * closing on the pet with a last violet spark.
     */
    private rend(at: Point, feet: Point, room: number, u: number, p: number) {
        const c = COLOURS.shadow;
        const grown = Math.sqrt(p);
        const spread = (room * 0.85 * grown) / POOL;
        const pool = this.put(this.scene.add.image(feet.x, feet.y, 'cp-fx-pool'), true).setTint(INK[1]!).setAlpha(0.92).setScale(0.1, 0.1 * FLAT).setDepth(0.6).setName('shadow:pool');
        this.scene.tweens.add({ targets: pool, scaleX: spread, scaleY: spread * FLAT, duration: 200, ease: 'Cubic.Out' });
        this.scene.tweens.add({ targets: pool, alpha: 0, delay: 460, duration: 380 });
        this.spend(pool, 840);
        this.ring(feet, c[2], room * 0.85 * grown, 720, true, 'shadow:pool');
        this.claws(feet, room * grown, u);
        // Dark mist billowing out from the blow.
        this.burst(at, 'cp-fx-wisp', 10 * p, { lifespan: { min: 450, max: 760 }, speed: { min: 60 * u * grown, max: 170 * u * grown }, angle: AROUND, rotate: AROUND, scale: { start: 0.8 * u, end: 1.9 * u }, alpha: { start: 0.85, end: 0 }, tint: [...INK], blendMode: NORMAL }, 760);
        // The rend: two crescents crossing as they cut, violet light round a bright edge.
        const reach = (room * 1.25 * grown) / CRESCENT;
        for (const [turn, lag] of [
            [-0.7, 0],
            [0.7 + Math.PI, 60],
        ] as const) {
            const cut = this.put(this.scene.add.image(at.x, at.y, 'cp-fx-crescent')).setTint(c[1]).setBlendMode(ADD).setRotation(turn).setScale(reach * 0.3, reach).setAlpha(0).setDepth(5.25).setName('shadow:rend');
            this.scene.tweens.add({ targets: cut, alpha: 1, scaleX: reach, delay: lag, duration: 90, ease: 'Quad.Out' });
            this.scene.tweens.add({ targets: cut, alpha: 0, rotation: turn + 0.35, delay: lag + 120, duration: 260, ease: 'Quad.In' });
            this.spend(cut, lag + 380);
        }
        this.burst(feet, 'cp-fx-wisp', 9 * p, { x: { min: -0.45 * room, max: 0.45 * room }, lifespan: { min: 600, max: 900 }, speed: { min: 40 * u, max: 110 * u }, angle: { min: -100, max: -80 }, scale: { start: 0.6 * u, end: 1.4 * u }, alpha: { start: 0.85, end: 0 }, tint: [...INK], blendMode: NORMAL }, 900);
        // The darkness falls in on itself: a ring closing on the pet, and a last spark.
        this.host.later(300, () => {
            const close = this.put(this.scene.add.image(at.x, at.y, 'cp-fx-wave')).setTint(c[2]).setScale((room * 1.1) / WAVE).setAlpha(0.2).setDepth(5.2).setName('shadow:implode');
            this.scene.tweens.add({ targets: close, scale: 0.05, alpha: 1, duration: 200, ease: 'Cubic.In' });
            this.spend(close, 200);
            this.host.later(200, () => this.cross(at, FLASH.shadow, room * 0.8, 260, 'shadow:implode'));
        });
    }

    /** Shadow claws rising from the ink round a pet's feet, curving in over it, and sinking back:
     *  each a dark tapering shape, solid, with a violet rim where the light catches its edge, as tall
     *  as `reach`. */
    private claws(feet: Point, reach: number, u: number) {
        const c = COLOURS.shadow;
        const g = this.put(this.scene.add.graphics()).setDepth(5.08).setName('shadow:tendrils');
        // Round the pet rather than over it, so it is still seen in their grip.
        const arms = [-0.72, -0.46, 0.46, 0.72].map((across) => ({
            x: feet.x + across * reach,
            y: feet.y + Math.abs(across) * reach * 0.1,
            inward: across < 0 ? 1 : -1,
            height: reach * (0.6 + Math.random() * 0.2) * (Math.abs(across) > 0.6 ? 0.8 : 1),
            phase: Math.random() * Math.PI,
        }));
        const joints = 14;
        const draw = (grow: number) => {
            g.clear();
            for (const arm of arms) {
                const spine = Array.from({ length: joints + 1 }, (_, j) => {
                    const t = (j / joints) * grow;
                    // Up from the ink, then hooking in over the pet like a closing hand.
                    const hook = Math.max(0, t - 0.5) * 2;
                    return {
                        x: arm.x + arm.inward * reach * 0.16 * hook * hook + Math.sin(t * 4 + arm.phase) * reach * 0.03,
                        y: arm.y - arm.height * t + reach * 0.05 * hook * hook,
                    };
                });
                const left: Point[] = [];
                const right: Point[] = [];
                spine.forEach((point, j) => {
                    const next = spine[Math.min(joints, j + 1)]!;
                    const prev = spine[Math.max(0, j - 1)]!;
                    const dx = next.x - prev.x;
                    const dy = next.y - prev.y;
                    const len = Math.hypot(dx, dy) || 1;
                    const half = (reach * 0.07 * Math.pow(1 - j / joints, 0.8) + 0.6 * u) * Math.min(1, grow * 2);
                    left.push({ x: point.x - (dy / len) * half, y: point.y + (dx / len) * half });
                    right.push({ x: point.x + (dy / len) * half, y: point.y - (dx / len) * half });
                });
                g.fillStyle(INK[1]!, 0.94);
                g.fillPoints(asVectors([...left, ...[...right].reverse()]), true);
                // The rim, on the side facing the pet.
                g.lineStyle(1.8 * u, c[2], 0.95);
                g.strokePoints(asVectors(arm.inward > 0 ? right : left), false);
            }
        };
        this.drive(g, 220, 'Cubic.Out', draw);
        // They sink back into the ink, then are gone.
        this.host.later(320, () =>
            this.drive(g, 260, 'Quad.In', (s) => {
                if (g.active) draw(1 - s);
            }),
        );
        this.spend(g, 600);
    }

    /** Cosmic's finisher, where the meteor lands: a glowing crater under the pet with a gold rim,
     *  a ring of stardust twinkling round it (its back half under the pet, its front half over),
     *  rock thrown up that falls back, a cloud of violet dust, and a gold shockwave. A blow that was
     *  not shot (`fell` false) has had no meteor yet, so a small one drops onto the pet first, as
     *  lightning's bolt does. */
    private meteor(at: Point, feet: Point, room: number, u: number, p: number, fell: boolean) {
        if (!fell) {
            const sky = { x: at.x - room * 0.8, y: at.y - room * 3.4 };
            const head = this.put(this.scene.add.image(sky.x, sky.y, 'cp-fx-meteor'))
                .setOrigin(METEOR_CORE, 0.5)
                .setScale(1.4 * u)
                .setRotation(Math.atan2(at.y - sky.y, at.x - sky.x))
                .setDepth(5.2)
                .setName('cosmic:meteor');
            const trail = this.put(
                this.scene.add.particles(0, 0, 'cp-fx-streak', { follow: head, frequency: 12, lifespan: { min: 180, max: 320 }, speed: { min: 20 * u, max: 80 * u }, angle: AROUND, rotate: ALONG, scale: { start: 0.5 * u, end: 0.1 * u }, alpha: FADE, tint: [COLOURS.cosmic[1], COLOURS.cosmic[2]], blendMode: NORMAL }),
            )
                .setDepth(5.1)
                .setName('cosmic:meteor');
            this.scene.tweens.add({ targets: head, x: at.x, y: at.y, duration: METEOR_DROP_MS, ease: 'Quad.In' });
            this.spend(head, METEOR_DROP_MS);
            this.scene.time.delayedCall(METEOR_DROP_MS, () => trail.stop());
            this.spend(trail, METEOR_DROP_MS + 340);
            this.host.later(METEOR_DROP_MS, () => this.meteor(at, feet, room, u, p, true));
            return;
        }
        const c = COLOURS.cosmic;
        const grown = Math.sqrt(p);
        const reach = room * 0.62 * grown;
        this.flash(feet, c[0], 2.6 * u * p, 280, 'cosmic:flash');
        const crater = this.put(this.scene.add.image(feet.x, feet.y, 'cp-fx-pool'), true)
            .setTint(0x1e1240)
            .setAlpha(0.85)
            .setScale(0.1, 0.1 * FLAT)
            .setDepth(0.5)
            .setName('cosmic:crater');
        this.scene.tweens.add({ targets: crater, scaleX: reach / POOL, scaleY: (reach * FLAT) / POOL, duration: 160, ease: 'Cubic.Out' });
        this.scene.tweens.add({ targets: crater, alpha: 0, delay: 620, duration: 480 });
        this.spend(crater, 1100);
        const rim = this.put(this.scene.add.image(feet.x, feet.y, 'cp-fx-wave'), true)
            .setTint(c[1])
            .setScale(0.1, 0.1 * FLAT)
            .setDepth(0.6)
            .setName('cosmic:crater');
        this.scene.tweens.add({ targets: rim, scaleX: (reach * 0.9) / WAVE, scaleY: (reach * 0.9 * FLAT) / WAVE, duration: 180, ease: 'Cubic.Out' });
        this.scene.tweens.add({ targets: rim, alpha: 0, delay: 520, duration: 480 });
        this.spend(rim, 1000);
        // The stardust round the crater's rim: the stars behind the pet on the floor's layer, under
        // it, and the ones in front on the air's, over it.
        const count = 14;
        for (let i = 0; i < count; i++) {
            const turn = (i / count) * TAU + (Math.random() - 0.5) * 0.3;
            const r = reach * (0.92 + Math.random() * 0.2);
            const x = feet.x + Math.cos(turn) * r;
            const y = feet.y + Math.sin(turn) * r * FLAT;
            const star = this.put(this.scene.add.image(x, y, 'cp-fx-star'), Math.sin(turn) < 0)
                .setTint(i % 3 === 0 ? c[2] : c[1])
                .setScale(0.1)
                .setDepth(5.2)
                .setName('cosmic:stardust');
            const delay = 60 + Math.random() * 160;
            this.scene.tweens.add({ targets: star, scale: (0.7 + Math.random() * 0.5) * u, delay, duration: 160, ease: 'Back.Out' });
            this.scene.tweens.add({ targets: star, y: y - room * 0.18, alpha: 0, angle: 45, delay: delay + 360, duration: 420, ease: 'Quad.In' });
            this.spend(star, 1000);
        }
        this.burst(feet, 'cp-fx-streak', 18 * p, { x: { min: -0.25 * room, max: 0.25 * room }, lifespan: { min: 460, max: 760 }, speed: { min: 220 * u * grown, max: 480 * u * grown }, angle: { min: -160, max: -20 }, gravityY: 1100 * u, rotate: ALONG, scale: { start: 0.7 * u, end: 0.2 * u }, alpha: { start: 1, end: 0.3 }, tint: [c[1], 0xffb347, c[2]], blendMode: NORMAL }, 760);
        this.host.later(90, () =>
            this.burst(feet, 'cp-fx-wisp', 8 * p, { x: { min: -0.4 * room, max: 0.4 * room }, lifespan: { min: 700, max: 1000 }, speed: { min: 20 * u, max: 60 * u }, angle: { min: -120, max: -60 }, scale: { start: 0.6 * u, end: 1.7 * u }, alpha: { start: 0.5, end: 0 }, tint: [c[3], 0x34206e, 0x6a4fc0], blendMode: NORMAL }, 1000),
        );
        this.ring(feet, c[1], room * 1.5 * grown, 640, true, 'cosmic:shockwave');
    }

    /** Small arcs of lightning playing over a struck pet, drawn again thrice, then gone. */
    private crackle(at: Point, size: number, u: number) {
        const c = COLOURS.electric;
        const g = this.put(this.scene.add.graphics()).setDepth(5.1).setName('electric:arcs');
        const room = this.room(size);
        const draw = () => {
            g.clear();
            for (let arc = 0; arc < 4; arc++) {
                const start = Math.random() * Math.PI * 2;
                const r = room * (0.42 + Math.random() * 0.2);
                const points = Array.from({ length: 6 }, (_, j) => {
                    const angle = start + j * 0.17;
                    const out = r * (0.85 + Math.random() * 0.3);
                    return { x: at.x + Math.cos(angle) * out, y: at.y + Math.sin(angle) * out };
                });
                g.lineStyle(5 * u, c[3], 0.4);
                polyline(g, points);
                g.lineStyle(1.8 * u, c[0], 1);
                polyline(g, points);
            }
        };
        draw();
        this.host.later(60, draw);
        this.host.later(120, draw);
        this.host.later(180, draw);
        this.spend(g, 250);
    }
}
