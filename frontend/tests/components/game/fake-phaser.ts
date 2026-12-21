// A stand-in for the parts of Phaser the battle stage and its rigs use, for tests: jsdom has no
// WebGL, and Phaser cannot start without it. Game objects keep whatever the stage sets on them, so
// a test can read where a pet stands; tweens and timers are recorded and run by hand; and a game
// starts its scene the way Phaser does, a moment after it is made.
import { vi } from 'vitest';

type Listener = (...args: unknown[]) => void;

export class Emitter {
    private listeners = new Map<string, { fn: Listener; once: boolean }[]>();

    on(event: string, fn: Listener) {
        this.listeners.set(event, [...(this.listeners.get(event) ?? []), { fn, once: false }]);
        return this;
    }

    once(event: string, fn: Listener) {
        this.listeners.set(event, [...(this.listeners.get(event) ?? []), { fn, once: true }]);
        return this;
    }

    off(event: string, fn: Listener) {
        this.listeners.set(
            event,
            (this.listeners.get(event) ?? []).filter((l) => l.fn !== fn),
        );
        return this;
    }

    emit(event: string, ...args: unknown[]) {
        const all = this.listeners.get(event) ?? [];
        this.listeners.set(
            event,
            all.filter((l) => !l.once),
        );
        for (const l of all) l.fn(...args);
        return all.length > 0;
    }

    listenerCount(event: string) {
        return (this.listeners.get(event) ?? []).length;
    }

    removeAllListeners() {
        this.listeners.clear();
        return this;
    }
}

/** A game object: an image, a container, an emitter, a rope or a graphics, keeping the state set
 *  on it. */
export class FakeObject extends Emitter {
    x = 0;
    y = 0;
    scaleX = 1;
    scaleY = 1;
    angle = 0;
    rotation = 0;
    alpha = 1;
    visible = true;
    tint: number | null = null;
    tintMode = 0;
    emitting = true;
    destroyed = false;
    name = '';
    children: FakeObject[] = [];
    /** An emitter's config, as the stage made it. */
    config: Record<string, unknown> = {};
    /** How many times a graphics was cleared, and how many lines it has stroked. */
    clears = 0;
    strokes = 0;

    constructor(
        readonly kind: string,
        public texture?: string,
    ) {
        super();
    }

    setName(name: string) {
        this.name = name;
        return this;
    }
    setRotation(rotation: number) {
        this.rotation = rotation;
        return this;
    }
    setFlipY() {
        return this;
    }
    clear() {
        this.clears += 1;
        return this;
    }
    lineStyle() {
        return this;
    }
    beginPath() {
        return this;
    }
    moveTo() {
        return this;
    }
    lineTo() {
        return this;
    }
    arc() {
        return this;
    }
    strokePath() {
        this.strokes += 1;
        return this;
    }
    lineBetween() {
        this.strokes += 1;
        return this;
    }
    strokePoints() {
        this.strokes += 1;
        return this;
    }
    fillStyle() {
        return this;
    }
    fillPoints() {
        return this;
    }

    setOrigin() {
        return this;
    }
    setVisible(visible: boolean) {
        this.visible = visible;
        return this;
    }
    setPosition(x: number, y = x) {
        this.x = x;
        this.y = y;
        return this;
    }
    setY(y: number) {
        this.y = y;
        return this;
    }
    setScale(x: number, y = x) {
        this.scaleX = x;
        this.scaleY = y;
        return this;
    }
    setAngle(angle: number) {
        this.angle = angle;
        return this;
    }
    setAlpha(alpha: number) {
        this.alpha = alpha;
        return this;
    }
    setTint(tint: number) {
        this.tint = tint;
        return this;
    }
    setTintMode(mode: number) {
        this.tintMode = mode;
        return this;
    }
    clearTint() {
        this.tint = null;
        return this;
    }
    /** The only object sized this way is the shadow, whose texture is 128 by 32. */
    setDisplaySize(width: number, height: number) {
        this.scaleX = width / 128;
        this.scaleY = height / 32;
        return this;
    }
    setTexture(texture: string) {
        this.texture = texture;
        return this;
    }
    setColors(tint: number) {
        this.tint = tint;
        return this;
    }
    setBlendMode() {
        return this;
    }
    setX(x: number) {
        this.x = x;
        return this;
    }
    setFontSize() {
        return this;
    }
    setShadow() {
        return this;
    }
    setDepth() {
        return this;
    }
    setDirty() {
        return this;
    }
    setFrequency() {
        return this;
    }
    explode() {
        return this;
    }
    stop() {
        this.emitting = false;
        return this;
    }
    start() {
        this.emitting = true;
        return this;
    }
    add(child: FakeObject | FakeObject[]) {
        this.children.push(...[child].flat());
        return this;
    }
    /** A container draws its last child on top. */
    bringToTop(child: FakeObject) {
        const at = this.children.indexOf(child);
        if (at >= 0) this.children.push(...this.children.splice(at, 1));
        return this;
    }
    destroy() {
        this.destroyed = true;
        this.emit('destroy');
    }
}

