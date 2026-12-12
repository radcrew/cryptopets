// The Sky Islands drawn by Phaser (docs/plan-sky-islands.md, Scene architecture): the sky, clouds
// at three depths, the islands with their shadows on the cloud sea, the rope bridges between them
// and the Pulse crystal over the Arena. The world drifts gently and leans toward the pointer, and
// each layer moves at its own speed, which is what gives the scene its depth. The page keeps the
// HTML over it: the islands' buttons and signs, the Pulse's round and the pets, which follow the
// world's drift (`onDrift`). Only ever imported dynamically (useSkyHub), so Phaser stays out of the
// home page's first download.
import Phaser from 'phaser';

import type { PlaceId } from '@constants/places';
import type { Fit, Layout } from '@components/shore/layout';

/** The pictures the scene draws, by URL. */
export type HubArt = {
    sky: string;
    pulse: string;
    clouds: readonly string[];
    islands: Readonly<Record<PlaceId, string>>;
    night: boolean;
};

/** How the scene is laid out: the layout and where its frame sits in the canvas, in CSS pixels. */
export type HubView = { layout: Layout; fit: Fit; width: number; height: number };

export interface SkyHub {
    place(view: HubView): void;
    /** Lights an island up, or none. */
    highlight(id: PlaceId | null): void;
    /** The Pulse beats: its glow flares and sparks fly. */
    beat(): void;
    /** Where the pointer is across the scene, -1 to 1 each way, or null once it has gone. */
    lean(x: number | null, y: number | null): void;
    /** Called on every frame with the world's drift in CSS pixels, for the HTML to follow. */
    onDrift(follow: (x: number, y: number) => void): void;
    destroy(): void;
}

const PLACES: readonly PlaceId[] = ['tower', 'hall', 'training', 'stones', 'bag', 'nest', 'arena'];

/** How far each layer moves for a pixel of the world's drift: the sky far off, the clouds between,
 *  the low clouds in front. */
const DEPTH = { sky: 0.2, backClouds: 0.5, shadows: 0.85, frontClouds: 1.5 };

/** The world's drift: a slow breath, and a lean toward the pointer, in CSS pixels. */
const BREATH = { x: 9, y: 6 };
const LEAN = { x: 16, y: 10 };

/** Planks and ropes of a bridge, in the layout's frame (as the HTML bridges draw them). */
const PLANK_GAP = 15;
const PLANK = { along: 10, across: 34 };
const ROPE_OFFSET = 19;

/** How long a stage may take to start before the page gives up on it and keeps its own islands. */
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

/** An island's shadow on the cloud sea: a soft dark oval. */
const drawShadow = () => {
    const canvas = canvasOf(256, 96);
    const g = canvas.getContext('2d');
    if (!g) return canvas;
    const fill = g.createRadialGradient(128, 48, 0, 128, 48, 128);
    fill.addColorStop(0, 'rgba(20,40,80,0.5)');
    fill.addColorStop(1, 'rgba(20,40,80,0)');
    g.setTransform(1, 0, 0, 96 / 256, 0, 0);
    g.fillStyle = fill;
    g.fillRect(0, 0, 256, 256);
    return canvas;
};

type Point = { x: number; y: number };

/** A cloud crossing the sky: its picture, its speed in CSS pixels a second, and its height as a
 *  fraction of the scene. */
type Drifter = { image: Phaser.GameObjects.Image; speed: number; y: number };

/** A bridge's curve: a quadratic from `from` to `to`, sagging at its middle. */
const curve = (from: readonly [number, number], to: readonly [number, number], sag: number) => {
    const a = { x: from[0], y: from[1] };
    const b = { x: to[0], y: to[1] };
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag * 2 };
    const at = (t: number): Point => ({
        x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x,
        y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y,
    });
    const normal = (t: number): Point => {
        const tx = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
        const ty = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
        const len = Math.hypot(tx, ty) || 1;
        return { x: -ty / len, y: tx / len };
    };
    return { at, normal, length: Math.hypot(b.x - a.x, b.y - a.y) };
};

