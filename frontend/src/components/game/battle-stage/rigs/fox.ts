// The Sleek body (a slender fox-like creature with a long plush tail), drawn in code and rigged on
// Phaser containers (docs/plan-pet-rigs.md). Each part is painted per pet from its look and lit
// like the arena around it: a shaded fill, fur strokes, soft shadow where parts meet, a highlight,
// and a rim of neon light in its side's colour along its back edge. Its element's marks glow on
// layers of their own, so they can pulse. Rig units: the pet faces right, its feet are at the
// origin, up is negative y, and it stands about 180 units tall.
import type Phaser from 'phaser';

import type { RigLook } from './look';

/** Texture pixels per rig unit: sharp up to about 3 CSS pixels per unit on a dense screen. */
const S = 3;
const OUTLINE = '#1a1030';
const LINE = 2.2;
const NIGHT = '#120c26';

type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
type Ctx = CanvasRenderingContext2D;

/** The eye states a rig swaps between. */
export type EyeState = 'open' | 'closed' | 'happy' | 'out';

export type FoxRig = {
    view: Phaser.GameObjects.Container;
    bones: {
        tail: Phaser.GameObjects.Container;
        body: Phaser.GameObjects.Container;
        head: Phaser.GameObjects.Container;
        eyes: Phaser.GameObjects.Container;
        nearEar: Phaser.GameObjects.Container;
        farEar: Phaser.GameObjects.Container;
        nearFront: Phaser.GameObjects.Container;
        farFront: Phaser.GameObjects.Container;
        nearBack: Phaser.GameObjects.Container;
        farBack: Phaser.GameObjects.Container;
    };
    /** Every drawn part, for tinting. */
    images: Phaser.GameObjects.Image[];
    /** The element's glowing marks, which pulse. */
    glows: Phaser.GameObjects.Image[];
    /** The tail's tip, in the tail bone's own coordinates: where its particles rise from. */
    tailTip: Point;
    setEyes(state: EyeState): void;
    setMouth(open: boolean): void;
};

// Colour helpers, on #rrggbb strings.
const rgb = (c: string) => {
    const n = Number.parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};
