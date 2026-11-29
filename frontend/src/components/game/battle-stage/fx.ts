// The battle's effects layer, drawn by PixiJS on a transparent canvas over the arena: sparks,
// shards and shockwaves where a blow lands, motes rising from a heal, Fury's flare and
// Rebirth's pillar. This module is only ever imported dynamically, so PixiJS sits in a chunk
// of its own that only a battle loads. The pets themselves stay in the page as they are; only
// what flies off them is drawn here.
import { Application, Container, Graphics, Sprite, type Texture } from 'pixi.js';

import { FURY_COLORS, HEAL_COLOR, REBIRTH_COLORS, type StrikeShow } from './choreography';

export type Point = { x: number; y: number };

export interface BattleFx {
    /** A blow landing at a point: a burst of sparks or shards and a shockwave. */
    burst(at: Point, show: StrikeShow): void;
    /** A heal: green motes drifting up. */
    rise(at: Point): void;
    /** Fury flaring on the attacker. */
    flare(at: Point): void;
    /** Rebirth holding a killing blow: a column of gold. */
    pillar(at: Point): void;
    destroy(): void;
}

type Particle = {
    sprite: Sprite;
    vx: number;
    vy: number;
    /** Pixels per second squared; negative floats upward. */
    gravity: number;
    life: number;
    maxLife: number;
    spin: number;
    size: number;
};

type Ring = { g: Graphics; life: number; maxLife: number; from: number; to: number; color: number; width: number };

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/**
 * Starts the effects layer inside `host`, sized to it. Resolves to null where WebGL is not
 * available: the fight still plays, just without the effects.
 */
export async function createBattleFx(host: HTMLElement): Promise<BattleFx | null> {
    const app = new Application();
    try {
        await app.init({
            backgroundAlpha: 0,
            resizeTo: host,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(globalThis.devicePixelRatio || 1, 2),
            preference: 'webgl',
            autoStart: false,
        });
    } catch {
        return null;
    }
    host.appendChild(app.canvas);

    // Two shapes, drawn once and stamped many times: a soft glowing dot and a sharp shard.
    const glow = new Graphics();
    for (let i = 0; i < 5; i++) glow.circle(0, 0, 9 - i * 1.7).fill({ color: 0xffffff, alpha: 0.16 + i * 0.18 });
    const spark: Texture = app.renderer.generateTexture(glow);
    const shard: Texture = app.renderer.generateTexture(new Graphics().poly([0, -7, 2.2, 0, 0, 7, -2.2, 0]).fill(0xffffff));
    glow.destroy();

    const layer = new Container();
    app.stage.addChild(layer);
    const particles: Particle[] = [];
    const rings: Ring[] = [];

    // The ticker only runs while something is in flight, so an idle arena costs nothing.
    app.ticker.add((ticker) => {
        const dt = ticker.deltaMS / 1000;
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life -= dt;
            if (p.life <= 0) {
                p.sprite.destroy();
                particles.splice(i, 1);
                continue;
            }
            p.vy += p.gravity * dt;
            p.sprite.x += p.vx * dt;
            p.sprite.y += p.vy * dt;
            p.sprite.rotation += p.spin * dt;
            const left = p.life / p.maxLife;
            p.sprite.alpha = Math.min(1, left * 1.6);
            p.sprite.scale.set(p.size * (0.4 + 0.6 * left));
        }
        for (let i = rings.length - 1; i >= 0; i--) {
            const r = rings[i];
            r.life -= dt;
            if (r.life <= 0) {
                r.g.destroy();
                rings.splice(i, 1);
                continue;
            }
            const t = 1 - r.life / r.maxLife;
            const radius = r.from + (r.to - r.from) * (1 - (1 - t) ** 3);
            r.g.clear().circle(0, 0, radius).stroke({ width: r.width * (1 - t) + 0.5, color: r.color, alpha: 1 - t });
        }
        if (particles.length === 0 && rings.length === 0) {
            app.render();
            app.ticker.stop();
        }
    });

    const wake = () => {
        if (!app.ticker.started) app.ticker.start();
    };

    const emit = (
        at: Point,
        texture: Texture,
        color: number,
        speed: number,
        angle: number,
        life: number,
        gravity: number,
        size: number,
    ) => {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.tint = color;
        sprite.blendMode = 'add';
        sprite.position.set(at.x, at.y);
        sprite.rotation = angle + Math.PI / 2;
        layer.addChild(sprite);
        particles.push({
            sprite,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            gravity,
            life,
            maxLife: life,
            spin: (Math.random() - 0.5) * 6,
            size,
        });
    };

    const ring = (at: Point, color: number, to: number, life: number, width: number) => {
        const g = new Graphics();
        g.position.set(at.x, at.y);
        g.blendMode = 'add';
        layer.addChild(g);
        rings.push({ g, life, maxLife: life, from: 6, to, color, width });
    };

    return {
        burst(at, show) {
            const hard = show.shake > 0;
            for (let i = 0; i < show.sparks; i++) {
                const physical = show.style === 'physical';
                emit(
                    at,
                    physical && i % 3 === 0 ? shard : spark,
                    pick(show.palette),
                    (show.landed ? 140 : 40) + Math.random() * (hard ? 380 : 240),
                    Math.random() * Math.PI * 2,
                    0.3 + Math.random() * (hard ? 0.45 : 0.3),
                    // Shards fall like struck metal; a spell's motes hang and drift.
                    physical ? 520 : -60,
                    show.landed ? 0.6 + Math.random() * 0.7 : 0.5,
                );
            }
            if (show.landed) {
                ring(at, show.palette[0], hard ? 96 : 58, hard ? 0.45 : 0.32, hard ? 7 : 4);
                // A spell leaves a second, slower ring, like a rune widening.
                if (show.style === 'magic') ring(at, show.palette[1], hard ? 70 : 44, 0.55, 3);
            }
            wake();
        },
        rise(at) {
            for (let i = 0; i < 14; i++) {
                emit(
                    { x: at.x + (Math.random() - 0.5) * 50, y: at.y + Math.random() * 20 },
                    spark,
                    HEAL_COLOR,
                    40 + Math.random() * 50,
                    -Math.PI / 2 + (Math.random() - 0.5) * 0.6,
                    0.7 + Math.random() * 0.4,
                    -40,
                    0.5 + Math.random() * 0.4,
                );
            }
            wake();
        },
        flare(at) {
            ring(at, FURY_COLORS[0], 70, 0.5, 6);
            for (let i = 0; i < 16; i++) {
                emit(at, spark, pick(FURY_COLORS), 90 + Math.random() * 90, (i / 16) * Math.PI * 2, 0.45, 0, 0.7);
            }
            wake();
        },
        pillar(at) {
            ring(at, REBIRTH_COLORS[0], 110, 0.7, 8);
            for (let i = 0; i < 30; i++) {
                emit(
                    { x: at.x + (Math.random() - 0.5) * 36, y: at.y + 40 - Math.random() * 20 },
                    spark,
                    pick(REBIRTH_COLORS),
                    160 + Math.random() * 220,
                    -Math.PI / 2 + (Math.random() - 0.5) * 0.25,
                    0.6 + Math.random() * 0.4,
                    -80,
                    0.6 + Math.random() * 0.6,
                );
            }
            wake();
        },
        destroy() {
            app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true });
        },
    };
}