export type FakeTween = {
    targets: unknown[];
    /** What it tweens to, by property, as the stage wrote it. */
    props: Record<string, unknown>;
    delay: number;
    duration: number;
    ease?: string;
    onUpdate?: () => void;
    onComplete?: () => void;
    paused: boolean;
    pause(): void;
    resume(): void;
    isPaused(): boolean;
};

const SETTINGS = new Set(['targets', 'delay', 'duration', 'ease', 'easeParams', 'yoyo', 'repeat', 'repeatDelay', 'onUpdate', 'onComplete']);

export class FakeTweens {
    /** The tweens still running. */
    running: FakeTween[] = [];

    add(config: Record<string, unknown>) {
        const props: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(config)) if (!SETTINGS.has(key)) props[key] = value;
        const tween: FakeTween = {
            targets: [config.targets].flat(),
            props,
            delay: Number(config.delay ?? 0),
            duration: Number(config.duration ?? 0),
            ease: config.ease as string | undefined,
            onUpdate: config.onUpdate as (() => void) | undefined,
            onComplete: config.onComplete as (() => void) | undefined,
            paused: false,
            pause() {
                tween.paused = true;
            },
            resume() {
                tween.paused = false;
            },
            isPaused() {
                return tween.paused;
            },
        };
        this.running.push(tween);
        return tween;
    }

    killTweensOf(targets: unknown) {
        const killed = [targets].flat();
        this.running = this.running.filter((t) => !t.targets.some((target) => killed.includes(target)));
    }

    /** The tweens still running on `target`. */
    of(target: unknown) {
        return this.running.filter((t) => t.targets.includes(target));
    }

    /** Plays a tween to its end: its targets take its final values, then its `onUpdate` and its
     *  `onComplete` run. */
    finish(tween: FakeTween) {
        this.running = this.running.filter((t) => t !== tween);
        for (const target of tween.targets) {
            for (const [key, value] of Object.entries(tween.props)) {
                const end = typeof value === 'object' && value !== null && 'to' in value ? (value as { to: unknown }).to : value;
                if (typeof end === 'number') (target as Record<string, number>)[key] = end;
            }
        }
        tween.onUpdate?.();
        tween.onComplete?.();
    }
}

export type FakeTimer = { at: number; fired: boolean; removed: boolean; run: () => void; remove(): void };

/** The scene's clock: it moves only when a test advances it, as Phaser's stands still in a hidden tab. */
export class FakeClock {
    now = 0;
    /** Every timer ever set, fired or not. */
    all: FakeTimer[] = [];

    delayedCall(ms: number, run: () => void) {
        const timer: FakeTimer = {
            at: this.now + ms,
            fired: false,
            removed: false,
            run,
            remove() {
                timer.removed = true;
            },
        };
        this.all.push(timer);
        return timer;
    }

    pending() {
        return this.all.filter((t) => !t.fired && !t.removed);
    }

    advance(ms: number) {
        const end = this.now + ms;
        for (;;) {
            const due = this.pending()
                .filter((t) => t.at <= end)
                .sort((a, b) => a.at - b.at)[0];
            if (!due) break;
            this.now = due.at;
            due.fired = true;
            due.run();
        }
        this.now = end;
    }
}

export class FakeCamera {
    width = 800;
    height = 600;
    zoom = 1;
    shake = vi.fn();
    zoomTo = vi.fn();
    resetFX = vi.fn();
    zoomEffect = { reset: vi.fn() };
    setOrigin() {
        return this;
    }
    setSize() {
        return this;
    }
    setZoom(zoom: number) {
        this.zoom = zoom;
        return this;
    }
}

