// A battle's stage, drawn by Phaser on a transparent canvas over the page's arena or map: the
// pets as round tokens that breathe while they wait, each strike from the combat log played on
// them, with the camera, sparks, shockwaves, heals, Fury and Rebirth, and a pet knocked out of a
// team battle lying down. A blow is struck up close, swept from a little further off, or fired
// from afar, and looks like its attacker's element (`effects.ts`). A pet can also be a rigged
// body from a `RigKit` instead of a token (docs/plan-pet-rigs.md). Names, health and damage
// numbers stay in the page. This module is only ever imported dynamically (`useBattleStage`), so
// Phaser sits in a chunk of its own that only a battle loads.
import Phaser from 'phaser';
import type { PetVisualTraits } from '@shared/core';

import {
    FIRE_MS,
    FLOP_MS,
    FURY_COLORS,
    GLITCH_MS,
    HEAL_COLOR,
    IMPACT_MS,
    MARK_DELAY_MS,
    REACH_LUNGE,
    RECOIL_MS,
    RECOVER_MS,
    REBIRTH_COLORS,
    SETTLE_MS,
    showLength,
    WIND_UP_MS,
    type StrikeShow,
} from './choreography';
import { drained } from './drain';
import { canvasOf, elementOf, paintEffects, StrikeEffects, type Element } from './effects';

/** A pet as the stage draws it. */
export type StagePet = {
    /** Unique per pet; names its texture. */
    key: string;
    /** Its painting, or null when it has none. */
    art: string | null;
    /** Its emoji, drawn when there is no painting or the painting will not load. */
    emoji: string;
    /** The side it fights for: 0 is ringed in the sea's cyan (your pet in a duel, the attackers in
     *  a team battle), 1 in the rival's pink, as the page colours their names. */
    team: 0 | 1;
    /** What its DNA says it looks like, for a rig to dress itself from; a token does without. */
    traits?: PetVisualTraits;
    /** Its painting once loaded, filled in by the stage for a rig made from the painting itself;
     *  null when it has none or the canvas may not read it. */
    painting?: HTMLImageElement | null;
};

/** Where a pet stands: the middle and size of its placeholder in the page, in CSS pixels from
 *  the stage's top left. */
export type Spot = { x: number; y: number; size: number };

export interface BattleStage {
    /** Sizes the canvas to its host and stands each pet on its spot, by key. */
    place(spots: Readonly<Record<string, Spot>>): void;
    /** Plays one strike; its blow lands `IMPACT_MS` after the call. */
    strike(attacker: string, victim: string, show: StrikeShow): void;
    /** A pet out of the fight flops over and greys, `delayMs` from now; out of it, it stands up. */
    setDown(key: string, down: boolean, delayMs?: number): void;
    /** A pet that has won hops for joy, `delayMs` from now, until it is told to stop. */
    setCheer(key: string, cheering: boolean, delayMs?: number): void;
    destroy(): void;
}

/** What a rigged body is asked to play. */
export type RigClip = 'idle' | 'attack' | 'cast' | 'hurt' | 'ko' | 'victory';

/** A pet's rigged body, standing in for its token in the pet's group, at its feet. The stage
 *  still moves, squashes and tips the group; the rig poses the body inside it. */
export interface PetRig {
    view: Phaser.GameObjects.GameObject;
    /** Sizes the rig for a token `size` stage pixels across, facing the other team. */
    fit(size: number, team: 0 | 1): void;
    play(clip: RigClip): void;
    /** Tints the whole rig, or clears the tint with null. */
    tint(colour: number | null): void;
    /** A still copy of its picture, standing at its feet as the rig does and facing the same way,
     *  for the ghost that rises from it when it is knocked out. Without one, the token rises. */
    soul?(): Phaser.GameObjects.Image;
    /**
     * A rig with poses of its own for the end of a fight (`rigs/posed.ts`): `down`, sitting where
     * it stood and crying, or `cheer`, bouncing for joy; null to stand at rest again. Returns true
     * when it plays it, and the stage then leaves out its own knockout (the glitch, the grey slump,
     * the ghost and the K.O. tag) or its hops. Asked again whenever the pet is stood afresh.
     */
    mood?(mood: 'down' | 'cheer' | null): boolean;
}

/** Makes rigged bodies: any scene plugin they need, the files to load, and a rig per pet, or
 *  null for a pet it cannot dress, which then stays a token. */
export interface RigKit {
    plugin?: Phaser.Types.Core.PluginObjectItem;
    /** Loads what the rigs need, given every pet on the stage. */
    preload(scene: Phaser.Scene, pets: readonly StagePet[]): void;
    make(scene: Phaser.Scene, pet: StagePet): PetRig | null;
}

/** The token's disc and the margin left around it for its glow, in texture pixels. */
const DISC = 256;
const MARGIN = 40;
const TOKEN = DISC + MARGIN * 2;
/** Where the disc's bottom edge (the pet's feet) sits in the token texture. */
const FEET = (TOKEN / 2 + DISC / 2) / TOKEN;

/** Each side's rim and glow, the colours the page gives each pet's name and glow. */
const RIM = ['rgb(125, 214, 255)', 'rgb(255, 123, 203)'] as const;

/**
 * A pet knocked out slumps where it stood: it sinks a little, sags to this share of its height,
 * spreads slightly and tips forward toward the blow, its colour drained to a cold grey
 * (`drain.ts`), with a K.O. tag over its head and a thread of smoke rising from it. Its picture is
 * already grey, so the tint only cools it, and it stays solid enough to read at a glance.
 *
 * It was once squashed flat, which read as a flattened sticker, and then tipped over onto its
 * side, which turned every side-on picture into a creature standing on a wall. Slumping keeps
 * each pet's own shape, whatever animal it is.
 */
const DOWN_SAG = { scaleX: 1.04, scaleY: 0.8 };
const DOWN_TILT = 9;
const DOWN_SINK = 0.04;
const DOWN_ALPHA = 0.85;
const DOWN_TINT = 0xc8d0e8;

/** The K.O. tag, in a hotter neon than the rival's pink, tipped a little as if stamped. */
const KO_COLOUR = '#ff3d6e';
const KO_STROKE = '#16040c';
const KO_ANGLE = -7;
/** The ghost that rises from a pet as it falls. */
const SOUL_TINT = 0xbfe9ff;
/** The smoke a fallen pet gives off. */
const SMOKE_TINTS = [0x8a93a8, 0x5d6478];

/** The page's title font, which the K.O. tag is set in, read once from its stylesheet. */
let titleFont: string | null = null;
const tagFont = () => {
    if (titleFont === null) {
        const named = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue('--cp-title-font');
        titleFont = named.trim() || 'sans-serif';
    }
    return titleFont;
};

/** Lightning leaps this long before the impact, and flickers across it. */
const BOLT_LEAD_MS = 30;
/** How long a long weapon's sweep takes to come down on its victim. */
const SWEEP_MS = 110;

/** A painting that has not arrived by then is drawn as the pet's emoji until it does. */
const ART_TIMEOUT_MS = 4000;
/** How long a late painting is still waited for, to be swapped in for the emoji when it comes. */
const LATE_ART_MS = 60_000;
/** A stage that has not started by then never will (no WebGL, or a lost context). */
const START_TIMEOUT_MS = 6000;

