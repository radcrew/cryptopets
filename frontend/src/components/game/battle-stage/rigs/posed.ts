// Preset pets on the stage (docs/plan-sky-islands.md, On the stage): a pet whose species has a pose
// sheet is drawn from it, each pose a living painting (`animate` in painted.ts), all at the idle
// pose's scale and lined up on the sheet's shared frame, so the pet keeps its size and its feet as
// it changes pose. A strike swaps in its attack pose and a blow its hurt one, for a moment. The end
// of a fight is its own (PetRig.mood): the loser sits and cries, with stars circling its head and
// tears falling, and sobs now and then; the winner bounces for joy, sparkles flying from each
// landing. A pet with no pose sheet falls back to the kit it is given (its own painting).
// Phaser's types only, as painted.ts does: importing Phaser itself here would load it with the kit,
// outside the stage's own chunk, and probe the browser's WebGL as it loads.
import type Phaser from 'phaser';

import { poseSheetFor, type Pose, type PoseSheet } from '../../pose-sheets';
import type { PetRig, RigClip, RigKit } from '../stage';
import { animate, PAD } from './painted';

/** The pose a clip shows, and for how long before the pet goes back to standing (0: it stays). */
const CLIP_POSE: Record<RigClip, { pose: Pose; ms: number }> = {
    idle: { pose: 'idle', ms: 0 },
    attack: { pose: 'attack', ms: 420 },
    cast: { pose: 'attack', ms: 460 },
    hurt: { pose: 'hurt', ms: 320 },
    ko: { pose: 'defeated', ms: 0 },
    victory: { pose: 'victory', ms: 0 },
};

/** How tall the idle pose stands for each pixel of the token it stands in for, as a painting does. */
const FIT_TALL = 1.35;

/** The poses a fight shows: the sheet's other moods (happy, asleep, in love) are for the islands
 *  and the pet's card, so the stage neither loads nor cuts them. */
const STAGE_POSES: readonly Pose[] = ['idle', 'attack', 'hurt', 'defeated', 'victory'];

const textureKey = (species: string, pose: Pose) => `pose-${species}-${pose}`;

/** The pet's outline in its picture (everything at least half opaque), or null if empty. */
type Bounds = { x0: number; y0: number; x1: number; y1: number };

/**
 * A pose picture as the living painting takes it: the pet alone, with PAD round it, its soft edge
 * kept as painted (the pose sheets are keyed with soft edges, so nothing is cut or hardened here).
 */
const cutPose = (picture: HTMLImageElement): { cut: HTMLCanvasElement; bounds: Bounds } | null => {
    const w = picture.naturalWidth || picture.width;
    const h = picture.naturalHeight || picture.height;
    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const g = work.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(picture, 0, 0);
    let data: Uint8ClampedArray;
    try {
        data = g.getImageData(0, 0, w, h).data;
    } catch {
        return null;
    }
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3]! < 128) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
    }
    if (x1 < 0) return null;
    const cut = document.createElement('canvas');
    cut.width = x1 - x0 + 1 + PAD * 2;
    cut.height = y1 - y0 + 1 + PAD * 2;
    cut.getContext('2d')?.drawImage(work, x0 - PAD, y0 - PAD, cut.width, cut.height, 0, 0, cut.width, cut.height);
    return { cut, bounds: { x0, y0, x1, y1 } };
};

/** A five-pointed star and a tear drop, for the crying pet. */
const paintStar = () => {
    const c = document.createElement('canvas');
    c.width = 72;
    c.height = 72;
    const g = c.getContext('2d');
    if (!g) return c;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 12 : 28;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        g.lineTo(36 + Math.cos(a) * r, 36 + Math.sin(a) * r);
    }
    g.closePath();
    g.shadowColor = 'rgba(255, 196, 60, 0.95)';
    g.shadowBlur = 9;
    const fill = g.createLinearGradient(0, 8, 0, 64);
    fill.addColorStop(0, '#fff7b8');
    fill.addColorStop(0.5, '#ffd23f');
    fill.addColorStop(1, '#ff9a1a');
    g.fillStyle = fill;
    g.fill();
    g.shadowBlur = 0;
    g.lineJoin = 'round';
    g.lineWidth = 3;
    g.strokeStyle = '#c0660a';
    g.stroke();
    return c;
};