class HubScene extends Phaser.Scene {
    onReady: () => void = () => {};
    private view: HubView | null = null;
    private sky!: Phaser.GameObjects.Image;
    private world!: Phaser.GameObjects.Container;
    private shadows!: Phaser.GameObjects.Container;
    private bridges!: Phaser.GameObjects.Graphics;
    private islands = new Map<PlaceId, { image: Phaser.GameObjects.Image; light: Phaser.GameObjects.Image; phase: number; lift: number }>();
    private pulse!: { crystal: Phaser.GameObjects.Image; halo: Phaser.GameObjects.Image; sparks: Phaser.GameObjects.Particles.ParticleEmitter };
    private backClouds: Drifter[] = [];
    private frontClouds: Drifter[] = [];
    private base = { x: 0, y: 0, scale: 1 };
    private drift = { x: 0, y: 0 };
    private leanTo = { x: 0, y: 0 };
    private leaning = { x: 0, y: 0 };
    private lit: PlaceId | null = null;
    private time0 = 0;
    follow: ((x: number, y: number) => void) | null = null;
    private readonly art: HubArt;
    private readonly k: number;

    constructor(art: HubArt, k: number) {
        super({ key: 'sky-hub' });
        this.art = art;
        this.k = k;
    }

    preload() {
        this.load.image('hub-sky', this.art.sky);
        this.load.image('hub-pulse', this.art.pulse);
        this.art.clouds.forEach((src, i) => this.load.image(`hub-cloud-${i}`, src));
        for (const id of PLACES) this.load.image(`hub-island-${id}`, this.art.islands[id]);
    }

    create() {
        this.textures.addCanvas('hub-glow', drawGlow(128));
        this.textures.addCanvas('hub-shadow', drawShadow());
        this.sky = this.add.image(0, 0, 'hub-sky').setDepth(0);

        // Clouds far behind the islands, drifting across at their own pace.
        const cloudKeys = this.art.clouds.map((_, i) => `hub-cloud-${i}`);
        const tint = this.art.night ? 0x7f90c4 : 0xffffff;
        const back = [
            { y: 0.1, w: 0.2, speed: 7, a: 0.9 },
            { y: 0.24, w: 0.13, speed: 10, a: 0.85 },
            { y: 0.05, w: 0.14, speed: 5, a: 0.7 },
            { y: 0.36, w: 0.1, speed: 12, a: 0.6 },
        ];
        this.backClouds = back.map((c, i) => ({
            image: this.add
                .image(0, 0, cloudKeys[i % cloudKeys.length]!)
                .setDepth(1)
                .setAlpha(c.a * (this.art.night ? 0.75 : 1))
                .setTint(tint)
                .setData('shape', c),
            speed: c.speed,
            y: c.y,
        }));

        this.world = this.add.container(0, 0).setDepth(3);
        this.shadows = this.add.container(0, 0).setDepth(2);
        this.bridges = this.add.graphics();
        this.world.add(this.bridges);
        for (const [i, id] of PLACES.entries()) {
            const shadow = this.add.image(0, 0, 'hub-shadow').setData('id', id).setAlpha(0.45);
            this.shadows.add(shadow);
            const image = this.add.image(0, 0, `hub-island-${id}`);
            const light = this.add.image(0, 0, `hub-island-${id}`).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
            this.world.add([image, light]);
            this.islands.set(id, { image, light, phase: i * 1.7, lift: 0 });
        }

        // The Pulse: a glow that breathes behind the crystal, and sparks on the beat.
        const halo = this.add
            .image(0, 0, 'hub-glow')
            .setBlendMode(Phaser.BlendModes.ADD)
            .setTint(0x8fd4ff)
            .setAlpha(0.5);
        const crystal = this.add.image(0, 0, 'hub-pulse');
        const sparks = this.add.particles(0, 0, 'hub-glow', {
            speed: { min: 20, max: 70 },
            scale: { start: 0.12, end: 0 },
            alpha: { start: 0.9, end: 0 },
            tint: [0xbfe8ff, 0x8fd4ff, 0xffffff],
            lifespan: 900,
            blendMode: Phaser.BlendModes.ADD,
            emitting: false,
        });
        this.world.add([halo, crystal, sparks]);
        this.pulse = { crystal, halo, sparks };

        // Low clouds passing in front, faint, and at night a scatter of twinkling stars.
        const front = [
            { y: 0.86, w: 0.26, speed: 16, a: 0.38 },
            { y: 0.93, w: 0.18, speed: 22, a: 0.32 },
        ];
        this.frontClouds = front.map((c, i) => ({
            image: this.add
                .image(0, 0, cloudKeys[(i + 1) % cloudKeys.length]!)
                .setDepth(5)
                .setAlpha(c.a)
                .setTint(tint)
                .setData('shape', c),
            speed: c.speed,
            y: c.y,
        }));
        if (this.art.night) {
            this.add
                .particles(0, 0, 'hub-glow', {
                    x: { min: 0, max: 4000 },
                    y: { min: 0, max: 900 },
                    scale: { start: 0.05, end: 0.02 },
                    alpha: { start: 0, end: 0.9, ease: (t: number) => Math.sin(t * Math.PI) },
                    lifespan: 3200,
                    frequency: 90,
                    blendMode: Phaser.BlendModes.ADD,
                })
                .setDepth(0.5);
        }
        this.time0 = this.time.now;
        this.onReady();
    }