const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/**
 * The address the stage asks for a painting under. The page's own pictures fetched it without
 * asking for canvas permission, and the browser keeps that copy for a year (the art never
 * changes), so asking at the same address would be answered from that copy and refused. A
 * query of its own fetches a copy that carries the permission; the art service ignores it. A
 * picture of the game's own (a species' pose sheet) needs no permission and is asked for as is.
 */
const forCanvas = (url: string) => {
    try {
        if (new URL(url, globalThis.location?.href).origin === globalThis.location?.origin) return url;
    } catch {
        // Not an address the page can read: asked for as the art service's would be.
    }
    return `${url}${url.includes('?') ? '&' : '?'}canvas=1`;
};

/** Loads a painting the canvas may draw. `now` gives it, or null once `ART_TIMEOUT_MS` has
 *  passed (no painting, its server does not allow it, or it is still being painted); `later`
 *  gives a painting that came after that, within `LATE_ART_MS`, or null. */
const loadPainting = (url: string | null): { now: Promise<HTMLImageElement | null>; later: Promise<HTMLImageElement | null> } => {
    if (!url) return { now: Promise.resolve(null), later: Promise.resolve(null) };
    const img = new Image();
    const loaded = new Promise<HTMLImageElement | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), LATE_ART_MS);
        img.onload = () => {
            clearTimeout(timer);
            resolve(img);
        };
        img.onerror = () => {
            clearTimeout(timer);
            resolve(null);
        };
    });
    img.crossOrigin = 'anonymous';
    img.src = forCanvas(url);
    let missed = false;
    const now = Promise.race([
        loaded,
        new Promise<null>((resolve) =>
            setTimeout(() => {
                missed = true;
                resolve(null);
            }, ART_TIMEOUT_MS),
        ),
    ]);
    return { now, later: loaded.then((found) => (missed ? found : null)) };
};

/** A pet's token: its painting (or its emoji on the dark ground) in a disc, ringed and glowing
 *  in its side's colour. */