const paintTear = () => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 46;
    const g = c.getContext('2d');
    if (!g) return c;
    g.beginPath();
    g.moveTo(16, 3);
    g.bezierCurveTo(21, 15, 29, 22, 29, 31);
    g.arc(16, 31, 13, 0, Math.PI, false);
    g.bezierCurveTo(3, 22, 11, 15, 16, 3);
    g.closePath();
    const fill = g.createLinearGradient(0, 3, 0, 44);
    fill.addColorStop(0, '#effdff');
    fill.addColorStop(0.45, '#8fdcff');
    fill.addColorStop(1, '#3d9ff0');
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#2a7fd0';
    g.stroke();
    return c;
};

type Layer = { rig: PetRig; view: Phaser.GameObjects.Container; bounds: Bounds };

/** A pet drawn from its species' pose sheet. */
const posedRig = (scene: Phaser.Scene, key: string, species: string, sheet: PoseSheet): PetRig | null => {
    const layers = new Map<Pose, Layer>();
    for (const pose of STAGE_POSES) {
        const texture = scene.textures.exists(textureKey(species, pose)) ? scene.textures.get(textureKey(species, pose)) : null;
        const picture = texture?.getSourceImage() as HTMLImageElement | undefined;
        const made = picture ? cutPose(picture) : null;
        if (!made) continue;
        const rig = animate(scene, `${key}-${pose}`, made.cut);
        layers.set(pose, { rig, view: rig.view as Phaser.GameObjects.Container, bounds: made.bounds });
    }
    const idle = layers.get('idle');
    if (!idle) {
        for (const layer of layers.values()) layer.view.destroy();
        return null;
    }
    if (!scene.textures.exists('pose-star')) scene.textures.addCanvas('pose-star', paintStar());
    if (!scene.textures.exists('pose-tear')) scene.textures.addCanvas('pose-tear', paintTear());

    const view = scene.add.container(0, 0, [...layers.values()].map((l) => l.view));
    const feetX = (idle.bounds.x0 + idle.bounds.x1) / 2;
    const feetY = idle.bounds.y1;
    let scale = 1;
    let facing = 1;
    let shown: Pose = 'idle';
    let mood: 'down' | 'cheer' | null = null;
    let back: Phaser.Time.TimerEvent | null = null;
    const extras: Phaser.GameObjects.GameObject[] = [];
    let moodUpdate: ((now: number, delta: number) => void) | null = null;

    /** Stands every pose on the idle pose's feet, at its scale, facing the rival. */
    const layout = () => {
        for (const layer of layers.values()) {
            const { bounds } = layer;
            const dx = ((bounds.x0 + bounds.x1) / 2 - feetX) * scale * facing;
            const dy = (bounds.y1 - feetY) * scale;
            layer.view.setPosition(dx, dy).setScale(scale * facing, scale);
        }
    };

    const show = (pose: Pose) => {
        const target = layers.has(pose) ? pose : 'idle';
        shown = target;
        for (const [p, layer] of layers) layer.view.setVisible(p === target);
    };
    show('idle');

    const endMood = () => {
        if (moodUpdate) scene.events.off('update', moodUpdate);
        moodUpdate = null;
        for (const e of extras) e.destroy();
        extras.length = 0;
        scene.tweens.killTweensOf(view);
        view.setPosition(0, 0).setScale(1).setRotation(0);
    };

    /** Crying where it sat: stars round its head, tears from its eyes, a sob now and then. */
    const cry = () => {
        const layer = layers.get('defeated');
        if (!layer) return;
        const { bounds } = layer;
        const cx = (bounds.x0 + bounds.x1) / 2;
        // A point of the sheet's frame, in the defeated layer's own units (its feet at the origin).
        const at = (fx: number, fy: number, frame: number) => ({ x: fx * frame - cx, y: fy * frame - bounds.y1 });
        const { frame } = sheet;
        // Sizes and speeds below are for a 1024-pixel frame, as the motion test was painted.
        const u = frame / 1024;
        const ring = at(sheet.cry.halo.x, sheet.cry.halo.y, frame);
        const rx = sheet.cry.halo.rx * frame;
        const ry = sheet.cry.halo.ry * frame;
        const rope = layer.view.list[0] as Phaser.GameObjects.GameObject;
        const stars = [0, 1, 2, 3].map(() => scene.add.image(0, 0, 'pose-star'));
        layer.view.add(stars);
        extras.push(...stars);
        const tears: { img: Phaser.GameObjects.Image; vx: number; vy: number; age: number }[] = [];
        let t = 0;
        let nextTear = 0;
        let nextSob = 0.9;
        let side = 0;
        view.setScale(1.1, 0.8);
        scene.tweens.add({ targets: view, scaleX: 1, scaleY: 1, duration: 460, ease: 'Back.Out' });
        moodUpdate = (_now, delta) => {
            if (!view.active) return;
            const dt = Math.min(delta, 50) / 1000;
            t += dt;
            stars.forEach((star, i) => {
                const a = t * 3.1 + (i * Math.PI) / 2;
                const near = (Math.sin(a) + 1) / 2;
                star.setPosition(ring.x + Math.cos(a) * rx, ring.y + Math.sin(a) * ry);
                star.setScale((1.05 + 0.45 * near) * u).setAlpha(0.55 + 0.45 * near).setRotation(t * 3 + i);
                if (near < 0.5 && layer.view.getIndex(star) > layer.view.getIndex(rope)) layer.view.moveBelow(star, rope);
                else if (near >= 0.5 && layer.view.getIndex(star) < layer.view.getIndex(rope)) layer.view.moveAbove(star, rope);
            });
            nextTear -= dt;
            if (nextTear <= 0) {
                nextTear = 0.1 + Math.random() * 0.06;
                side = 1 - side;
                const eye = sheet.cry.eyes[side]!;
                const from = at(eye[0], eye[1], frame);
                const img = scene.add.image(from.x, from.y, 'pose-tear').setScale((1 + Math.random() * 0.5) * u);
                layer.view.add(img);
                extras.push(img);
                tears.push({ img, vx: (side ? 1 : -1) * (70 + Math.random() * 90) * u, vy: -(40 + Math.random() * 90) * u, age: 0 });
            }
            for (let i = tears.length - 1; i >= 0; i--) {
                const tear = tears[i]!;
                tear.age += dt;
                tear.vy += 1500 * u * dt;
                tear.img.x += tear.vx * dt;
                tear.img.y += tear.vy * dt;
                tear.img.setRotation(Math.atan2(tear.vy, tear.vx) - Math.PI / 2);
                if (tear.img.y >= -8 || tear.age > 1.2) {
                    tear.img.destroy();
                    extras.splice(extras.indexOf(tear.img), 1);
                    tears.splice(i, 1);
                }
            }
            nextSob -= dt;
            if (nextSob <= 0) {
                nextSob = 1.1 + Math.random() * 0.5;
                scene.tweens.add({ targets: view, y: -4, duration: 70, yoyo: true, repeat: 2, ease: 'Sine.InOut' });
            }
        };
        scene.events.on('update', moodUpdate);
    };

    /** Bouncing for joy: a crouch, a stretched leap, a squashed landing and sparkles, over and over. */
    const bounce = () => {
        const height = (idle.bounds.y1 - idle.bounds.y0) * scale;
        const leap = height * 0.25;
        const sparks = scene.add.particles(0, 0, 'cp-spark', {
            speed: { min: height * 0.4, max: height * 1.1 },
            angle: { min: 200, max: 340 },
            gravityY: height * 1.6,
            scale: { start: 0.45, end: 0 },
            lifespan: 650,
            blendMode: 'ADD',
            tint: [0xffd25a, 0xfff3b0, 0xffffff],
            emitting: false,
        });
        view.add(sparks);
        extras.push(sparks);
        const CYCLE = 0.92;
        let t = 0;
        let wasUp = false;
        let hop = 0;
        moodUpdate = (_now, delta) => {
            if (!view.active) return;
            t += Math.min(delta, 50) / 1000;
            const p = t % CYCLE;
            let lift = 0;
            let sx = 1;
            let sy = 1;
            if (p < 0.1) {
                sy = 1 - 0.12 * (p / 0.1);
                sx = 1 + 0.08 * (p / 0.1);
            } else if (p < 0.4) {
                const q = (p - 0.1) / 0.3;
                lift = 1 - (1 - q) * (1 - q);
                sy = 1.09 - 0.07 * q;
                sx = 0.95 + 0.04 * q;
            } else if (p < 0.64) {
                const q = (p - 0.4) / 0.24;
                lift = 1 - q * q;
                sy = 1.02 + 0.05 * q;
                sx = 0.99 - 0.03 * q;
            } else if (p < 0.78) {
                const q = Math.sin(((p - 0.64) / 0.14) * Math.PI);
                sy = 1 - 0.14 * q;
                sx = 1 + 0.1 * q;
            }
            const up = lift > 0;
            if (wasUp && !up) {
                hop++;
                sparks.explode(10);
            }
            wasUp = up;
            view.setPosition(0, -lift * leap).setScale(sx, sy);
            view.setRotation(hop % 2 ? Math.sin(lift * Math.PI) * 0.09 * facing : 0);
        };
        scene.events.on('update', moodUpdate);
    };

    return {
        view,
        fit(size, team) {
            scale = (size * FIT_TALL) / Math.max(1, idle.bounds.y1 - idle.bounds.y0);
            // Pose sheets face left, which suits the rival; your own pet is mirrored to face it.
            facing = team === 0 ? -1 : 1;
            layout();
        },
        play(clip) {
            if (mood) return;
            back?.remove();
            back = null;
            const { pose, ms } = CLIP_POSE[clip];
            show(pose);
            layers.get(shown)?.rig.play(clip);
            if (ms > 0) {
                back = scene.time.delayedCall(ms, () => {
                    if (mood) return;
                    show('idle');
                    layers.get('idle')?.rig.play('idle');
                });
            }
        },
        tint(colour) {
            for (const layer of layers.values()) layer.rig.tint(colour);
        },
        soul() {
            return idle.rig.soul?.() ?? scene.add.image(0, 0, `${key}-idle`);
        },
        mood(next) {
            if (next === mood) return true;
            back?.remove();
            back = null;
            endMood();
            mood = next;
            if (next === 'down') {
                show('defeated');
                cry();
            } else if (next === 'cheer') {
                show('victory');
                bounce();
            } else {
                show('idle');
            }
            layers.get(shown)?.rig.play('idle');
            return true;
        },
    };
};

/**
 * The stage's kit for preset pets: a pet whose species has a pose sheet is drawn from it, and any
 * other is left to `fallback` (each pet's own painting). Only the sheets of species on the stage
 * are loaded.
 */
export function createPosedRigKit(fallback?: RigKit): RigKit {
    const sheets = new Map<string, PoseSheet>();
    return {
        plugin: fallback?.plugin,
        preload(scene, pets) {
            fallback?.preload(scene, pets);
            for (const pet of pets) {
                const found = poseSheetFor(pet.traits);
                if (!found || sheets.has(found.species)) continue;
                sheets.set(found.species, found.sheet);
                for (const pose of STAGE_POSES) scene.load.image(textureKey(found.species, pose), found.sheet.poses[pose]);
            }
        },
        make(scene, pet) {
            const found = poseSheetFor(pet.traits);
            const rig = found ? posedRig(scene, `posed-${pet.key}`, found.species, found.sheet) : null;
            return rig ?? fallback?.make(scene, pet) ?? null;
        },
    };
}
