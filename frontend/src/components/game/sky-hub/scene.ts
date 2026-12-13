// The life over the Sky Islands painting (docs/plan-sky-islands.md, Scene architecture), drawn by
// Phaser on a transparent canvas between the painting and the page's buttons, signs and pets: steam
// rising where every painted waterfall lands, a glow breathing round the Pulse crystal that flares
// on each drand round, and motes of light drifting up by day and stars twinkling at night. It also
// sets the scene's drift, a slow breath and a lean toward the pointer, which the page applies to
// the painting, this canvas and its HTML together (`onDrift`). Only ever imported dynamically
// (useSkyHub), so Phaser stays out of the home page's first download.
import Phaser from 'phaser';

import { DRIFT_ROOM, type Fit, type Layout } from '@components/shore/layout';

/** Whether the scene is over the night painting. */
export type HubArt = { night: boolean };

/** How the scene is laid out: the layout, where its painting sits on the scene, and the scene's
 *  size, in CSS pixels. The canvas is the scene with `DRIFT_ROOM` more on every side. */
export type HubView = { layout: Layout; fit: Fit; width: number; height: number };

export interface SkyHub {
    place(view: HubView): void;
    /** The Pulse beats: its glow flares and sparks fly. */
    beat(): void;
    /** Where the pointer is across the scene, -1 to 1 each way, or null once it has gone. */
    lean(x: number | null, y: number | null): void;
    /** Called on every frame with the scene's drift in CSS pixels, for the page to move by. */
    onDrift(follow: (x: number, y: number) => void): void;
    destroy(): void;
}

/** The drift: a slow breath and a lean toward the pointer, in CSS pixels, together never more
 *  than `DRIFT_ROOM`. */
const BREATH = { x: 5, y: 4 };
const LEAN = { x: 9, y: 7 };

/** How long a stage may take to start before the page gives up on it and keeps its still painting. */
const START_TIMEOUT_MS = 8000;

const canvasOf = (width: number, height = width) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

/** A soft round glow, white at its heart, for tinting. */
const drawGlow = (size: number) => {
    const canvas = canvasOf(size);
    const g = canvas.getContext('2d');
    if (!g) return canvas;
    const c = size / 2;
    const fill = g.createRadialGradient(c, c, 0, c, c, c);
    fill.addColorStop(0, 'rgba(255,255,255,1)');
    fill.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    fill.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fill;
    g.fillRect(0, 0, size, size);
    return canvas;
};

class HubScene extends Phaser.Scene {
    onReady: () => void = () => {};
    follow: ((x: number, y: number) => void) | null = null;
    private readonly art: HubArt;
    private readonly k: number;
    private view: HubView | null = null;
    /** The painting's frame, placed and scaled over the painting. */
    private world!: Phaser.GameObjects.Container;
    private life: Phaser.GameObjects.GameObject[] = [];
    private halo: Phaser.GameObjects.Image | null = null;
    private sparks: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
    private leanTo = { x: 0, y: 0 };
    private leaning = { x: 0, y: 0 };
    private time0 = 0;

    constructor(art: HubArt, k: number) {
        super({ key: 'sky-hub' });
        this.art = art;
        this.k = k;
    }

    create() {
        this.textures.addCanvas('hub-glow', drawGlow(128));
        this.world = this.add.container(0, 0);
        this.time0 = this.time.now;
        this.onReady();
    }

    place(view: HubView) {
        const { k } = this;
        this.view = view;
        const { layout, fit } = view;
        this.world.setPosition((fit.left + DRIFT_ROOM) * k, (fit.top + DRIFT_ROOM) * k).setScale((fit.width / layout.frame.width) * k);
        this.buildLife(layout);
    }