    place(view: HubView) {
        const { k } = this;
        this.view = view;
        const { layout, fit } = view;
        const width = view.width * k;
        const height = view.height * k;
        // The sky covers the canvas with room to drift.
        const sky = this.textures.get('hub-sky').getSourceImage() as HTMLImageElement;
        const cover = Math.max(width / sky.width, height / sky.height) * 1.08;
        this.sky.setDisplaySize(sky.width * cover, sky.height * cover).setPosition(width / 2, height / 2);

        this.base = { x: fit.left * k, y: fit.top * k, scale: (fit.width / layout.frame.width) * k };
        this.world.setScale(this.base.scale);
        this.shadows.setScale(this.base.scale);

        for (const [id, island] of this.islands) {
            const slot = layout.islands[id];
            const source = this.textures.get(`hub-island-${id}`).getSourceImage() as HTMLImageElement;
            const h = (slot.w * source.height) / source.width;
            island.image.setDisplaySize(slot.w, h).setPosition(slot.x, slot.y);
            island.light.setDisplaySize(slot.w, h).setPosition(slot.x, slot.y);
            const shadow = this.shadows.list.find((s) => s.getData('id') === id) as Phaser.GameObjects.Image;
            // Far below on the cloud sea, a little under the island's tip.
            shadow.setDisplaySize(slot.w * 1.1, slot.w * 0.2).setPosition(slot.x, slot.y + h * 0.5 + slot.w * 0.1);
        }
        // Nearer islands (lower in the frame) over the ones behind them.
        const order = [...this.islands.entries()].sort((a, b) => layout.islands[a[0]].y - layout.islands[b[0]].y);
        for (const [, island] of order) {
            this.world.bringToTop(island.image);
            this.world.bringToTop(island.light);
        }

        const crystal = this.textures.get('hub-pulse').getSourceImage() as HTMLImageElement;
        const pw = layout.pulse.w;
        this.pulse.crystal.setDisplaySize(pw, (pw * crystal.height) / crystal.width).setPosition(layout.pulse.x, layout.pulse.y);
        this.pulse.halo.setDisplaySize(pw * 3.2, pw * 3.2).setPosition(layout.pulse.x, layout.pulse.y);
        this.pulse.sparks.setPosition(layout.pulse.x, layout.pulse.y);
        this.world.bringToTop(this.pulse.halo);
        this.world.bringToTop(this.pulse.crystal);
        this.world.bringToTop(this.pulse.sparks);

        this.drawBridges(layout);
        for (const c of [...this.backClouds, ...this.frontClouds]) {
            const shape = c.image.getData('shape') as { w: number };
            const w = shape.w * width;
            c.image.setDisplaySize(w, (w * c.image.height) / c.image.width).setY(c.y * height);
            if (c.image.x === 0) c.image.setX(Math.random() * width);
        }
    }

    private drawBridges(layout: Layout) {
        const g = this.bridges.clear();
        const night = this.art.night;
        for (const bridge of layout.bridges) {
            const { at, normal, length } = curve(bridge.from, bridge.to, bridge.sag);
            const count = Math.max(2, Math.floor(length / PLANK_GAP));
            g.fillStyle(night ? 0x5d4a52 : 0xb5793f, 1);
            g.lineStyle(2.5, night ? 0x2e2530 : 0x6e4320, 1);
            for (let i = 0; i <= count; i++) {
                const t = i / count;
                const p = at(t);
                const n = normal(t);
                const along = { x: n.y, y: -n.x };
                const corner = (s: number, u: number) =>
                    new Phaser.Math.Vector2(
                        p.x + (along.x * s * PLANK.along) / 2 + (n.x * u * PLANK.across) / 2,
                        p.y + (along.y * s * PLANK.along) / 2 + (n.y * u * PLANK.across) / 2,
                    );
                const plank = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
                g.fillPoints(plank, true);
                g.strokePoints(plank, true);
            }
            g.lineStyle(4, night ? 0x2c2230 : 0x5a3a1c, 1);
            for (const side of [-1, 1]) {
                const rope = Array.from({ length: 25 }, (_, i) => {
                    const t = i / 24;
                    const p = at(t);
                    const n = normal(t);
                    return new Phaser.Math.Vector2(p.x + n.x * side * ROPE_OFFSET, p.y + n.y * side * ROPE_OFFSET);
                });
                g.strokePoints(rope, false);
            }
        }
    }

