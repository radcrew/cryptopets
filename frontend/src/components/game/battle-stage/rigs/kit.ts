// Rigged pets drawn in code (docs/plan-pet-rigs.md): a `RigKit` for the battle stage that needs
// no artist, no editor and no licence. Each body is painted per pet from its traits, lit by its
// side's neon colour, and posed on Phaser containers, with its element's marks pulsing and its
// element's particles rising from its tail; the stage still moves, squashes and flattens the
// whole pet, and the rig animates the body inside it. Only the Sleek body (the fox) is drawn so
// far; every other pet stays its token.
import type Phaser from 'phaser';

import { WIND_UP_MS } from '../choreography';
import type { PetRig, RigClip, RigKit } from '../stage';
import { buildFox, type FoxRig } from './fox';
import { rigLook, type RigLook } from './look';

/** The body archetypes drawn so far, by index: 2 is Sleek, the fox. */
export const DRAWN_BODIES: ReadonlySet<number> = new Set([2]);

/** The fox's height in rig units, ear tip to paw. */
const HEIGHT = 186;

/** Each side's neon, the colours the page and the tokens give each side: your side's cyan, the
 *  rival's magenta. It lights the rim of a rig, as if from the arena behind it. */
const RIM_LIGHT = ['#7dd6ff', '#ff7bcb'] as const;

const tintOf = (hex: string) => Number.parseInt(hex.slice(1), 16);

/** The element's particles, drifting from the tail tip: embers, bubbles, sparks, leaves, smoke
 *  or stardust. In rig units, and only ever a few at a time. */
const particlesOf = (look: RigLook): [string, Phaser.Types.GameObjects.Particles.ParticleEmitterConfig] => {
    const tint = [tintOf(look.palette.glow), tintOf(look.palette.accent)];
    const rise = { min: -125, max: -55 };
    switch (look.element) {
        case 0:
            return ['cp-spark', { speed: { min: 8, max: 26 }, angle: rise, gravityY: -14, lifespan: { min: 600, max: 1000 }, scale: { start: 0.34, end: 0 }, alpha: { start: 1, end: 0 }, frequency: 140, tint, blendMode: 'ADD' }];
        case 1:
            return ['cp-spark', { speed: { min: 6, max: 16 }, angle: rise, lifespan: { min: 900, max: 1400 }, scale: { start: 0.14, end: 0.32 }, alpha: { start: 0.85, end: 0 }, frequency: 300, tint, blendMode: 'ADD' }];
        case 2:
            return ['cp-spark', { speed: { min: 30, max: 70 }, angle: { min: 0, max: 360 }, lifespan: { min: 180, max: 340 }, scale: { start: 0.28, end: 0 }, alpha: { start: 1, end: 0 }, frequency: 240, tint, blendMode: 'ADD' }];
        case 3:
            return ['cp-shard', { speed: { min: 10, max: 24 }, angle: { min: -160, max: -40 }, gravityY: 22, rotate: { min: 0, max: 360 }, lifespan: { min: 1100, max: 1500 }, scale: { start: 0.42, end: 0.2 }, alpha: { start: 0.95, end: 0 }, frequency: 420, tint }];
        case 4:
            return ['cp-spark', { speed: { min: 5, max: 12 }, angle: rise, lifespan: { min: 1300, max: 1800 }, scale: { start: 0.35, end: 0.75 }, alpha: { start: 0.4, end: 0 }, frequency: 260, tint }];
        default:
            return ['cp-spark', { speed: { min: 4, max: 14 }, angle: { min: 0, max: 360 }, lifespan: { min: 900, max: 1300 }, scale: { start: 0.24, end: 0 }, alpha: { start: 1, end: 0 }, frequency: 200, tint: [...tint, 0xffffff], blendMode: 'ADD' }];
    }
};

type Rest = { x: number; y: number };

/** Gives a fox its moods: idle breathing, blinks and twitches, glowing marks that pulse,
 *  its element's particles, and a pose for each clip. */