const drawToken = (painting: HTMLImageElement | null, emoji: string, rim: string): HTMLCanvasElement => {
    const canvas = canvasOf(TOKEN);
    const g = canvas.getContext('2d');
    if (!g) return canvas;
    const c = TOKEN / 2;
    const r = DISC / 2;
    const disc = () => {
        g.beginPath();
        g.arc(c, c, r, 0, Math.PI * 2);
    };
    // The glow: the disc drawn once under everything with a wide, soft shadow.
    g.save();
    g.shadowColor = rim;
    g.shadowBlur = MARGIN * 0.8;
    g.fillStyle = '#0b1020';
    disc();
    g.fill();
    g.restore();

    g.save();
    disc();
    g.clip();
    if (painting) {
        g.drawImage(painting, c - r, c - r, DISC, DISC);
    } else {
        const ground = g.createRadialGradient(c, c - r * 0.3, r * 0.1, c, c, r);
        ground.addColorStop(0, '#2a3358');
        ground.addColorStop(1, '#0b1020');
        g.fillStyle = ground;
        g.fillRect(c - r, c - r, DISC, DISC);
        g.font = `${Math.round(DISC * 0.56)}px ${EMOJI_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(emoji, c, c + DISC * 0.04);
    }
    g.restore();

    g.lineWidth = 7;
    g.strokeStyle = rim;
    g.beginPath();
    g.arc(c, c, r - 3.5, 0, Math.PI * 2);
    g.stroke();
    return canvas;
};

/** A soft, round glow: sparks, motes and dust are all this, tinted. */
const drawSpark = () => {
    const canvas = canvasOf(32);
    const g = canvas.getContext('2d');
    if (g) {
        const glow = g.createRadialGradient(16, 16, 0, 16, 16, 16);
        glow.addColorStop(0, 'rgba(255,255,255,1)');
        glow.addColorStop(0.35, 'rgba(255,255,255,0.7)');
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, 32, 32);
    }
    return canvas;
};

/** A sharp shard, for the bits a weapon's blow knocks off. */
const drawShard = () => {
    const canvas = canvasOf(12, 28);
    const g = canvas.getContext('2d');
    if (g) {
        g.fillStyle = '#fff';
        g.beginPath();
        g.moveTo(6, 0);
        g.lineTo(12, 14);
        g.lineTo(6, 28);
        g.lineTo(0, 14);
        g.closePath();
        g.fill();
    }
    return canvas;
};

/** A ring, widened and faded for a shockwave. Its radius is `RING` texture pixels. */
const RING = 60;
const drawRing = () => {
    const canvas = canvasOf(RING * 2 + 8);
    const g = canvas.getContext('2d');
    if (g) {
        g.strokeStyle = '#fff';
        g.lineWidth = 6;
        g.beginPath();
        g.arc(RING + 4, RING + 4, RING, 0, Math.PI * 2);
        g.stroke();
    }
    return canvas;
};

/** The pet's shadow on the ground. */
const drawShadow = () => {
    const canvas = canvasOf(128, 32);
    const g = canvas.getContext('2d');
    if (g) {
        g.translate(64, 16);
        g.scale(1, 0.25);
        const shade = g.createRadialGradient(0, 0, 0, 0, 0, 64);
        shade.addColorStop(0, 'rgba(0,0,0,0.55)');
        shade.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = shade;
        g.beginPath();
        g.arc(0, 0, 64, 0, Math.PI * 2);
        g.fill();
    }
    return canvas;
};

type Actor = {
    team: 0 | 1;
    /** Its place in the cast, so neighbours breathe out of step. */
    index: number;
    /** Its element, which its blows look like; null for a pet without traits. */
    element: Element | null;
    /** Knocked out of the fight, as the page last said. */
    down: boolean;
    /** Drawn lying down. It follows `down` once the fall plays, which waits for the blow that
     *  caused it to land. */
    lying: boolean;
    /** Has won the fight, and hops for joy. */
    cheering: boolean;
    /** How many strikes it is playing a part in now; it is only stood at rest between them. */
    busy: number;
    /** Its spot moved while it was busy, so it is stood on the new one once its strike ends. */
    stale: boolean;
    /** Its rigged body, when it has one; its token is then hidden. */
    rig: PetRig | null;
    /** Stands at the pet's feet. A strike moves, squashes and tilts this. */
    root: Phaser.GameObjects.Container;
    /** The token, which breathes and bobs while idle and flashes white when struck. */
    body: Phaser.GameObjects.Image;
    shadow: Phaser.GameObjects.Image;
    /** Where the pet's feet rest, in stage pixels. */
    home: { x: number; y: number };
    /** The token's diameter on screen, in stage pixels. */
    size: number;
    /** The K.O. tag over it, while it lies knocked out. */
    tag: Phaser.GameObjects.Text | null;
    /** The smoke rising from it, while it lies knocked out. */
    smoke: Phaser.GameObjects.Particles.ParticleEmitter | null;
    /** Its rig plays the end of the fight in poses of its own (PetRig.mood), so it neither slumps
     *  nor hops. */
    moody: boolean;
};

type Burst = Phaser.Types.GameObjects.Particles.ParticleEmitterConfig;

type Token = { key: string; team: 0 | 1; canvas: HTMLCanvasElement; pet: StagePet };

/**
 * The scene. Its world is in device pixels (`k` per CSS pixel, so the art stays sharp on a
 * dense screen), and every distance below is written in CSS pixels times `k`.
 */
class StageScene extends Phaser.Scene {
    private readonly k: number;
    private readonly tokens: readonly Token[];
    private readonly kit: RigKit | undefined;
    private readonly actors = new Map<string, Actor>();
    /** Every pet, faded in together once they first have a place. Placing and striking stop
     *  the pets' own tweens, so the fade lives here, out of their way. */
    private cast!: Phaser.GameObjects.Container;
    private shown = false;
    /** Moves on when the stage wakes from a hidden tab, which voids everything scheduled before. */
    private epoch = 0;
    private effects!: StrikeEffects;
    /** The strikes' effects still playing (shots in flight, lightning, sweeps and marks), which a
     *  stage woken from a hidden tab clears away. */
    private readonly playing = new Set<Phaser.GameObjects.GameObject>();
    onReady: () => void = () => undefined;

    constructor(k: number, tokens: readonly Token[], kit?: RigKit) {
        super({ key: 'battle' });
        this.k = k;
        this.tokens = tokens;
        this.kit = kit;
    }

    preload() {
        this.kit?.preload(
            this,
            this.tokens.map((t) => t.pet),
        );
    }

    /** A pet's token redrawn with a painting that arrived after the stage started, in place of
     *  its emoji, and its knocked-out copy with it. */
    repaint(index: number, canvas: HTMLCanvasElement) {
        for (const [key, source] of [
            [`cp-token-${index}`, canvas],
            [`cp-token-${index}-out`, drained(canvas)],
        ] as const) {
            if (!this.textures.exists(key)) continue;
            const texture = this.textures.get(key) as Phaser.Textures.CanvasTexture;
            texture.context.clearRect(0, 0, texture.width, texture.height);
            texture.context.drawImage(source, 0, 0);
            texture.refresh();
        }
    }

    create() {
        this.textures.addCanvas('cp-spark', drawSpark());
        this.textures.addCanvas('cp-shard', drawShard());
        this.textures.addCanvas('cp-ring', drawRing());
        this.textures.addCanvas('cp-shadow', drawShadow());
        paintEffects(this);
        this.effects = new StrikeEffects({
            scene: this,
            k: this.k,
            later: (ms, then) => this.later(ms, then),
            own: (object) => {
                this.playing.add(object);
                object.once('destroy', () => this.playing.delete(object));
                return object;
            },
        });
        this.tokens.forEach(({ key, team, canvas, pet }, index) => {
            this.textures.addCanvas(`cp-token-${index}`, canvas);
            // The same token with its colour drained, which it wears once knocked out.
            this.textures.addCanvas(`cp-token-${index}-out`, drained(canvas));
            const shadow = this.add.image(0, 0, 'cp-shadow');
            const body = this.add.image(0, 0, `cp-token-${index}`).setOrigin(0.5, FEET);
            const root = this.add.container(0, 0, [shadow, body]);
            // A rig that cannot be made leaves its pet a token. This runs before Phaser starts its
            // loop, so a throw here would stop the stage from ever starting.
            let rig: PetRig | null = null;
            try {
                rig = this.kit?.make(this, pet) ?? null;
            } catch {
                rig = null;
            }
            if (rig) {
                root.add(rig.view);
                body.setVisible(false);
            }
            this.actors.set(key, {
                rig,
                team,
                index,
                element: elementOf(pet.traits),
                down: false,
                lying: false,
                cheering: false,
                busy: 0,
                stale: false,
                root,
                body,
                shadow,
                home: { x: 0, y: 0 },
                size: 1,
                tag: null,
                smoke: null,
                moody: false,
            });
        });
        this.cast = this.add
            .container(0, 0, [...this.actors.values()].map((a) => a.root))
            .setDepth(1)
            .setAlpha(0);
        this.onReady();
    }

    /** Runs `then` after `ms` of the stage's own time, unless the stage wakes from a hidden tab
     *  first: it then stands every pet as the fight now is, and anything still waiting would
     *  replay what the tab missed. */
    private later(ms: number, then: () => void) {
        const { epoch } = this;
        this.time.delayedCall(ms, () => {
            if (epoch === this.epoch) then();
        });
    }

    place(spots: Readonly<Record<string, Spot>>) {
        const { k } = this;
        for (const [key, actor] of this.actors) {
            const spot = spots[key];
            if (!spot) continue;
            const size = Math.max(8, spot.size * k);
            const home = { x: spot.x * k, y: (spot.y + spot.size / 2) * k };
            // Placing again where it already stands would only restart its breathing.
            if (size === actor.size && home.x === actor.home.x && home.y === actor.home.y) continue;
            actor.size = size;
            actor.home = home;
            // Standing it at rest now would cut its strike short while the blow still lands.
            if (actor.busy > 0) actor.stale = true;
            else this.pose(actor);
        }
        this.layer();
        if (!this.shown) {
            this.shown = true;
            this.tweens.add({ targets: this.cast, alpha: 1, duration: 220 });
        }
    }

    /** Draws the pets standing further back behind the ones in front, as a map laid in perspective
     *  stands them: by where their feet are, lowest on top. A duel's two pets stand level. */
    private layer() {
        const byDepth = [...this.actors.values()].sort((a, b) => a.home.y - b.home.y);
        for (const actor of byDepth) this.cast.bringToTop(actor.root);
    }

    /** Stands a pet at home, at rest: on its feet and breathing (hopping, if it has won), or
     *  lying down if it has fallen. */
    private pose(actor: Actor) {
        const { lying, moody } = actor;
        // A pet whose rig plays the ending sits where it stood rather than slumping.
        const slumped = lying && !moody;
        this.tweens.killTweensOf([actor.root, actor.body, actor.shadow]);
        const at = slumped ? this.lyingAt(actor) : { x: actor.home.x, y: actor.home.y, angle: 0, scaleX: 1, scaleY: 1 };
        actor.root.setPosition(at.x, at.y).setScale(at.scaleX, at.scaleY).setAngle(at.angle).setAlpha(slumped ? DOWN_ALPHA : 1);
        actor.body.setY(0).setScale(actor.size / DISC);
        actor.shadow
            .setY(0)
            .setDisplaySize(actor.size * 0.85, actor.size * 0.22)
            .setAlpha(slumped ? 0.4 : 1);
        actor.rig?.fit(actor.size, actor.team);
        if (moody) {
            actor.rig?.mood?.(lying ? 'down' : actor.cheering ? 'cheer' : null);
            return;
        }
        this.drain(actor, lying);
        this.markOut(actor, lying);
        if (!lying) this.idle(actor);
        if (actor.cheering && !lying) {
            // A rig with poses of its own cheers in them; any other hops.
            if (actor.rig?.mood?.('cheer')) actor.moody = true;
            else this.hop(actor);
        }
    }

    /** Drains a pet's colour as it is knocked out, or gives it back as it stands up again. */
    private drain(actor: Actor, out: boolean) {
        actor.body.setTexture(out ? `cp-token-${actor.index}-out` : `cp-token-${actor.index}`);
        if (out) actor.body.setTint(DOWN_TINT).setTintMode(Phaser.TintModes.MULTIPLY);
        else actor.body.clearTint();
        actor.rig?.tint(out ? DOWN_TINT : null);
        actor.rig?.play(out ? 'ko' : actor.cheering ? 'victory' : 'idle');
    }

    /**
     * What a knocked-out pet keeps for as long as it lies there: a K.O. tag over it and a thread of
     * smoke rising from it, stood where it lies now. `stamp` slams the tag down, as it does the
     * moment the pet lands; otherwise it is simply there. Out of it, both go.
     */
    private markOut(actor: Actor, out: boolean, stamp = false) {
        if (!out) {
            if (actor.tag) this.tweens.killTweensOf(actor.tag);
            actor.tag?.destroy();
            actor.tag = null;
            actor.smoke?.destroy();
            actor.smoke = null;
            return;
        }
        const { k } = this;
        const x = actor.home.x;
        // Over its head as it slumps: a painted pet stands about 1.35 times its spot, a token about
        // its spot, each sagged to DOWN_SAG of that.
        const top = actor.home.y - actor.size * (actor.rig ? 1.35 : 1) * DOWN_SAG.scaleY - actor.size * 0.04;
        const px = Math.round(Math.max(13 * k, actor.size * 0.3));
        if (actor.tag) {
            actor.tag.setPosition(x, top).setFontSize(px);
        } else {
            const tag = this.add
                .text(x, top, 'K.O.', {
                    fontFamily: tagFont(),
                    fontSize: `${px}px`,
                    fontStyle: 'bold',
                    color: KO_COLOUR,
                    stroke: KO_STROKE,
                    strokeThickness: Math.max(2, Math.round(px * 0.14)),
                })
                .setOrigin(0.5, 1)
                .setShadow(0, 0, KO_COLOUR, px * 0.22, true, false)
                .setAngle(KO_ANGLE)
                .setDepth(3);
            actor.tag = tag;
            if (stamp) {
                tag.setScale(2.4).setAlpha(0);
                this.tweens.add({ targets: tag, scale: 1, alpha: 1, duration: 320, ease: 'Back.Out' });
            }
            // A slow flicker, as a neon sign does.
            this.tweens.add({ targets: tag, alpha: { from: 1, to: 0.72 }, delay: stamp ? 320 : 0, duration: 900, ease: 'Sine.InOut', yoyo: true, repeat: -1 });
        }
        const smokeAt = { x, y: actor.home.y - actor.size * 0.12 };
        if (actor.smoke) {
            actor.smoke.setPosition(smokeAt.x, smokeAt.y);
        } else {
            actor.smoke = this.add
                .particles(smokeAt.x, smokeAt.y, 'cp-spark', {
                    frequency: 380,
                    quantity: 1,
                    lifespan: { min: 1500, max: 2200 },
                    speedX: { min: -8 * k, max: 8 * k },
                    speedY: { min: -30 * k, max: -16 * k },
                    scale: { start: 0.25 * k, end: 0.8 * k },
                    alpha: { start: 0.3, end: 0 },
                    tint: SMOKE_TINTS,
                })
                .setDepth(0.9);
        }
    }

    /** A pet's signal breaking up as the blow takes it: it jitters from side to side and flickers. */
    private glitch(actor: Actor) {
        const { root, home, size } = actor;
        const jolt = size * 0.07;
        this.tweens.add({
            targets: root,
            x: { from: home.x - jolt, to: home.x + jolt },
            duration: GLITCH_MS / 6,
            yoyo: true,
            repeat: 2,
            onComplete: () => root.setX(home.x),
        });
        this.tweens.add({ targets: root, alpha: { from: 1, to: 0.25 }, duration: GLITCH_MS / 6, yoyo: true, repeat: 2 });
        // Its glow goes out in a few last sparks, drifting up in its own side's colour and fading.
        const at = this.centre(actor);
        const { k } = this;
        this.emit(
            at.x,
            at.y,
            'cp-spark',
            14,
            {
                lifespan: { min: 600, max: 1100 },
                speed: { min: 30 * k, max: 110 * k },
                angle: { min: -160, max: -20 },
                gravityY: -40 * k,
                scale: { start: 0.45 * k, end: 0 },
                alpha: { start: 0.9, end: 0 },
                tint: [actor.team === 0 ? 0x7dd6ff : 0xff7bcb, 0xb8c0d8],
                blendMode: Phaser.BlendModes.ADD,
            },
            1100,
        );
    }

    /** A ghost of the pet rising from where it fell, and fading as it goes. */
    private soul(actor: Actor) {
        const ghost =
            actor.rig?.soul?.() ??
            this.add.image(0, 0, `cp-token-${actor.index}`).setOrigin(0.5, FEET).setScale(actor.size / DISC);
        ghost
            .setPosition(actor.home.x, actor.home.y)
            .setTint(SOUL_TINT)
            .setTintMode(Phaser.TintModes.FILL)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setAlpha(0.5)
            .setDepth(2);
        this.tweens.add({
            targets: ghost,
            y: actor.home.y - actor.size * 0.9,
            alpha: 0,
            scaleX: ghost.scaleX * 1.12,
            scaleY: ghost.scaleY * 1.12,
            duration: 1500,
            ease: 'Sine.Out',
            onComplete: () => ghost.destroy(),
        });
    }

    /** One strike that `actor` played a part in has ended; once none is left, a pet whose spot
     *  moved meanwhile is stood on the new one. */
    private settle(actor: Actor) {
        actor.busy = Math.max(0, actor.busy - 1);
        if (actor.busy === 0 && actor.stale) {
            actor.stale = false;
            this.pose(actor);
        }
    }

    /**
     * The tab is visible again. Phaser paused its clock while it was hidden, so whatever was
     * scheduled then would now play all at once: it is dropped, any shot still in flight is
     * cleared away, the camera is put back, and every pet is stood as the fight now is, lying
     * down if it is out and hopping if it has won.
     */
    wake() {
        this.epoch += 1;
        for (const effect of [...this.playing]) {
            this.tweens.killTweensOf(effect);
            effect.destroy();
        }
        const cam = this.cameras.main;
        cam.resetFX();
        cam.zoomEffect.reset();
        cam.setZoom(1);
        for (const actor of this.actors.values()) {
            actor.busy = 0;
            actor.stale = false;
            actor.lying = actor.down;
            this.pose(actor);
        }
    }

    /** How a fallen pet's group stands: slumped where it stood, sagging and tipped forward toward
     *  its rival, where the blow came from. */
    private lyingAt(actor: Actor) {
        // Your pet, on the left, faces right, so forward is a turn to the right.
        const forward = actor.team === 0 ? 1 : -1;
        return {
            x: actor.home.x,
            y: actor.home.y + actor.size * DOWN_SINK,
            angle: forward * DOWN_TILT,
            ...DOWN_SAG,
        };
    }

    setDown(key: string, down: boolean, delayMs = 0) {
        const actor = this.actors.get(key);
        if (!actor || actor.down === down) return;
        actor.down = down;
        this.later(delayMs, () => {
            if (actor.down !== down) return;
            actor.lying = down;
            this.tweens.killTweensOf([actor.root, actor.body, actor.shadow]);
            actor.body.setY(0).setScale(actor.size / DISC);
            const home = { x: actor.home.x, y: actor.home.y, scaleX: 1, scaleY: 1 };
            if (down && actor.rig?.mood?.('down')) {
                // A rig with poses of its own sits down and cries where it stood, with a puff of
                // dust, in place of the glitch, the slump and the ghost.
                actor.moody = true;
                actor.root.setPosition(home.x, home.y).setScale(1).setAngle(0).setAlpha(1);
                this.dust(actor.home.x, actor.home.y, actor.team === 0 ? -1 : 1);
                return;
            }
            if (!down && actor.moody) {
                actor.moody = false;
                actor.rig?.mood?.(null);
            }
            if (down) {
                // Its signal breaks up first, still in its own colours.
                this.glitch(actor);
                this.later(GLITCH_MS, () => {
                    if (!actor.lying) return;
                    this.tweens.killTweensOf(actor.root);
                    // Then its colour drains and it slumps where it stood, settling with a
                    // bounce, with a puff at its feet and a ghost of it rising out of it.
                    this.drain(actor, true);
                    this.tweens.add({
                        targets: actor.root,
                        ...this.lyingAt(actor),
                        alpha: DOWN_ALPHA,
                        duration: FLOP_MS,
                        ease: 'Bounce.Out',
                    });
                    this.tweens.add({ targets: actor.shadow, alpha: 0.4, duration: 300 });
                    this.later(260, () => this.dust(actor.home.x, actor.home.y, actor.team === 0 ? -1 : 1));
                    this.soul(actor);
                    // The K.O. tag slams down as it hits the ground.
                    this.later(FLOP_MS - 220, () => {
                        if (actor.lying) this.markOut(actor, true, true);
                    });
                });
            } else {
                this.markOut(actor, false);
                this.drain(actor, false);
                // Back on its feet, it is stood at rest afresh: its shadow at its own size rather
                // than wherever the last breath left it, and hopping again if it has won.
                this.tweens.add({
                    targets: actor.root,
                    ...home,
                    angle: 0,
                    alpha: 1,
                    duration: 320,
                    ease: 'Back.Out',
                    onComplete: () => this.pose(actor),
                });
                this.tweens.add({ targets: actor.shadow, alpha: 1, duration: 200 });
            }
        });
    }

    setCheer(key: string, cheering: boolean, delayMs = 0) {
        const actor = this.actors.get(key);
        if (!actor || actor.cheering === cheering) return;
        actor.cheering = cheering;
        this.later(delayMs, () => {
            if (actor.cheering !== cheering || actor.down) return;
            this.pose(actor);
            if (cheering) this.confetti(actor);
        });
    }

    /** A winner's hops: up off the ground and down again with a happy wiggle, over and over. */
    private hop(actor: Actor) {
        const { root, home, size } = actor;
        this.tweens.add({
            targets: root,
            y: home.y - size * 0.28,
            duration: 240,
            ease: 'Quad.Out',
            yoyo: true,
            repeat: -1,
            repeatDelay: 120,
        });
        this.tweens.add({ targets: root, angle: { from: -8, to: 8 }, duration: 360, ease: 'Sine.InOut', yoyo: true, repeat: -1 });
    }

    /** A burst of sparkles and coloured flecks over a winner, thrown up and falling. */
    private confetti(actor: Actor) {
        const { k } = this;
        const at = this.centre(actor);
        const config: Burst = {
            lifespan: { min: 700, max: 1200 },
            speed: { min: 140 * k, max: 300 * k },
            angle: { min: -150, max: -30 },
            gravityY: 340 * k,
            alpha: { start: 1, end: 0 },
            rotate: { min: 0, max: 360 },
            tint: [...REBIRTH_COLORS, HEAL_COLOR, 0x7dd6ff, 0xff7bcb],
        };
        const y = at.y - actor.size * 0.3;
        this.emit(at.x, y, 'cp-spark', 16, { ...config, scale: { start: 0.5 * k, end: 0 }, blendMode: Phaser.BlendModes.ADD }, 1200);
        this.emit(at.x, y, 'cp-shard', 14, { ...config, scale: { start: 0.6 * k, end: 0.3 * k } }, 1200);
    }

    /** Breathing and a slow bob, each pet out of step with its neighbours. */
    private idle(actor: Actor) {
        const { body, shadow, size } = actor;
        const scale = size / DISC;
        const late = actor.team === 1;
        const offset = (actor.index * 330) % 1800;
        const bob = { duration: late ? 2000 : 1800, delay: offset, yoyo: true, repeat: -1, ease: 'Sine.InOut' };
        this.tweens.add({ targets: shadow, scaleX: shadow.scaleX * 0.82, alpha: 0.55, ...bob });
        // A rig breathes in its own idle clip; only a token needs the bob and the breath.
        if (actor.rig) return;
        this.tweens.add({ targets: body, y: -size * 0.07, ...bob });
        this.tweens.add({
            targets: body,
            scaleX: scale * 0.98,
            scaleY: scale * 1.04,
            duration: late ? 900 : 820,
            delay: offset / 2,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.InOut',
        });
    }

    /** The middle of a pet's token, where a blow lands. */
    private centre(actor: Actor, push = 0, ux = 0, uy = 0) {
        return { x: actor.home.x + ux * push, y: actor.home.y - actor.size / 2 + uy * push };
    }

    strike(attacker: string, victim: string, show: StrikeShow) {
        const v = this.actors.get(victim);
        // An event with no pet behind it (the log allows none) happens to its pet alone.
        const a = this.actors.get(attacker) ?? (show.delivery === 'still' ? v : undefined);
        if (!a || !v) return;
        // Phaser's clock stands still in a hidden tab, so a strike queued there would play with
        // every other one the moment the tab is back. It is skipped instead: its end is the pets
        // at rest, which is where `wake` stands them.
        if (document.hidden) return;
        // A strike that arrives while the last one is settling starts from home.
        for (const actor of [a, v]) {
            this.tweens.killTweensOf(actor.root);
            actor.root.setPosition(actor.home.x, actor.home.y).setScale(1).setAngle(0);
            actor.busy += 1;
        }
        // The striker is drawn over everyone while it strikes, then goes back to its row.
        this.cast.bringToTop(a.root);
        this.later(showLength(show), () => {
            this.settle(a);
            this.settle(v);
            this.layer();
        });
        const dx = v.home.x - a.home.x;
        const dy = v.home.y - a.home.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        // Which way leaning back is: the root is never mirrored, so this holds on either side.
        const lean = ux < 0 ? 1 : -1;
        if (show.delivery === 'still') {
            // An event with no blow behind it (a burn's tick, thorns, a heal, a lost turn): nobody
            // winds up or lunges, and it shows on its pet when a blow would have landed.
            this.later(IMPACT_MS, () => this.impact(show, a, v, ux, uy));
            return;
        }
        a.rig?.play(show.delivery === 'ranged' ? 'cast' : 'attack');
        // Its element rises off it as it gathers itself, over a rune circle if it casts or shoots.
        this.effects.cast(a.element, a.home, a.size, show.delivery === 'ranged' || show.style === 'magic', IMPACT_MS, show.palette);
        if (show.delivery === 'ranged') this.shoot(show, a, v, ux, uy, lean);
        else this.lunge(show, a, v, dist, ux, uy, lean);
        if (show.fury) this.flare(this.centre(a));
        this.later(IMPACT_MS, () => this.impact(show, a, v, ux, uy));
    }

    /** When a shot leaves `a`: lightning, which does not fly, leaps just before the impact; any
     *  other shot leaves as the attacker rears back to its fullest, and flies until the impact. */
    private fireAt(a: Actor) {
        return a.element === 'electric' ? IMPACT_MS - BOLT_LEAD_MS : FIRE_MS;
    }

    /** Up close: a crouch leaning back, then a lunge stretched along the line. A long weapon
     *  lunges less, and its sweep reaches the rest of the way, coming down on the impact. */
    private lunge(show: StrikeShow, a: Actor, v: Actor, dist: number, ux: number, uy: number, lean: number) {
        const { k } = this;
        const long = show.delivery === 'reach';
        // A third of the way to the victim, so the two meet without overlapping.
        const reach = Math.min(90 * k, Math.max(16 * k, dist * 0.35)) * (long ? REACH_LUNGE : 1);

        // The wind-up: a crouch, leaning back...
        this.tweens.add({
            targets: a.root,
            x: a.home.x - ux * 12 * k,
            y: a.home.y - uy * 12 * k,
            scaleX: 1.12,
            scaleY: 0.88,
            angle: 7 * lean,
            duration: WIND_UP_MS,
            ease: 'Quad.Out',
        });
        // ...then the lunge, stretched along the line.
        this.tweens.add({
            targets: a.root,
            x: a.home.x + ux * reach,
            y: a.home.y + uy * reach,
            scaleX: 1.16,
            scaleY: 0.88,
            angle: -4 * lean,
            delay: WIND_UP_MS,
            duration: IMPACT_MS - WIND_UP_MS,
            ease: 'Cubic.In',
        });
        this.later(WIND_UP_MS, () => this.dust(a.home.x, a.home.y, -ux));
        if (long) {
            // Swung from over the attacker's head where its lunge ends, down onto the victim.
            const from = this.centre(a, reach, ux, uy);
            from.y -= a.size * 0.35;
            this.later(IMPACT_MS - SWEEP_MS, () => this.effects.swipe(a.element, from, this.centre(v), SWEEP_MS, a.size, show.palette));
        }
    }

    /**
     * From afar: the attacker never leaves its spot. It rears back, gathering itself (lightning
     * crackles round it meanwhile), and kicks back as it lets fly; the shot lands on the impact.
     */
    private shoot(show: StrikeShow, a: Actor, v: Actor, ux: number, uy: number, lean: number) {
        const { k } = this;
        const fire = this.fireAt(a);
        this.tweens.add({
            targets: a.root,
            x: a.home.x - ux * 10 * k,
            y: a.home.y - uy * 10 * k,
            scaleX: 0.9,
            scaleY: 1.12,
            angle: 8 * lean,
            duration: fire,
            ease: 'Quad.Out',
        });
        this.tweens.add({
            targets: a.root,
            x: a.home.x - ux * 22 * k,
            y: a.home.y - uy * 22 * k,
            scaleX: 1.12,
            scaleY: 0.9,
            angle: 3 * lean,
            delay: fire,
            duration: RECOIL_MS,
            ease: 'Quad.Out',
        });
        this.later(fire, () => this.dust(a.home.x, a.home.y, -ux));
        // From the front of the attacker's token to the front of the victim's.
        const from = this.centre(a, a.size * 0.35, ux, uy);
        const to = this.centre(v, -v.size * 0.15, ux, uy);
        if (a.element === 'electric') {
            this.effects.charge(this.centre(a), a.size, fire);
            this.later(fire, () => this.effects.bolt(from, to, a.size));
        } else {
            this.later(fire, () => this.effects.shot(a.element, from, to, IMPACT_MS - fire, a.size, show.palette));
        }
    }

    private impact(show: StrikeShow, a: Actor, v: Actor, ux: number, uy: number) {
        const { k } = this;
        if (show.delivery === 'still') {
            this.stillImpact(show, a, v, ux, uy);
            return;
        }
        const hold = Math.max(show.freezeMs, 70);
        const push = (show.landed ? 18 : 6) * k;

        if (show.delivery === 'ranged') {
            // The shooter springs back from its recoil, once the recoil is over and the frame has
            // held on a hard blow.
            this.tweens.add({
                targets: a.root,
                x: a.home.x,
                y: a.home.y,
                scaleX: 1,
                scaleY: 1,
                angle: 0,
                delay: Math.max(show.freezeMs, this.fireAt(a) + RECOIL_MS - IMPACT_MS),
                duration: RECOVER_MS,
                ease: 'Back.Out',
            });
        } else {
            // The attacker squashes against the blow, holds on a hard one, then springs home.
            this.tweens.add({ targets: a.root, scaleX: 0.9, scaleY: 1.1, angle: 0, duration: 60, ease: 'Quad.Out' });
            this.tweens.add({
                targets: a.root,
                x: a.home.x,
                y: a.home.y,
                scaleX: 1,
                scaleY: 1,
                delay: show.freezeMs,
                duration: RECOVER_MS,
                ease: 'Back.Out',
            });
        }

        // The victim is knocked back and squashed, flashes bright, then wobbles back into place,
        // home `SETTLE_MS` after the impact however long it was held, so it is still before the
        // next strike after a Rebirth's long hold.
        this.tweens.add({
            targets: v.root,
            x: v.home.x + ux * push,
            y: v.home.y + uy * push,
            scaleX: show.landed ? 0.8 : 0.95,
            scaleY: show.landed ? 1.14 : 1.04,
            angle: (show.landed ? 9 : 3) * (ux < 0 ? -1 : 1),
            duration: 70,
            ease: 'Quad.Out',
        });
        this.tweens.add({
            targets: v.root,
            x: v.home.x,
            y: v.home.y,
            scaleX: 1,
            scaleY: 1,
            angle: 0,
            delay: hold,
            duration: SETTLE_MS - hold,
            ease: 'Elastic.Out',
            easeParams: [1.1, 0.5],
        });
        if (show.landed && v.rig) {
            // A rig only multiplies its tint, so it flushes red where a token brightens. It greys
            // only as it falls: a pet this blow puts out is still on its feet when the flush ends.
            v.rig.tint(0xffa0a0);
            v.rig.play('hurt');
            this.later(hold, () => v.rig?.tint(v.lying ? DOWN_TINT : null));
        } else if (show.landed) {
            // Brightened rather than filled white, so the struck pet stays recognisable.
            v.body.setTint(0x8a8a8a).setTintMode(Phaser.TintModes.ADD);
            this.later(hold, () => v.body.clearTint().setTintMode(Phaser.TintModes.MULTIPLY));
        }
        if (show.landed) {
            this.dust(v.home.x, v.home.y, ux);
            this.camera(show, this.centre(v, push / 2, ux, uy));
        }

        // A weapon leaves its mark across the victim; then the blow bursts in the attacker's
        // element, or in the show's own colours for a pet without one.
        const at = this.centre(v, push / 2, ux, uy);
        if (show.delivery !== 'ranged') this.effects.mark(a.element, at, v.size, ux, uy, show);
        if (!this.effects.hit(a.element, at, v.size, show, v.home)) this.burst(at, show);
        if (show.rebirth) this.pillar(at);
        if (show.heal) this.rise(this.centre(a));
        // What an item made of the blow under layout 5 (a dodge, a stun, a broken guard), drawn as
        // the blow's own burst fades (`MARK_DELAY_MS`), which would otherwise swallow it.
        const { effect } = show;
        if (effect) this.later(MARK_DELAY_MS, () => this.effects.marks(effect.flags, this.spotOf(v)));
    }

    /**
     * An event that happens to `v` where it stands. Damage (a burn, thorns) jolts it and bursts in
     * the event's colours with a nudge of the camera; a heal raises motes off it; a status (a lost
     * turn, a cleanse, a fizzle) only flashes its colours over it.
     */
    private stillImpact(show: StrikeShow, a: Actor, v: Actor, ux: number, uy: number) {
        const at = this.centre(v);
        if (show.effect) {
            // Its kind's own look (`StrikeEffects.event`), and what its flags add.
            this.effects.event(show.effect.kind, this.spotOf(a), this.spotOf(v), show.palette);
            this.effects.marks(show.effect.flags, this.spotOf(v));
        }
        if (show.staging === 'heal') {
            if (!show.effect) this.rise(at);
            return;
        }
        if (show.landed) {
            const hold = Math.max(show.freezeMs, 70);
            this.tweens.add({ targets: v.root, scaleX: 0.9, scaleY: 1.08, duration: 70, ease: 'Quad.Out' });
            this.tweens.add({
                targets: v.root,
                scaleX: 1,
                scaleY: 1,
                delay: hold,
                duration: SETTLE_MS - hold,
                ease: 'Elastic.Out',
                easeParams: [1.1, 0.5],
            });
            if (v.rig) {
                v.rig.tint(0xffa0a0);
                v.rig.play('hurt');
                this.later(hold, () => v.rig?.tint(v.lying ? DOWN_TINT : null));
            }
            this.camera(show, this.centre(v, 0, ux, uy));
        }
        if (!show.effect) this.burst(at, show);
        if (show.rebirth) this.pillar(at);
    }

    /** A pet as an event's effects need it: its middle, its feet and its size. */
    private spotOf(actor: Actor) {
        return { at: this.centre(actor), feet: actor.home, size: actor.size };
    }

    /** The camera: a nudge on every landed blow, a shake and a push toward the victim on a
     *  hard one. */
    private camera(show: StrikeShow, at: { x: number; y: number }) {
        const cam = this.cameras.main;
        const px = Math.max(show.shake, 2) * this.k;
        cam.shake(show.freezeMs + 140, px / Math.max(cam.width, 1), true);
        if (show.zoom > 1) {
            cam.setOrigin(at.x / Math.max(cam.width, 1), at.y / Math.max(cam.height, 1));
            // Camera effects take an easing function; unlike tweens, they cannot look up a name.
            cam.zoomTo(show.zoom, 90, Phaser.Math.Easing.Quadratic.Out, true);
            this.later(90 + show.freezeMs, () => cam.zoomTo(1, RECOVER_MS, Phaser.Math.Easing.Quadratic.InOut, true));
        }
    }

    /** Fires `count` particles at once from a point, then clears the emitter away. */
    private emit(x: number, y: number, texture: string, count: number, config: Burst, lifeMs: number) {
        if (count <= 0) return;
        const emitter = this.add.particles(x, y, texture, { ...config, emitting: false }).setDepth(5);
        emitter.explode(count);
        this.time.delayedCall(lifeMs + 60, () => emitter.destroy());
    }

    /** A shockwave: a ring widening to `radius` CSS pixels as it fades. */
    private ring(at: { x: number; y: number }, color: number, radius: number, lifeMs: number) {
        const ring = this.add
            .image(at.x, at.y, 'cp-ring')
            .setTint(color)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setScale(0.1)
            .setDepth(5);
        this.tweens.add({
            targets: ring,
            scale: (radius * this.k) / RING,
            alpha: 0,
            duration: lifeMs,
            ease: 'Cubic.Out',
            onComplete: () => ring.destroy(),
        });
    }

    /** A blow landing: sparks for a spell, sparks and falling shards for a weapon, and a
     *  shockwave; a blow that did no damage only puffs. */
    private burst(at: { x: number; y: number }, show: StrikeShow) {
        const { k } = this;
        const hard = show.shake > 0;
        const physical = show.style === 'physical';
        const life = hard ? 750 : 600;
        const config: Burst = {
            lifespan: { min: 300, max: life },
            speed: { min: (show.landed ? 140 : 40) * k, max: ((show.landed ? 140 : 40) + (hard ? 380 : 240)) * k },
            angle: { min: 0, max: 360 },
            // Shards fall like struck metal; a spell's motes hang and drift.
            gravityY: (physical ? 520 : -60) * k,
            scale: { start: (show.landed ? 0.65 : 0.4) * k, end: 0 },
            alpha: { start: 1, end: 0 },
            rotate: { min: 0, max: 360 },
            tint: [...show.palette],
            blendMode: Phaser.BlendModes.ADD,
        };
        const shards = physical && show.landed ? Math.round(show.sparks / 3) : 0;
        this.emit(at.x, at.y, 'cp-spark', show.sparks - shards, config, life);
        this.emit(at.x, at.y, 'cp-shard', shards, { ...config, scale: { start: 0.55 * k, end: 0.15 * k } }, life);
        if (show.landed) {
            this.ring(at, show.palette[0], hard ? 96 : 58, hard ? 450 : 320);
            // A spell leaves a second, slower ring, like a rune widening.
            if (!physical) this.ring(at, show.palette[1], hard ? 70 : 44, 550);
        }
    }

    /** Dust kicked up at a pet's feet, thrown toward `dir` (-1 left, 1 right). */
    private dust(x: number, y: number, dir: number) {
        const { k } = this;
        const ahead = dir < 0 ? 180 : 0;
        this.emit(
            x,
            y,
            'cp-spark',
            7,
            {
                lifespan: { min: 380, max: 620 },
                speed: { min: 30 * k, max: 95 * k },
                angle: { min: ahead - 35, max: ahead + 10 },
                gravityY: -30 * k,
                scale: { start: 0.7 * k, end: 1.6 * k },
                alpha: { start: 0.5, end: 0 },
                tint: 0xb9b2c8,
            },
            620,
        );
    }

    /** A heal: green motes drifting up from the pet. */
    private rise(at: { x: number; y: number }) {
        const { k } = this;
        this.emit(
            at.x,
            at.y + 10 * k,
            'cp-spark',
            14,
            {
                x: { min: -25 * k, max: 25 * k },
                lifespan: { min: 700, max: 1100 },
                speed: { min: 40 * k, max: 90 * k },
                angle: { min: -107, max: -73 },
                gravityY: -40 * k,
                scale: { start: 0.5 * k, end: 0 },
                alpha: { start: 1, end: 0 },
                tint: HEAL_COLOR,
                blendMode: Phaser.BlendModes.ADD,
            },
            1100,
        );
    }

    /** Fury flaring on the attacker as it strikes. */
    private flare(at: { x: number; y: number }) {
        const { k } = this;
        this.ring(at, FURY_COLORS[0], 70, 500);
        this.emit(
            at.x,
            at.y,
            'cp-spark',
            16,
            {
                lifespan: 450,
                speed: { min: 90 * k, max: 180 * k },
                angle: { min: 0, max: 360 },
                scale: { start: 0.6 * k, end: 0 },
                alpha: { start: 1, end: 0 },
                tint: [...FURY_COLORS],
                blendMode: Phaser.BlendModes.ADD,
            },
            450,
        );
    }

    /** Rebirth holding a killing blow: a column of gold. */
    private pillar(at: { x: number; y: number }) {
        const { k } = this;
        this.ring(at, REBIRTH_COLORS[0], 110, 700);
        this.emit(
            at.x,
            at.y + 40 * k,
            'cp-spark',
            30,
            {
                x: { min: -18 * k, max: 18 * k },
                lifespan: { min: 600, max: 1000 },
                speed: { min: 160 * k, max: 380 * k },
                angle: { min: -97, max: -83 },
                gravityY: -80 * k,
                scale: { start: 0.7 * k, end: 0 },
                alpha: { start: 1, end: 0 },
                tint: [...REBIRTH_COLORS],
                blendMode: Phaser.BlendModes.ADD,
            },
            1000,
        );
    }
}

/** Closes a canvas's WebGL context, when it has one, and takes the canvas out of the page. */
const closeCanvas = (canvas: HTMLCanvasElement, gl: WebGLRenderingContext | null) => {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
};

/**
 * Starts a battle's stage inside `host`, sized to it, with `pets` on it, rigged by `kit` where it
 * can dress them. Resolves to null where it cannot start (no WebGL), and the page then plays the
 * fight with its own pictures. `onLost` is called if the browser later takes the stage's WebGL
 * context away, after which the stage draws nothing and should be destroyed.
 */
export async function createBattleStage(
    host: HTMLElement,
    pets: readonly StagePet[],
    kit?: RigKit,
    onLost?: () => void,
): Promise<BattleStage | null> {
    const k = Math.min(globalThis.devicePixelRatio || 1, 2);
    const loads = pets.map((pet) => loadPainting(pet.art));
    const tokens = await Promise.all(
        pets.map(async (pet, index) => {
            const painting = await loads[index].now;
            return {
                key: pet.key,
                team: pet.team,
                canvas: drawToken(painting, pet.emoji, RIM[pet.team]),
                pet: { ...pet, painting },
            };
        }),
    );
    const scene = new StageScene(k, tokens, kit);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = new Promise<boolean>((resolve) => {
        scene.onReady = () => resolve(true);
        timer = setTimeout(() => resolve(false), START_TIMEOUT_MS);
    });
    const size = () => ({ width: Math.max(1, Math.round(host.clientWidth * k)), height: Math.max(1, Math.round(host.clientHeight * k)) });

    // The canvas is made here and handed to Phaser, so a game that fails part of the way through
    // starting still leaves something to close.
    const canvas = document.createElement('canvas');
    let ended = false;
    // A context the browser takes back (too many open, a driver reset) leaves the canvas drawing
    // nothing while the page keeps its own pictures hidden, so the page is told and draws them.
    const lost = () => {
        if (!ended) onLost?.();
    };
    canvas.addEventListener('webglcontextlost', lost);

    let game: Phaser.Game;
    try {
        game = new Phaser.Game({
            type: Phaser.WEBGL,
            canvas,
            parent: host,
            transparent: true,
            banner: false,
            autoFocus: false,
            // Every device is switched off by name: Phaser reads each switch on its own and takes
            // a missing one as on, so `input: false` would leave the keyboard and mouse listening.
            input: { keyboard: false, mouse: false, touch: false, gamepad: false, windowEvents: false },
            audio: { noAudio: true },
            ...(kit?.plugin ? { plugins: { scene: [kit.plugin] } } : {}),
            scale: { mode: Phaser.Scale.NONE, ...size(), zoom: 1 / k },
            scene,
        });
    } catch {
        clearTimeout(timer);
        ended = true;
        // Phaser may have opened a context on the canvas before it gave up, and asking for the
        // same kind again hands that one back, to be closed.
        closeCanvas(canvas, canvas.getContext('webgl'));
        return null;
    }
    const wake = () => scene.wake();
    /**
     * Brings the game down and closes its WebGL context. Phaser lets go of the context without
     * closing it, and a browser keeps only about sixteen open, force-closing the oldest when
     * another opens, so with a stage started on every replay the old ones count until they are
     * garbage collected. Measured: twenty stages started and ended beside a live one cost that
     * live one its context, and its pets vanished. Closed here, they cost nothing.
     *
     * Phaser destroys a game between frames, so a game whose loop never started (its start timed
     * out) would only be marked for it, keeping its canvas and context for good. That one is
     * closed here and now; it stays marked as well, so if its loop does start late it ends itself
     * on its first frame.
     */
    const shutDown = () => {
        if (ended) return;
        ended = true;
        canvas.removeEventListener('webglcontextlost', lost);
        game.events.off(Phaser.Core.Events.VISIBLE, wake);
        const { renderer } = game;
        const gl = renderer && 'gl' in renderer ? renderer.gl : null;
        if (game.isRunning) {
            if (gl) game.events.once(Phaser.Core.Events.DESTROY, () => gl.getExtension('WEBGL_lose_context')?.loseContext());
            game.destroy(true);
            return;
        }
        game.destroy(true);
        closeCanvas(canvas, gl);
    };

    const ok = await started;
    clearTimeout(timer);
    if (!ok) {
        shutDown();
        return null;
    }
    game.events.on(Phaser.Core.Events.VISIBLE, wake);
    // A painting still being painted when the stage started (a pet whose picture the art service
    // had not made yet) is swapped in for its emoji when it comes.
    pets.forEach((pet, index) => {
        void loads[index].later.then((painting) => {
            if (painting && !ended) scene.repaint(index, drawToken(painting, pet.emoji, RIM[pet.team]));
        });
    });

    return {
        place(spots) {
            const { width, height } = size();
            if (game.scale.width !== width || game.scale.height !== height) {
                game.scale.resize(width, height);
                scene.cameras.main.setSize(width, height);
            }
            scene.place(spots);
        },
        strike(attacker, victim, show) {
            scene.strike(attacker, victim, show);
        },
        setDown(key, down, delayMs) {
            scene.setDown(key, down, delayMs);
        },
        setCheer(key, cheering, delayMs) {
            scene.setCheer(key, cheering, delayMs);
        },
        destroy() {
            shutDown();
        },
    };
}