    /** The life on the painting, in its frame: built afresh whenever the layout is placed. */
    private buildLife(layout: Layout) {
        for (const thing of this.life) thing.destroy();
        this.life = [];
        const night = this.art.night;
        // Steam rising where each painted waterfall lands in the clouds.
        for (const fall of layout.falls) {
            const steam = this.add.particles(fall.x, fall.y + fall.h * 0.95, 'hub-glow', {
                x: { min: -fall.w * 0.5, max: fall.w * 0.5 },
                speedX: { min: -fall.w * 0.35, max: fall.w * 0.35 },
                speedY: { min: -fall.w * 0.6, max: -fall.w * 0.15 },
                scale: { start: (fall.w * 1) / 128, end: (fall.w * 2.4) / 128 },
                alpha: { start: night ? 0.2 : 0.32, end: 0 },
                tint: night ? 0xb8ccff : 0xffffff,
                lifespan: 1800,
                frequency: 150,
            });
            this.world.add(steam);
            this.life.push(steam);
        }
        // The Pulse: a glow breathing round the painted crystal, and sparks on the beat.
        const { pulse } = layout;
        const r = pulse.h / 2;
        this.halo = this.add
            .image(pulse.x, pulse.y, 'hub-glow')
            .setBlendMode(Phaser.BlendModes.ADD)
            .setTint(0x8fd4ff)
            .setDisplaySize(r * 2.6, r * 2.6)
            .setAlpha(0.35);
        this.sparks = this.add.particles(pulse.x, pulse.y, 'hub-glow', {
            speed: { min: r * 0.5, max: r * 1.6 },
            scale: { start: (r * 0.22) / 128, end: 0 },
            alpha: { start: 0.9, end: 0 },
            tint: [0xbfe8ff, 0x8fd4ff, 0xffffff],
            lifespan: 900,
            blendMode: Phaser.BlendModes.ADD,
            emitting: false,
        });
        // Motes of light floating up over the islands by day, or stars twinkling in the sky at night.
        const { width, height } = layout.frame;
        const fade = { start: 0, end: 1, ease: (t: number) => Math.sin(t * Math.PI) };
        const motes = this.add.particles(
            0,
            0,
            'hub-glow',
            night
                ? {
                      x: { min: 0, max: width },
                      y: { min: 0, max: height * 0.4 },
                      scale: { min: 0.03, max: 0.07 },
                      alpha: { ...fade, end: 0.95 },
                      tint: [0xffffff, 0xdfe8ff, 0xfff2c8],
                      lifespan: { min: 2000, max: 4000 },
                      frequency: 90,
                      blendMode: Phaser.BlendModes.ADD,
                  }
                : {
                      x: { min: 0, max: width },
                      y: { min: height * 0.25, max: height },
                      speedY: { min: -26, max: -8 },
                      speedX: { min: -8, max: 8 },
                      scale: { start: 0.08, end: 0.03 },
                      alpha: { ...fade, end: 0.7 },
                      tint: [0xfff6d8, 0xffffff],
                      lifespan: 5000,
                      frequency: 180,
                      blendMode: Phaser.BlendModes.ADD,
                  },
        );
        this.world.add([this.halo, this.sparks, motes]);
        this.life.push(this.halo, this.sparks, motes);
        this.tweens.add({ targets: this.halo, alpha: 0.65, duration: 1700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    }

    beat() {
        if (!this.view || !this.halo || !this.sparks) return;
        const r = this.view.layout.pulse.h / 2;
        this.tweens.killTweensOf(this.halo);
        this.halo.setAlpha(1).setDisplaySize(r * 3.4, r * 3.4);
        this.tweens.add({
            targets: this.halo,
            alpha: 0.35,
            displayWidth: r * 2.6,
            displayHeight: r * 2.6,
            duration: 1400,
            ease: 'Quad.Out',
            onComplete: () => {
                if (this.halo) this.tweens.add({ targets: this.halo, alpha: 0.65, duration: 1700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
            },
        });
        this.sparks.explode(10);
    }

    lean(x: number | null, y: number | null) {
        this.leanTo = { x: x ?? 0, y: y ?? 0 };
    }

    update(time: number, delta: number) {
        if (!this.view) return;
        const t = (time - this.time0) / 1000;
        const dt = Math.min(delta, 50) / 1000;
        this.leaning.x += (this.leanTo.x - this.leaning.x) * Math.min(1, dt * 2.5);
        this.leaning.y += (this.leanTo.y - this.leaning.y) * Math.min(1, dt * 2.5);
        const drift = {
            x: Math.sin(t * 0.21) * BREATH.x + this.leaning.x * LEAN.x,
            y: Math.cos(t * 0.17) * BREATH.y + this.leaning.y * LEAN.y,
        };
        this.follow?.(drift.x, drift.y);
    }
}

/**
 * Starts the hub in `host`, sized to it. Resolves to null where it cannot start, and the page
 * keeps its still painting. `onLost` is called if the browser later takes the WebGL context away.
 */
export async function createSkyHub(host: HTMLElement, art: HubArt, onLost?: () => void): Promise<SkyHub | null> {
    const k = Math.min(globalThis.devicePixelRatio || 1, 2);
    const scene = new HubScene(art, k);
    const canvas = document.createElement('canvas');
    let ended = false;
    const lost = () => {
        if (!ended) onLost?.();
    };
    canvas.addEventListener('webglcontextlost', lost);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = new Promise<boolean>((resolve) => {
        scene.onReady = () => resolve(true);
        timer = setTimeout(() => resolve(false), START_TIMEOUT_MS);
    });
    const size = () => ({ width: Math.max(1, Math.round(host.clientWidth * k)), height: Math.max(1, Math.round(host.clientHeight * k)) });

    let game: Phaser.Game;
    try {
        game = new Phaser.Game({
            type: Phaser.WEBGL,
            canvas,
            parent: host,
            transparent: true,
            banner: false,
            autoFocus: false,
            // Every device switched off by name, as the battle stage does: the page's HTML takes
            // the pointer and the keyboard.
            input: { keyboard: false, mouse: false, touch: false, gamepad: false, windowEvents: false },
            audio: { noAudio: true },
            scale: { mode: Phaser.Scale.NONE, ...size(), zoom: 1 / k },
            scene,
        });
    } catch {
        clearTimeout(timer);
        canvas.remove();
        return null;
    }
    const shutDown = () => {
        if (ended) return;
        ended = true;
        canvas.removeEventListener('webglcontextlost', lost);
        const { renderer } = game;
        const gl = renderer && 'gl' in renderer ? renderer.gl : null;
        if (game.isRunning && gl) game.events.once(Phaser.Core.Events.DESTROY, () => gl.getExtension('WEBGL_lose_context')?.loseContext());
        game.destroy(true);
        if (!game.isRunning) {
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            canvas.remove();
        }
    };

    const ok = await started;
    clearTimeout(timer);
    if (!ok) {
        shutDown();
        return null;
    }

    return {
        place(view) {
            const { width, height } = size();
            if (game.scale.width !== width || game.scale.height !== height) {
                game.scale.resize(width, height);
                scene.cameras.main.setSize(width, height);
            }
            scene.place(view);
        },
        beat() {
            scene.beat();
        },
        lean(x, y) {
            scene.lean(x, y);
        },
        onDrift(follow) {
            scene.follow = follow;
        },
        destroy() {
            shutDown();
        },
    };
}