    highlight(id: PlaceId | null) {
        if (this.lit === id) return;
        for (const [key, island] of this.islands) {
            const on = key === id;
            this.tweens.killTweensOf([island.light, island]);
            this.tweens.add({ targets: island.light, alpha: on ? 0.18 : 0, duration: 260, ease: 'Sine.Out' });
            this.tweens.add({ targets: island, lift: on ? 1 : 0, duration: 300, ease: 'Back.Out' });
        }
        this.lit = id;
    }

    beat() {
        if (!this.view) return;
        this.tweens.killTweensOf(this.pulse.halo);
        const size = this.view.layout.pulse.w * 3.2;
        this.pulse.halo.setAlpha(0.95).setDisplaySize(size * 1.3, size * 1.3);
        this.tweens.add({ targets: this.pulse.halo, alpha: 0.5, displayWidth: size, displayHeight: size, duration: 1400, ease: 'Quad.Out' });
        this.pulse.sparks.explode(10);
    }

    lean(x: number | null, y: number | null) {
        this.leanTo = { x: x ?? 0, y: y ?? 0 };
    }

    update(time: number, delta: number) {
        if (!this.view) return;
        const { k } = this;
        const t = (time - this.time0) / 1000;
        const dt = Math.min(delta, 50) / 1000;
        this.leaning.x += (this.leanTo.x - this.leaning.x) * Math.min(1, dt * 2.5);
        this.leaning.y += (this.leanTo.y - this.leaning.y) * Math.min(1, dt * 2.5);
        this.drift = {
            x: Math.sin(t * 0.21) * BREATH.x + this.leaning.x * LEAN.x,
            y: Math.cos(t * 0.17) * BREATH.y + this.leaning.y * LEAN.y,
        };
        const dx = this.drift.x * k;
        const dy = this.drift.y * k;
        this.world.setPosition(this.base.x + dx, this.base.y + dy);
        this.shadows.setPosition(this.base.x + dx * DEPTH.shadows, this.base.y + dy * DEPTH.shadows);
        const width = this.view.width * k;
        const height = this.view.height * k;
        this.sky.setPosition(width / 2 + dx * DEPTH.sky, height / 2 + dy * DEPTH.sky);

        // Each island floats gently, out of step with the others, and rises when lit.
        const layout = this.view.layout;
        for (const [id, island] of this.islands) {
            const slot = layout.islands[id];
            const y = slot.y + Math.sin(t * 0.9 + island.phase) * slot.w * 0.008 - island.lift * slot.w * 0.025;
            island.image.setY(y);
            island.light.setY(y);
        }
        this.pulse.crystal.setY(layout.pulse.y + Math.sin(t * 1.5) * layout.pulse.w * 0.08);
        this.pulse.halo.setY(this.pulse.crystal.y);

        const cross = (clouds: Drifter[], depth: number) => {
            for (const c of clouds) {
                const w = c.image.displayWidth;
                c.image.x += c.speed * k * dt;
                if (c.image.x - w / 2 > width + 40 * k) c.image.x = -w / 2;
                c.image.y = c.y * height + dy * depth;
            }
        };
        cross(this.backClouds, DEPTH.backClouds);
        cross(this.frontClouds, DEPTH.frontClouds);

        this.follow?.(this.drift.x, this.drift.y);
    }
}

/**
 * Starts the hub in `host`, sized to it. Resolves to null where it cannot start, and the page
 * keeps its HTML islands. `onLost` is called if the browser later takes the WebGL context away.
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
            backgroundColor: art.night ? '#0d1838' : '#8cc8ef',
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
        highlight(id) {
            scene.highlight(id);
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