const animate = (scene: Phaser.Scene, fox: FoxRig, look: RigLook): PetRig => {
    const bones = Object.values(fox.bones);
    const rest = new Map<Phaser.GameObjects.Container, Rest>(bones.map((b) => [b, { x: b.x, y: b.y }]));
    const { body, head, tail, eyes, nearEar, farEar, nearFront, farFront } = fox.bones;
    let mood: RigClip | null = null;
    let timers: Phaser.Time.TimerEvent[] = [];

    // The marks' slow pulse and the tail's particles run whatever the pose, and dim and stop
    // only when the pet is out of the fight.
    const pulse = scene.tweens.add({ targets: fox.glows, alpha: { from: 0.55, to: 1 }, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    const [texture, config] = particlesOf(look);
    const motes = scene.add.particles(fox.tailTip.x, fox.tailTip.y, texture, config);
    tail.add(motes);
    const frequency = config.frequency ?? 200;

    const settle = () => {
        scene.tweens.killTweensOf(bones);
        for (const t of timers) t.remove();
        timers = [];
        for (const b of bones) {
            const r = rest.get(b)!;
            b.setPosition(r.x, r.y).setAngle(0).setScale(1);
        }
    };
    // A timer leaves the list as it fires, so an idle that blinks for minutes keeps only the next
    // blink and twitch in it rather than every one so far.
    const after = (ms: number, then: () => void) => {
        const timer = scene.time.delayedCall(ms, () => {
            timers = timers.filter((t) => t !== timer);
            then();
        });
        timers.push(timer);
    };
    const loop = (targets: object | object[], props: Record<string, unknown>, duration: number, ease = 'Sine.InOut') =>
        scene.tweens.add({ targets, ...props, duration, yoyo: true, repeat: -1, ease });

    // A blink every few seconds, and now and then an ear twitch, while idling.
    const blink = () =>
        after(2200 + Math.random() * 2800, () => {
            scene.tweens.add({ targets: eyes, scaleY: 0.12, duration: 70, yoyo: true });
            blink();
        });
    const twitch = () =>
        after(3000 + Math.random() * 4000, () => {
            scene.tweens.add({ targets: Math.random() < 0.5 ? nearEar : farEar, angle: -14, duration: 90, yoyo: true, repeat: 1 });
            twitch();
        });

    const idle = () => {
        fox.setEyes('open');
        fox.setMouth(false);
        loop(body, { scaleY: 1.035, scaleX: 0.99 }, 900);
        loop(head, { y: rest.get(head)!.y - 1.8 }, 900);
        loop(tail, { angle: { from: -5, to: 9 } }, 1300);
        blink();
        twitch();
    };

    const poses: Record<RigClip, () => void> = {
        idle,
        attack: () => {
            // A crouch, then a snap forward with a forepaw swipe as the blow lands.
            fox.setMouth(true);
            scene.tweens.add({ targets: head, angle: -8, duration: WIND_UP_MS, ease: 'Quad.Out' });
            scene.tweens.add({ targets: head, angle: 10, x: rest.get(head)!.x + 5, delay: WIND_UP_MS, duration: 150, ease: 'Cubic.In' });
            scene.tweens.add({ targets: nearFront, angle: -38, delay: WIND_UP_MS, duration: 150, ease: 'Cubic.In' });
            scene.tweens.add({ targets: [nearEar, farEar], angle: -18, duration: 120 });
            scene.tweens.add({ targets: tail, angle: 20, duration: 220, ease: 'Quad.Out' });
            after(560, () => mood === 'attack' && play('idle'));
        },
        cast: () => {
            // Rears up with its forepaws raised, eyes wide, as the spell goes.
            fox.setMouth(true);
            scene.tweens.add({ targets: body, angle: -9, duration: 150, ease: 'Quad.Out' });
            scene.tweens.add({ targets: [nearFront, farFront], angle: -42, duration: 170, ease: 'Back.Out' });
            scene.tweens.add({ targets: head, angle: -12, y: rest.get(head)!.y - 7, duration: 170, ease: 'Quad.Out' });
            scene.tweens.add({ targets: tail, angle: -16, duration: 200, ease: 'Quad.Out' });
            after(560, () => mood === 'cast' && play('idle'));
        },
        hurt: () => {
            // Eyes squeezed shut, ears pinned, head thrown back.
            fox.setEyes('closed');
            fox.setMouth(true);
            scene.tweens.add({ targets: [nearEar, farEar], angle: -30, duration: 80 });
            scene.tweens.add({ targets: head, angle: -14, duration: 90, ease: 'Quad.Out' });
            scene.tweens.add({ targets: tail, angle: 24, duration: 120 });
            after(380, () => mood === 'hurt' && play('idle'));
        },
        ko: () => {
            fox.setEyes('out');
            fox.setMouth(true);
            nearEar.setAngle(-32);
            farEar.setAngle(-28);
            tail.setAngle(30);
        },
        victory: () => {
            // Happy eyes, a grin and a wagging tail.
            fox.setEyes('happy');
            fox.setMouth(true);
            loop(tail, { angle: { from: -16, to: 16 } }, 150, 'Sine.InOut');
            loop(head, { angle: { from: -4, to: 5 } }, 300);
            loop([nearEar, farEar], { angle: { from: 0, to: 8 } }, 300);
        },
    };

    const play = (clip: RigClip) => {
        // A standing mood (idle, out, cheering) is not restarted by asking for it again.
        if (clip === mood && (clip === 'idle' || clip === 'ko' || clip === 'victory')) return;
        mood = clip;
        settle();
        poses[clip]();
        if (clip === 'ko') {
            pulse.pause();
            for (const glow of fox.glows) glow.setAlpha(0.15);
            motes.stop();
        } else {
            if (pulse.isPaused()) pulse.resume();
            if (!motes.emitting) motes.start();
            motes.setFrequency(clip === 'victory' ? frequency / 2.5 : frequency);
        }
    };

    return {
        view: fox.view,
        fit(size, team) {
            const scale = (size * 1.3) / HEIGHT;
            fox.view.setScale(team === 0 ? scale : -scale, scale);
        },
        play,
        tint(colour) {
            for (const image of fox.images) {
                if (colour === null) image.clearTint();
                else image.setTint(colour);
            }
        },
    };
};

/**
 * The kit. `everyPet` draws every pet as a fox, for looking at the drawing on any battle while
 * only the fox exists; otherwise a pet whose body is not drawn yet stays its token.
 */
export function createCodeRigKit({ everyPet = false }: { everyPet?: boolean } = {}): RigKit {
    return {
        preload() {},
        make(scene, pet) {
            if (!pet.traits || (!everyPet && !DRAWN_BODIES.has(pet.traits.body))) return null;
            const look = rigLook(pet.traits);
            return animate(scene, buildFox(scene, pet.key, look, RIM_LIGHT[pet.team]), look);
        },
    };
}