const mix = (a: string, b: string, t: number) => {
    const [r1, g1, b1] = rgb(a);
    const [r2, g2, b2] = rgb(b);
    const m = (x: number, y: number) => Math.round(x + (y - x) * t);
    return `rgb(${m(r1, r2)}, ${m(g1, g2)}, ${m(b1, b2)})`;
};
const fade = (c: string, a: number) => {
    const [r, g, b] = rgb(c);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** A small seeded random source, so a pet's fur is placed the same way every time. */
const randomFrom = (seed: number) => {
    let s = seed >>> 0 || 1;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

/** Paints one part, in rig units, onto a canvas covering `box`, and adds it as a texture. */
const paint = (scene: Phaser.Scene, key: string, box: Box, draw: (g: Ctx) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(box.w * S);
    canvas.height = Math.ceil(box.h * S);
    const g = canvas.getContext('2d');
    if (g) {
        g.scale(S, S);
        g.translate(-box.x, -box.y);
        g.lineJoin = 'round';
        g.lineCap = 'round';
        draw(g);
    }
    scene.textures.addCanvas(key, canvas);
};

const ellipse = (g: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
};

/** Continues the current path through a row of points as soft fur tufts. */
const tufts = (g: Ctx, points: readonly (readonly [number, number])[]) => {
    for (let i = 0; i < points.length - 1; i++) {
        const [x, y] = points[i]!;
        const [nx, ny] = points[i + 1]!;
        g.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    const [lx, ly] = points[points.length - 1]!;
    g.lineTo(lx, ly);
};

type PartStyle = {
    box: Box;
    base: string;
    /** The neon rim's colour: the side's. */
    rim: string;
    /** Where the highlight falls. */
    light: Point;
    fur?: { count: number; angle: number; length: number };
    random: () => number;
    /** How strongly the neon rim lights this part; a limb takes less, so it stays part of the body. */
    rimAlpha?: number;
    /** Fades the outline out toward the part's top, where a limb joins the body. */
    openTop?: boolean;
};

/**
 * Renders a part: a neon halo, a shaded fill, whatever `inside` adds (pattern, lighter fur,
 * markings), fur strokes, a highlight, soft shadow along its edges, a rim of light along its back
 * edge, and a fine outline.
 */
const renderPart = (g: Ctx, path: () => void, style: PartStyle, inside?: () => void) => {
    const { box, base, rim, light } = style;
    const strength = style.rimAlpha ?? 1;
    g.save();
    path();
    g.shadowColor = fade(rim, 0.75 * strength);
    g.shadowBlur = 10;
    g.fillStyle = base;
    g.fill();
    g.restore();

    g.save();
    path();
    g.clip();
    const fill = g.createLinearGradient(0, box.y, 0, box.y + box.h);
    fill.addColorStop(0, mix(base, '#ffffff', 0.16));
    fill.addColorStop(0.5, base);
    fill.addColorStop(1, mix(base, NIGHT, 0.45));
    g.fillStyle = fill;
    g.fillRect(box.x, box.y, box.w, box.h);
    inside?.();
    if (style.fur) {
        const { count, angle, length } = style.fur;
        for (let i = 0; i < count; i++) {
            const x = box.x + style.random() * box.w;
            const y = box.y + style.random() * box.h;
            const a = angle + (style.random() - 0.5) * 0.7;
            const l = length * (0.6 + style.random() * 0.6);
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 1, y + Math.sin(a) * l * 0.5 - 1, x + Math.cos(a) * l, y + Math.sin(a) * l);
            g.strokeStyle = i % 2 ? 'rgba(255, 255, 255, 0.16)' : fade(NIGHT, 0.16);
            g.lineWidth = 1.1;
            g.stroke();
        }
    }
    const shine = g.createRadialGradient(light.x, light.y, 0, light.x, light.y, Math.max(box.w, box.h) * 0.45);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = shine;
    g.fillRect(box.x, box.y, box.w, box.h);
    // Soft shadow inside every edge, so the part reads as round.
    path();
    g.strokeStyle = fade(NIGHT, 0.32);
    g.shadowColor = fade(NIGHT, 0.6);
    g.shadowBlur = 8;
    g.lineWidth = 9;
    g.stroke();
    // The neon rim, on the back and top edges: light from the arena behind the pet, a broad
    // glow with a bright line at its edge.
    const rimFade = g.createLinearGradient(box.x, box.y, box.x + box.w * 0.6, box.y + box.h * 0.9);
    rimFade.addColorStop(0, fade(rim, strength));
    rimFade.addColorStop(0.55, fade(rim, 0.55 * strength));
    rimFade.addColorStop(1, fade(rim, 0));
    path();
    g.strokeStyle = rimFade;
    g.shadowColor = rim;
    g.shadowBlur = 10;
    g.lineWidth = 7;
    g.stroke();
    path();
    g.shadowBlur = 0;
    g.lineWidth = 2.2;
    g.strokeStyle = rimFade;
    g.globalCompositeOperation = 'lighter';
    g.stroke();
    g.restore();

    path();
    g.strokeStyle = OUTLINE;
    g.lineWidth = LINE;
    g.stroke();
    if (style.openTop) {
        // A limb dissolves into the body above it: its top fades out, so no edge shows there.
        const mask = g.createLinearGradient(0, box.y + box.h * 0.1, 0, box.y + box.h * 0.28);
        mask.addColorStop(0, 'rgba(0, 0, 0, 0)');
        mask.addColorStop(1, 'rgba(0, 0, 0, 1)');
        g.save();
        g.globalCompositeOperation = 'destination-in';
        g.fillStyle = mask;
        g.fillRect(box.x, box.y, box.w, box.h);
        g.restore();
    }
};

/** Coat pattern marks, inside the current clip, around a centre, scaled to the part. */
const coatPattern = (g: Ctx, look: RigLook, c: Point, r: number) => {
    const { trim, light, shade } = look.palette;
    g.save();
    if (look.pattern === 1) {
        g.fillStyle = fade(trim, 0.4);
        for (const [dx, dy, s] of [[-0.5, -0.3, 0.15], [-0.05, -0.55, 0.12], [0.35, -0.2, 0.13], [-0.65, 0.12, 0.1], [0.1, 0.02, 0.09], [0.55, -0.5, 0.08]] as const) {
            ellipse(g, c.x + dx * r, c.y + dy * r, s * r, s * r * 0.8, 0.3);
            g.fill();
        }
    } else if (look.pattern === 2) {
        g.strokeStyle = fade(trim, 0.42);
        g.lineWidth = r * 0.1;
        for (let i = -2; i <= 2; i++) {
            const x = c.x + i * r * 0.3;
            g.beginPath();
            g.moveTo(x - r * 0.1, c.y - r * 1.1);
            g.quadraticCurveTo(x + r * 0.14, c.y - r * 0.55, x + r * 0.02, c.y - r * 0.1);
            g.stroke();
        }
    } else if (look.pattern === 3) {
        g.shadowColor = shade;
        g.shadowBlur = 6;
        g.fillStyle = fade(shade, 0.8);
        ellipse(g, c.x - r * 0.2, c.y - r * 0.45, r * 0.55, r * 0.38, -0.3);
        g.fill();
    } else if (look.pattern === 4) {
        for (const [dx, dy, s] of [[-0.4, -0.4, 0.3], [0.25, -0.55, 0.24], [0.45, -0.1, 0.2], [-0.1, -0.05, 0.22]] as const) {
            const blot = g.createRadialGradient(c.x + dx * r, c.y + dy * r, 0, c.x + dx * r, c.y + dy * r, s * r);
            blot.addColorStop(0, fade(light, 0.6));
            blot.addColorStop(1, fade(light, 0));
            g.fillStyle = blot;
            g.fillRect(c.x - r * 1.3, c.y - r * 1.3, r * 2.6, r * 2.6);
        }
    }
    g.restore();
};

/** A glowing mark: drawn bright with a halo, for the additive glow layers. */
const glowing = (g: Ctx, colour: string, draw: () => void, core = true, blur = 7) => {
    g.save();
    g.shadowColor = colour;
    g.shadowBlur = blur;
    g.fillStyle = colour;
    g.strokeStyle = colour;
    draw();
    g.restore();
    if (!core) return;
    g.save();
    g.globalAlpha = 0.85;
    g.fillStyle = 'rgba(255, 255, 255, 0.9)';
    g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    g.lineWidth = 0.9;
    draw();
    g.restore();
};

/** The dark ground a glowing mark sits on, drawn into the part itself, so the glow reads on a
 *  bright coat as well as a dark one. */
const shadowed = (g: Ctx, colour: string, draw: () => void) => {
    g.save();
    g.shadowColor = colour;
    g.shadowBlur = 5;
    g.fillStyle = colour;
    g.strokeStyle = colour;
    g.globalAlpha = 0.7;
    draw();
    g.restore();
};

const flame = (g: Ctx, x: number, y: number, h: number, lean: number) => {
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x - h * 0.35, y - h * 0.3, x - h * 0.1 + lean, y - h * 0.75, x + lean, y - h);
    g.bezierCurveTo(x + h * 0.15 + lean, y - h * 0.6, x + h * 0.38, y - h * 0.3, x, y);
    g.fill();
};
const bolt = (g: Ctx, points: readonly (readonly [number, number])[]) => {
    g.beginPath();
    g.moveTo(points[0]![0], points[0]![1]);
    for (const [x, y] of points.slice(1)) g.lineTo(x, y);
    g.lineWidth = 2.2;
    g.stroke();
};
const leaf = (g: Ctx, x: number, y: number, s: number, rot: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(s * 0.5, -s * 0.45, s, 0);
    g.quadraticCurveTo(s * 0.5, s * 0.45, 0, 0);
    g.fill();
    g.restore();
};
const star = (g: Ctx, x: number, y: number, s: number) => {
    g.beginPath();
    g.moveTo(x, y - s);
    g.quadraticCurveTo(x, y, x + s, y);
    g.quadraticCurveTo(x, y, x, y + s);
    g.quadraticCurveTo(x, y, x - s, y);
    g.quadraticCurveTo(x, y, x, y - s);
    g.fill();
};

/** The element's marks along a line of `spots`, each with a size and a lean: glowing, for a glow
 *  layer, or as the dark ground under the glow, for the part itself. */
const elementMarks = (
    g: Ctx,
    look: RigLook,
    spots: readonly (readonly [number, number, number])[],
    pass: 'glow' | 'ground' = 'glow',
) => {
    const draw = (paintMarks: () => void) =>
        pass === 'glow'
            ? glowing(g, look.palette.glow, paintMarks, look.element !== 4)
            : shadowed(g, look.palette.trim, paintMarks);
    draw(() => {
        spots.forEach(([x, y, s], i) => {
            const lean = i % 2 ? -s * 0.25 : s * 0.2;
            if (look.element === 0) flame(g, x, y + s * 0.5, s * 1.4, lean);
            else if (look.element === 1) {
                g.beginPath();
                g.moveTo(x - s, y);
                g.bezierCurveTo(x - s * 0.5, y - s * 0.6, x, y + s * 0.6, x + s, y - s * 0.1);
                g.lineWidth = 2;
                g.stroke();
            } else if (look.element === 2) {
                bolt(g, [[x - s * 0.6, y - s], [x + s * 0.1, y - s * 0.2], [x - s * 0.2, y], [x + s * 0.6, y + s]]);
            } else if (look.element === 3) {
                leaf(g, x - s * 0.5, y, s * 1.2, -0.6 + i * 0.4);
            } else if (look.element === 4) {
                // Shadow: a smoky wisp curling up and back.
                g.beginPath();
                g.moveTo(x + s, y + s * 0.6);
                g.bezierCurveTo(x - s * 0.2, y + s * 0.4, x + s * 0.6, y - s * 0.5, x - s * 0.3, y - s * 0.4);
                g.bezierCurveTo(x - s * 1.1, y - s * 0.3, x - s * 0.9, y - s * 1.2, x - s * 0.2, y - s * 1.1);
                g.lineWidth = 2.6;
                g.stroke();
            } else {
                star(g, x, y, s * 0.75);
            }
        });
    });
};

// Rig geometry, in rig units.
const TAIL: Box = { x: -132, y: -148, w: 102, h: 106 };
const BODY = (k: number): Box => ({ x: -62 * k - 6, y: -96, w: 120 * k + 12, h: 70 });
const HEAD: Box = { x: -4, y: -148, w: 116, h: 80 };
const EAR_NEAR: Box = { x: 42, y: -186, w: 42, h: 64 };
const EAR_FAR: Box = { x: 10, y: -182, w: 36, h: 58 };
const EYES: Box = { x: 30, y: -128, w: 50, h: 30 };
const MOUTH: Box = { x: 66, y: -94, w: 34, h: 22 };
const FRONT_LEG: Box = { x: -14, y: -8, w: 30, h: 58 };
const BACK_LEG: Box = { x: -22, y: -12, w: 40, h: 64 };

const JOINT = {
    tail: { x: -44, y: -60 },
    body: { x: 0, y: -60 },
    head: { x: 32, y: -82 },
    eyes: { x: 54, y: -113 },
    nearEar: { x: 60, y: -128 },
    farEar: { x: 28, y: -130 },
    nearFront: { x: 26, y: -46 },
    farFront: { x: 36, y: -48 },
    nearBack: { x: -30, y: -50 },
    farBack: { x: -20, y: -52 },
};

const TAIL_TIP: Point = { x: -116, y: -128 };
const TAIL_MARKS = [
    [-70, -90, 6],
    [-90, -110, 7],
] as const;
const HEAD_MARKS = [[24, -126, 4.5]] as const;

const EYE_SPOTS: readonly [Point, number][] = [
    [{ x: 41, y: -114 }, 8.4],
    [{ x: 66, y: -112 }, 10.6],
];

const drawEye = (g: Ctx, look: RigLook, c: Point, r: number) => {
    const { accent } = look.palette;
    const sharp = look.eyes === 1;
    // The white: an oval, an almond for sharp eyes.
    g.beginPath();
    if (sharp) {
        g.moveTo(c.x - r * 1.15, c.y + r * 0.15);
        g.quadraticCurveTo(c.x - r * 0.1, c.y - r * 1.1, c.x + r * 1.15, c.y - r * 0.3);
        g.quadraticCurveTo(c.x + r * 0.1, c.y + r * 0.95, c.x - r * 1.15, c.y + r * 0.15);
    } else {
        g.ellipse(c.x, c.y, r * 0.92, r * 1.05, -0.08, 0, Math.PI * 2);
    }
    g.save();
    g.fillStyle = '#fbf8ff';
    g.fill();
    g.clip();
    // The iris: deep at its rim, bright toward its middle, glowing by the spark gene.
    g.shadowColor = accent;
    g.shadowBlur = look.eyes === 3 ? 10 + 10 * look.glow : 3 + 7 * look.glow;
    const iris = g.createRadialGradient(c.x + r * 0.1, c.y + r * 0.25, r * 0.05, c.x + r * 0.1, c.y, r * 0.78);
    iris.addColorStop(0, look.eyes === 3 ? '#fffbe0' : mix(accent, '#ffffff', 0.55));
    iris.addColorStop(0.55, accent);
    iris.addColorStop(1, mix(accent, NIGHT, 0.65));
    g.fillStyle = iris;
    ellipse(g, c.x + r * 0.12, c.y + r * 0.04, r * 0.7, r * 0.8);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = look.eyes === 3 ? fade('#ffffff', 0.9) : NIGHT;
    if (sharp) ellipse(g, c.x + r * 0.14, c.y + r * 0.02, r * 0.15, r * 0.58);
    else ellipse(g, c.x + r * 0.16, c.y + r * 0.08, r * 0.32, r * 0.4);
    g.fill();
    g.fillStyle = '#ffffff';
    ellipse(g, c.x - r * 0.18, c.y - r * 0.32, r * 0.24, r * 0.22);
    g.fill();
    ellipse(g, c.x + r * 0.38, c.y + r * 0.42, r * 0.11, r * 0.11);
    g.fill();
    if (look.eyes === 2) {
        // Sleepy: a heavy lid over the top half.
        g.fillStyle = look.palette.coat;
        g.fillRect(c.x - r * 1.2, c.y - r * 1.3, r * 2.4, r * 1.25);
    }
    g.restore();
    // The lash line, heavier on top, with a flick at the outer corner.
    g.beginPath();
    if (sharp) {
        g.moveTo(c.x - r * 1.15, c.y + r * 0.15);
        g.quadraticCurveTo(c.x - r * 0.1, c.y - r * 1.1, c.x + r * 1.25, c.y - r * 0.45);
    } else if (look.eyes === 2) {
        g.moveTo(c.x - r, c.y - r * 0.05);
        g.lineTo(c.x + r * 1.05, c.y - r * 0.1);
    } else {
        g.ellipse(c.x, c.y, r * 0.92, r * 1.05, -0.08, Math.PI * 1.05, Math.PI * 1.98);
        g.lineTo(c.x + r * 1.15, c.y - r * 0.55);
    }
    g.strokeStyle = OUTLINE;
    g.lineWidth = LINE * 1.3;
    g.stroke();
};

const drawEyes = (g: Ctx, look: RigLook, state: EyeState) => {
    g.strokeStyle = OUTLINE;
    g.lineWidth = LINE * 1.25;
    for (const [c, r] of EYE_SPOTS) {
        if (state === 'open') drawEye(g, look, c, r);
        else if (state === 'closed') {
            // Squeezed shut: a tight crease with a wince line.
            g.beginPath();
            g.moveTo(c.x - r, c.y - r * 0.35);
            g.lineTo(c.x + r * 0.2, c.y + r * 0.1);
            g.lineTo(c.x - r * 0.6, c.y + r * 0.55);
            g.stroke();
        } else if (state === 'happy') {
            g.beginPath();
            g.moveTo(c.x - r, c.y + r * 0.3);
            g.quadraticCurveTo(c.x, c.y - r, c.x + r, c.y + r * 0.3);
            g.stroke();
        } else {
            g.beginPath();
            g.moveTo(c.x - r * 0.7, c.y - r * 0.7);
            g.lineTo(c.x + r * 0.7, c.y + r * 0.7);
            g.moveTo(c.x + r * 0.7, c.y - r * 0.7);
            g.lineTo(c.x - r * 0.7, c.y + r * 0.7);
            g.stroke();
        }
    }
};

/**
 * Builds a fox for one pet: paints its parts as textures under `id`, lit by `rim` (its side's
 * neon colour), and hangs them on bones.
 */
export const buildFox = (scene: Phaser.Scene, id: string, look: RigLook, rim: string): FoxRig => {
    const { coat, shade, light, trim, accent, glow } = look.palette;
    const random = randomFrom(look.seed);
    const key = (part: string) => `rig-${id}-${part}`;
    const k = look.girth;
    const style = (box: Box, base: string, lit: Point, fur?: PartStyle['fur']): PartStyle => ({
        box,
        base,
        rim,
        light: lit,
        fur,
        random,
    });
    /** A limb: lit less by the rim, and open at the top, where it joins the body. */
    const limb = (s: PartStyle): PartStyle => ({ ...s, rimAlpha: 0.3, openTop: true });

    // ---- Paths, in rig units. ----
    const tailPath = (g: Ctx) => () => {
        g.beginPath();
        g.moveTo(-40, -72);
        g.bezierCurveTo(-56, -92, -72, -114, -94, -130);
        g.bezierCurveTo(-106, -140, -122, -140, -126, -128);
        tufts(g, [[-126, -128], [-131, -120], [-122, -116], [-128, -107], [-118, -103], [-122, -94], [-110, -92]]);
        g.bezierCurveTo(-98, -78, -84, -60, -66, -52);
        tufts(g, [[-66, -52], [-62, -45], [-56, -51], [-50, -44], [-44, -50], [-38, -48]]);
        g.closePath();
    };
    const bodyPath = (g: Ctx) => () => {
        const p = (x: number, y: number): [number, number] => [x * k, y];
        g.beginPath();
        g.moveTo(...p(-42, -80));
        g.bezierCurveTo(...p(-26, -92), ...p(8, -92), ...p(30, -84));
        g.bezierCurveTo(...p(40, -80), ...p(48, -74), ...p(48, -68));
        tufts(g, [p(48, -68), p(55, -62), p(47, -58), p(54, -51), p(45, -47), p(50, -40), p(38, -38)]);
        g.bezierCurveTo(...p(22, -32), ...p(-8, -32), ...p(-30, -36));
        g.bezierCurveTo(...p(-52, -40), ...p(-60, -62), ...p(-42, -80));
        g.closePath();
    };
    const headPath = (g: Ctx) => () => {
        g.beginPath();
        g.moveTo(40, -142);
        g.bezierCurveTo(24, -142, 12, -130, 10, -116);
        tufts(g, [[10, -116], [3, -108], [12, -103], [2, -95], [14, -91], [7, -83], [22, -82]]);
        g.bezierCurveTo(34, -76, 52, -76, 64, -80);
        g.bezierCurveTo(76, -82, 90, -86, 98, -91);
        g.bezierCurveTo(106, -94, 106, -101, 99, -103);
        g.bezierCurveTo(86, -106, 74, -112, 66, -121);
        g.bezierCurveTo(60, -132, 52, -142, 40, -142);
        g.closePath();
    };
    const nearEarPath = (g: Ctx) => () => {
        g.beginPath();
        g.moveTo(48, -128);
        g.bezierCurveTo(48, -150, 54, -168, 64, -182);
        g.bezierCurveTo(76, -164, 80, -144, 76, -124);
        g.closePath();
    };
    const farEarPath = (g: Ctx) => () => {
        g.beginPath();
        g.moveTo(16, -130);
        g.bezierCurveTo(14, -150, 16, -166, 22, -178);
        g.bezierCurveTo(32, -162, 38, -146, 40, -132);
        g.closePath();
    };
    const frontLegPath = (g: Ctx) => () => {
        g.beginPath();
        g.moveTo(-9, 0);
        g.bezierCurveTo(-10, 12, -7, 24, -5, 31);
        g.bezierCurveTo(-5, 35, -4, 38, -3, 41);
        g.lineTo(8, 41);
        g.bezierCurveTo(8, 37, 7, 33, 5, 30);
        g.bezierCurveTo(8, 22, 11, 10, 9, 0);
        g.closePath();
    };
    const backLegPath = (g: Ctx) => () => {
        // A round haunch, the hock bending back, and a slim shin down to the paw.
        g.beginPath();
        g.moveTo(-18, -6);
        g.bezierCurveTo(-27, 8, -21, 22, -10, 26);
        g.bezierCurveTo(-10, 32, -6, 39, -3, 44);
        g.lineTo(8, 44);
        g.bezierCurveTo(6, 38, 4, 32, 5, 26);
        g.bezierCurveTo(14, 18, 17, 4, 9, -6);
        g.bezierCurveTo(2, -11, -12, -11, -18, -6);
        g.closePath();
    };
    const paw = (g: Ctx, x: number, y: number, base: string) => {
        ellipse(g, x, y, 8.5, 5.2);
        const pad = g.createLinearGradient(0, y - 6, 0, y + 6);
        pad.addColorStop(0, mix(base, '#ffffff', 0.12));
        pad.addColorStop(1, mix(base, NIGHT, 0.4));
        g.fillStyle = pad;
        g.fill();
        g.strokeStyle = OUTLINE;
        g.lineWidth = LINE;
        g.stroke();
        g.beginPath();
        g.moveTo(x + 2, y - 3);
        g.lineTo(x + 2.5, y + 2);
        g.moveTo(x + 6.5, y - 2.5);
        g.lineTo(x + 7, y + 2);
        g.lineWidth = 1.1;
        g.stroke();
    };

    // ---- The ground glow and aura: the pet's own light, stronger with rarity. ----
    const AURA: Box = { x: -130, y: -40, w: 260, h: 60 };
    paint(scene, key('aura'), AURA, (g) => {
        const pool = g.createRadialGradient(0, -2, 4, 0, -2, 110);
        pool.addColorStop(0, fade(glow, 0.32 + look.aura * 0.12));
        pool.addColorStop(1, fade(glow, 0));
        g.save();
        g.translate(0, -2);
        g.scale(1, 0.22);
        g.fillStyle = pool;
        g.beginPath();
        g.arc(0, 0, 110, 0, Math.PI * 2);
        g.fill();
        g.restore();
    });

    // ---- Parts. ----
    paint(scene, key('tail'), TAIL, (g) => {
        const path = tailPath(g);
        renderPart(g, path, style(TAIL, coat, { x: -80, y: -118 }, { count: 34, angle: -2.3, length: 9 }), () => {
            coatPattern(g, look, { x: -78, y: -82 }, 32);
            // The tip: lighter fur, lit by the element.
            const tip = g.createRadialGradient(-118, -122, 2, -118, -122, 26);
            tip.addColorStop(0, mix(light, '#ffffff', 0.3));
            tip.addColorStop(0.6, light);
            tip.addColorStop(1, fade(light, 0));
            g.fillStyle = tip;
            g.fillRect(-140, -150, 50, 60);
            elementMarks(g, look, TAIL_MARKS, 'ground');
        });
    });
    paint(scene, key('tail-glow'), TAIL, (g) => {
        g.save();
        tailPath(g)();
        g.clip();
        elementMarks(g, look, TAIL_MARKS);
        const tip = g.createRadialGradient(-118, -122, 0, -118, -122, 16);
        tip.addColorStop(0, fade(glow, 0.85));
        tip.addColorStop(1, fade(glow, 0));
        g.fillStyle = tip;
        g.fillRect(-140, -150, 50, 60);
        g.restore();
    });

    const bodyBox = BODY(k);
    const bodyMarks = [
        [-28 * k, -78, 6],
        [-8 * k, -84, 7],
        [14 * k, -80, 6],
    ] as const;
    paint(scene, key('body'), bodyBox, (g) => {
        renderPart(g, bodyPath(g), style(bodyBox, coat, { x: 6, y: -84 }, { count: 46, angle: 0.15, length: 9 }), () => {
            coatPattern(g, look, { x: -6 * k, y: -60 }, 42 * k);
            // The belly and chest: lighter fur from the chest ruff back under the belly.
            const belly = g.createLinearGradient(0, -62, 0, -32);
            belly.addColorStop(0, fade(light, 0));
            belly.addColorStop(0.45, fade(light, 0.85));
            belly.addColorStop(1, light);
            g.fillStyle = belly;
            ellipse(g, 12 * k, -38, 44 * k, 16, -0.08);
            g.fill();
            ellipse(g, 44 * k, -54, 12, 18, 0.2);
            g.fill();
            elementMarks(g, look, bodyMarks, 'ground');
        });
        if (look.aura === 4) {
            // Legendary: a gilded collar with a glowing gem.
            g.beginPath();
            g.moveTo(24 * k, -84);
            g.quadraticCurveTo(38 * k, -72, 50 * k, -84);
            g.lineWidth = 5.5;
            g.strokeStyle = '#e0a93a';
            g.stroke();
            g.lineWidth = 2.2;
            g.strokeStyle = '#ffe9a0';
            g.stroke();
            g.save();
            g.shadowColor = accent;
            g.shadowBlur = 8;
            ellipse(g, 38 * k, -76, 4.2, 4.6);
            g.fillStyle = accent;
            g.fill();
            g.restore();
            g.lineWidth = 1.2;
            g.strokeStyle = OUTLINE;
            g.stroke();
        }
    });
    paint(scene, key('body-glow'), bodyBox, (g) => {
        g.save();
        bodyPath(g)();
        g.clip();
        elementMarks(g, look, bodyMarks);
        g.restore();
    });

    paint(scene, key('near-front'), FRONT_LEG, (g) => {
        renderPart(g, frontLegPath(g), limb(style(FRONT_LEG, coat, { x: -2, y: 6 }, { count: 10, angle: 1.5, length: 7 })));
        paw(g, 2, 41, trim);
    });
    paint(scene, key('far-front'), FRONT_LEG, (g) => {
        renderPart(g, frontLegPath(g), limb(style(FRONT_LEG, shade, { x: -2, y: 6 }, { count: 8, angle: 1.5, length: 7 })));
        paw(g, 2, 41, trim);
    });
    paint(scene, key('near-back'), BACK_LEG, (g) => {
        renderPart(g, backLegPath(g), limb(style(BACK_LEG, coat, { x: -6, y: 2 }, { count: 14, angle: 1.3, length: 8 })), () =>
            coatPattern(g, look, { x: -2, y: 14 }, 16),
        );
        paw(g, 3, 45, trim);
    });
    paint(scene, key('far-back'), BACK_LEG, (g) => {
        renderPart(g, backLegPath(g), limb(style(BACK_LEG, shade, { x: -6, y: 2 }, { count: 10, angle: 1.3, length: 8 })));
        paw(g, 3, 45, trim);
    });

    paint(scene, key('far-ear'), EAR_FAR, (g) => {
        renderPart(g, farEarPath(g), style(EAR_FAR, shade, { x: 24, y: -160 }), () => {
            g.beginPath();
            g.moveTo(21, -134);
            g.bezierCurveTo(20, -150, 21, -160, 23, -168);
            g.bezierCurveTo(30, -156, 33, -146, 34, -135);
            g.fillStyle = fade(trim, 0.85);
            g.fill();
            ellipse(g, 22, -176, 7, 9);
            g.fillStyle = trim;
            g.fill();
        });
    });
    paint(scene, key('near-ear'), EAR_NEAR, (g) => {
        renderPart(g, nearEarPath(g), style(EAR_NEAR, coat, { x: 58, y: -164 }), () => {
            // Fluffy inner fur, and a dark tip.
            g.beginPath();
            g.moveTo(54, -131);
            g.bezierCurveTo(55, -150, 58, -162, 63, -170);
            g.bezierCurveTo(70, -158, 72, -144, 70, -130);
            g.fillStyle = mix(light, shade, 0.25);
            g.fill();
            g.strokeStyle = fade(light, 0.95);
            g.lineWidth = 1.4;
            for (const [x, y] of [[58, -140], [62, -148], [66, -138], [60, -132]] as const) {
                g.beginPath();
                g.moveTo(x, y);
                g.quadraticCurveTo(x + 2, y - 5, x + 1, y - 10);
                g.stroke();
            }
            ellipse(g, 64, -180, 9, 12);
            g.fillStyle = trim;
            g.fill();
        });
    });

    paint(scene, key('head'), HEAD, (g) => {
        renderPart(g, headPath(g), style(HEAD, coat, { x: 40, y: -128 }, { count: 30, angle: -0.4, length: 7 }), () => {
            coatPattern(g, look, { x: 34, y: -118 }, 24);
            // The muzzle and cheek ruff: light fur from the cheeks to the nose.
            g.beginPath();
            g.moveTo(4, -100);
            g.bezierCurveTo(28, -104, 60, -104, 106, -98);
            g.lineTo(106, -70);
            g.lineTo(0, -70);
            g.closePath();
            const muzzle = g.createLinearGradient(0, -104, 0, -80);
            muzzle.addColorStop(0, fade(light, 0.75));
            muzzle.addColorStop(0.35, light);
            muzzle.addColorStop(1, mix(light, shade, 0.2));
            g.fillStyle = muzzle;
            g.fill();
            if (look.marking === 1) {
                // Mask: a dark band across the eyes, soft at its edges.
                g.save();
                g.shadowColor = trim;
                g.shadowBlur = 4;
                g.beginPath();
                g.moveTo(22, -124);
                g.quadraticCurveTo(56, -132, 88, -118);
                g.lineTo(86, -103);
                g.quadraticCurveTo(56, -112, 24, -104);
                g.closePath();
                g.fillStyle = fade(trim, 0.85);
                g.fill();
                g.restore();
            }
            elementMarks(g, look, HEAD_MARKS, 'ground');
            if (look.marking === 2) {
                // Blaze: a light stripe from the brow to the muzzle.
                g.beginPath();
                g.moveTo(48, -142);
                g.quadraticCurveTo(62, -122, 80, -104);
                g.lineTo(70, -101);
                g.quadraticCurveTo(52, -120, 42, -142);
                g.closePath();
                g.fillStyle = mix(light, '#ffffff', 0.25);
                g.fill();
            }
        });
        // The nose: glossy, with a highlight.
        ellipse(g, 101, -99, 5.2, 4.2, -0.2);
        g.fillStyle = mix(trim, NIGHT, 0.4);
        g.fill();
        g.strokeStyle = OUTLINE;
        g.lineWidth = 1.4;
        g.stroke();
        ellipse(g, 100, -100.5, 1.8, 1.2);
        g.fillStyle = 'rgba(255, 255, 255, 0.8)';
        g.fill();
        // A brow tuft over the near eye.
        g.beginPath();
        g.moveTo(54, -125);
        g.quadraticCurveTo(64, -130, 74, -124);
        g.strokeStyle = fade(OUTLINE, 0.7);
        g.lineWidth = 1.6;
        g.stroke();
        if (look.marking === 3) {
            for (const [x, y, rx] of [[36, -98, 6], [66, -96, 7.5]] as const) {
                const blush = g.createRadialGradient(x, y, 0, x, y, rx);
                blush.addColorStop(0, 'rgba(255, 110, 160, 0.7)');
                blush.addColorStop(1, 'rgba(255, 110, 160, 0)');
                g.fillStyle = blush;
                ellipse(g, x, y, rx, rx * 0.65);
                g.fill();
            }
        } else if (look.marking === 4) {
            // Crown: a gilded three-pointed mark on the brow.
            g.beginPath();
            g.moveTo(32, -128);
            g.lineTo(34, -140);
            g.lineTo(39, -133);
            g.lineTo(43, -143);
            g.lineTo(47, -133);
            g.lineTo(52, -140);
            g.lineTo(54, -128);
            g.closePath();
            const gold = g.createLinearGradient(0, -143, 0, -128);
            gold.addColorStop(0, '#fff1b0');
            gold.addColorStop(1, '#d99a2b');
            g.fillStyle = gold;
            g.fill();
            g.lineWidth = 1.2;
            g.strokeStyle = OUTLINE;
            g.stroke();
        }
    });
    paint(scene, key('head-glow'), HEAD, (g) => {
        g.save();
        headPath(g)();
        g.clip();
        elementMarks(g, look, HEAD_MARKS);
        g.restore();
    });

    const eyeStates: EyeState[] = ['open', 'closed', 'happy', 'out'];
    for (const state of eyeStates) paint(scene, key(`eyes-${state}`), EYES, (g) => drawEyes(g, look, state));

    paint(scene, key('mouth-closed'), MOUTH, (g) => {
        g.beginPath();
        g.moveTo(74, -86);
        g.quadraticCurveTo(79, -81, 84, -85);
        g.quadraticCurveTo(89, -81, 94, -87);
        g.strokeStyle = OUTLINE;
        g.lineWidth = 1.8;
        g.stroke();
    });
    paint(scene, key('mouth-open'), MOUTH, (g) => {
        g.beginPath();
        g.moveTo(72, -87);
        g.quadraticCurveTo(84, -85, 96, -89);
        g.quadraticCurveTo(90, -72, 81, -74);
        g.quadraticCurveTo(73, -77, 72, -87);
        g.fillStyle = '#4a1230';
        g.fill();
        g.strokeStyle = OUTLINE;
        g.lineWidth = 1.8;
        g.stroke();
        ellipse(g, 84, -77, 5, 2.8);
        g.fillStyle = '#ff7ea0';
        g.fill();
        // A small fang.
        g.beginPath();
        g.moveTo(88, -87.5);
        g.lineTo(90, -82);
        g.lineTo(92, -88);
        g.fillStyle = '#ffffff';
        g.fill();
    });

    // ---- Bones, back to front: the far legs and the tail behind the body, the near legs in
    // front of it, and the head over everything. ----
    const images: Phaser.GameObjects.Image[] = [];
    const glows: Phaser.GameObjects.Image[] = [];
    const piece = (part: string, box: Box, joint: Point, list = images) => {
        const image = scene.add.image(box.x - joint.x, box.y - joint.y, key(part)).setOrigin(0, 0).setScale(1 / S);
        list.push(image);
        return image;
    };
    const glowPiece = (part: string, box: Box, joint: Point) =>
        piece(part, box, joint, glows).setBlendMode('ADD');
    const bone = (at: Point, parent: Point = { x: 0, y: 0 }) => scene.add.container(at.x - parent.x, at.y - parent.y);
    const leg = (at: Point, part: string, box: Box) => {
        const b = bone(at);
        b.add(piece(part, box, { x: 0, y: 0 }));
        return b;
    };

    const view = scene.add.container(0, 0);
    const aura = piece('aura', AURA, { x: 0, y: 0 }, glows).setBlendMode('ADD');
    const farBack = leg(JOINT.farBack, 'far-back', BACK_LEG);
    const farFront = leg(JOINT.farFront, 'far-front', FRONT_LEG);
    const tail = bone(JOINT.tail);
    tail.add([piece('tail', TAIL, JOINT.tail), glowPiece('tail-glow', TAIL, JOINT.tail)]);
    const body = bone(JOINT.body);
    body.add([piece('body', bodyBox, JOINT.body), glowPiece('body-glow', bodyBox, JOINT.body)]);
    const nearBack = leg(JOINT.nearBack, 'near-back', BACK_LEG);
    const nearFront = leg(JOINT.nearFront, 'near-front', FRONT_LEG);

    const head = bone(JOINT.head);
    const farEar = bone(JOINT.farEar, JOINT.head);
    farEar.add(piece('far-ear', EAR_FAR, JOINT.farEar));
    const skull = piece('head', HEAD, JOINT.head);
    const headGlow = glowPiece('head-glow', HEAD, JOINT.head);
    const eyes = bone(JOINT.eyes, JOINT.head);
    const eyeImage = piece('eyes-open', EYES, JOINT.eyes);
    eyes.add(eyeImage);
    const mouth = piece('mouth-closed', MOUTH, JOINT.head);
    const nearEar = bone(JOINT.nearEar, JOINT.head);
    nearEar.add(piece('near-ear', EAR_NEAR, JOINT.nearEar));
    head.add([farEar, skull, headGlow, eyes, mouth, nearEar]);

    view.add([aura, farBack, farFront, tail, body, nearBack, nearFront, head]);

    return {
        view,
        bones: { tail, body, head, eyes, nearEar, farEar, nearFront, farFront, nearBack, farBack },
        images,
        glows,
        tailTip: { x: TAIL_TIP.x - JOINT.tail.x, y: TAIL_TIP.y - JOINT.tail.y },
        setEyes: (state) => eyeImage.setTexture(key(`eyes-${state}`)),
        setMouth: (open) => mouth.setTexture(key(open ? 'mouth-open' : 'mouth-closed')),
    };
};