export class Scene {
    tweens = new FakeTweens();
    time = new FakeClock();
    events = new Emitter();
    cameras = { main: new FakeCamera() };
    textures = { added: new Map<string, unknown>(), addCanvas: (key: string, canvas: unknown) => this.textures.added.set(key, canvas) };
    load = {};
    /** Every game object made, in order. */
    objects: FakeObject[] = [];
    add = {
        image: (x: number, y: number, texture: string) => this.make('image', texture).setPosition(x, y),
        container: (x: number, y: number, children: FakeObject[] = []) => this.make('container').setPosition(x, y).add(children),
        particles: (x: number, y: number, texture: string, config: Record<string, unknown> = {}) => {
            const emitter = this.make('particles', texture).setPosition(x, y);
            emitter.config = config;
            return emitter;
        },
        rope: (x: number, y: number, texture: string) => this.make('rope', texture).setPosition(x, y),
        /** Text keeps what it says where an image keeps its texture. */
        text: (x: number, y: number, text: string) => this.make('text', text).setPosition(x, y),
        graphics: () => this.make('graphics'),
        /** A layer keeps its children; it has no filters here, as a GPU without them would not. */
        layer: () => this.make('layer'),
    };

    private make(kind: string, texture?: string) {
        const object = new FakeObject(kind, texture);
        this.objects.push(object);
        return object;
    }
}

/** A WebGL context: only what the stage asks of one. */
export const fakeGl = () => {
    const loseContext = vi.fn();
    return { loseContext, getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) };
};
export type FakeGl = ReturnType<typeof fakeGl>;

/** Hands each canvas one WebGL context, and no 2D one (jsdom has none to give). */
export const stubCanvasContexts = () => {
    const contexts = new WeakMap<HTMLCanvasElement, FakeGl>();
    const created: FakeGl[] = [];
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
        if (kind !== 'webgl') return null;
        if (!contexts.has(this)) {
            const gl = fakeGl();
            contexts.set(this, gl);
            created.push(gl);
        }
        return contexts.get(this) as unknown as WebGLRenderingContext;
    } as typeof HTMLCanvasElement.prototype.getContext);
    return { spy, created, glOf: (canvas: HTMLCanvasElement) => contexts.get(canvas) };
};

export const CoreEvents = { DESTROY: 'destroy', HIDDEN: 'hidden', VISIBLE: 'visible' };

type GameConfig = { canvas: HTMLCanvasElement; parent: HTMLElement; scene: Scene & { preload?: () => void; create?: () => void }; scale: { width: number; height: number } };

/** How the next game made behaves: starts, never starts, or throws as it is made. */
export const games = { next: 'start' as 'start' | 'stall' | 'throw', made: [] as Game[] };

export class Game {
    readonly config: GameConfig;
    readonly events = new Emitter();
    readonly canvas: HTMLCanvasElement;
    renderer: { gl: WebGLRenderingContext | null } | null;
    isRunning = false;
    pendingDestroy = false;
    scale: { width: number; height: number; resize: (w: number, h: number) => void };

    constructor(config: GameConfig) {
        this.config = config;
        this.canvas = config.canvas;
        const how = games.next;
        games.next = 'start';
        games.made.push(this);
        // Phaser opens its context as it is made, and may then fail on something else.
        const gl = this.canvas.getContext('webgl');
        if (how === 'throw') throw new Error('Framebuffer status: incomplete');
        this.renderer = { gl };
        config.parent.append(this.canvas);
        this.scale = {
            ...config.scale,
            resize: (w, h) => {
                this.scale.width = w;
                this.scale.height = h;
            },
        };
        // Phaser makes the scene once its textures are ready, a moment later, inside an event: a
        // throw there leaves the loop unstarted.
        if (how === 'start')
            queueMicrotask(() => {
                try {
                    config.scene.preload?.();
                    config.scene.create?.();
                    this.isRunning = true;
                } catch {
                    // Phaser's ready event swallows nothing; the loop simply never starts.
                }
            });
    }

    /** Phaser only marks a game here, and destroys it on the loop's next frame. */
    destroy(removeCanvas: boolean) {
        this.pendingDestroy = true;
        if (this.isRunning) {
            this.events.emit(CoreEvents.DESTROY);
            this.events.removeAllListeners();
            if (removeCanvas) this.canvas.remove();
            this.isRunning = false;
        }
    }
}

const Phaser = {
    Scene,
    Game,
    WEBGL: 2,
    Scale: { NONE: 0 },
    TintModes: { MULTIPLY: 0, FILL: 1, ADD: 2 },
    BlendModes: { NORMAL: 0, ADD: 1 },
    Math: { Easing: { Quadratic: { Out: (v: number) => v, InOut: (v: number) => v } } },
    Core: { Events: CoreEvents },
};

export default Phaser;
