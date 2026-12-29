/**
 * A 3.0 pet's NFT picture, composed in code from art that already exists: no model runs, so the
 * same pet always gives the same picture (docs: the NFT picture decision of 2026-12-24 and 25).
 *
 * Layers, bottom up: the element's painted background; a light in the tier's colour, brighter
 * with the pet's INT gene, with rays from Epic up, a golden wash for Legendary and a pearly ring
 * for Fable; sparkles round the pet from Mythic up, placed by its DNA; a soft shadow; the pet in
 * one of its species' five portrait poses; the tier's painted frame; and, for a pet born Fable, a
 * star seal on the frame's foot. The frame follows the pet's current tier, so the picture changes
 * when the pet trains up a tier; the seal marks a born Fable, whose birth no training can match.
 *
 * Ported from the approved prototype (.claude/nft-prototype/compose.mjs, its `plain` mode).
 * Everything that decides the look is in `COMPOSE_TUNING` and the files in assets/nft, both of
 * which artVersionGuard.test.ts fingerprints: change either and COMPOSE_VERSION must move.
 */

import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { ELEMENT_NAMES, TIER_NAMES } from './traits.js';

/** The composition epoch: part of every composed picture's key (store.ts). */
export const COMPOSE_VERSION = 1;

/** Where the painted backgrounds and frames are: assets/nft beside src and dist. */
export const NFT_ASSETS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'nft');

const S = 1024;
type Tier = (typeof TIER_NAMES)[number];

export const COMPOSE_TUNING = {
    size: S,
    /** Height of the pet's feet, as a share of the picture. */
    feet: 0.71,
    /** The pet's largest height and width, as shares of the picture. */
    petHeight: 0.56,
    petWidth: 0.7,
    /** How far in from the edge a painted frame's band starts, plus a little so no scene shows past it. */
    frameInset: 58,
    colour: { Common: '#b08850', Uncommon: '#3fae5a', Rare: '#3d8ee5', Epic: '#a35ee8', Mythic: '#d6324f', Legendary: '#f2b632', Fable: '#f7f4ff' },
    light: { Common: 0.18, Uncommon: 0.3, Rare: 0.45, Epic: 0.6, Mythic: 0.72, Legendary: 0.85, Fable: 0.95 },
    sparkle: {
        Mythic: { n: 14, r: [10, 20], glow: '#ff8f8f', core: '#fff1ec' },
        Legendary: { n: 22, r: [12, 24], glow: '#ffe9a6', core: '#fff8dc' },
        Fable: { n: 26, r: [10, 26], glow: null, core: '#ffffff' },
    },
    rays: {
        Epic: { n: 14, len: [900], w: [0.06], o: 0.55 },
        Mythic: { n: 18, len: [950, 660], w: [0.065, 0.035], o: 0.85, mid: '#ff8a7a' },
        Legendary: { n: 24, len: [1000, 680], w: [0.075, 0.04], o: 1, mid: '#ffd24a' },
        Fable: { n: 32, len: [1000, 700], w: [0.06, 0.03], o: 0.85, mid: '#ffffff' },
    },
    prism: ['#ffd6ef', '#fff1bd', '#cff7de', '#cde9ff', '#e6d6ff'],
    /** The born-Fable seal: its centre's height and its radius. */
    seal: { y: 966, r: 44 },
    /** The stored picture: PNG with a palette, which keeps a painted scene a few hundred KB. */
    png: { palette: true, quality: 92, effort: 8, compressionLevel: 9 },
} as const;

type Sparkle = { n: number; r: readonly [number, number]; glow: string | null; core: string };
type Rays = { n: number; len: readonly number[]; w: readonly number[]; o: number; mid?: string };

export interface ComposeSpec {
    /** The species' pose sheet folder and pose. */
    species: string;
    pose: string;
    /** 0-5. */
    element: number;
    /** 1-7, the current tier. */
    tier: number;
    /** 0-99, the INT gene. */
    spark: number;
    /** Places the sparkles, so every pet's are its own; only read from Mythic up. */
    sparkleSeed: number;
    /** A pet born Fable, which carries a seal. */
    bornFable: boolean;
}

export interface ComposeSources {
    /** The pose's bytes (poses.ts). */
    pose: Buffer;
    /** Reads an asset from assets/nft; injectable for tests. */
    asset?: (file: string) => Promise<Buffer>;
}

const readAsset = (file: string): Promise<Buffer> => readFile(join(NFT_ASSETS_DIR, file));

/** The box round everything at least half opaque, grown by `pad`, as [left, top, width, height]. */
export const opaqueBox = (rgba: Uint8Array, width: number, height: number, pad = 0): [number, number, number, number] | null => {
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (rgba[(y * width + x) * 4 + 3]! < 128) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
    }
    if (x1 < 0) return null;
    const left = Math.max(0, x0 - pad);
    const top = Math.max(0, y0 - pad);
    return [left, top, Math.min(width - 1, x1 + pad) - left + 1, Math.min(height - 1, y1 + pad) - top + 1];
};

export class EmptyPoseError extends Error {
    constructor() {
        super('The pose picture has nothing opaque in it');
        this.name = 'EmptyPoseError';
    }
}

/** The pet trimmed to itself, scaled to fit its box, and where it goes. */
const placed = async (pose: Buffer) => {
    const { data, info } = await sharp(pose).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const box = opaqueBox(new Uint8Array(data.buffer, data.byteOffset, data.length), info.width, info.height, 2);
    if (!box) throw new EmptyPoseError();
    const [left, top, width, height] = box;
    const scale = Math.min((COMPOSE_TUNING.petHeight * S) / height, (COMPOSE_TUNING.petWidth * S) / width);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
        .extract({ left, top, width, height })
        .resize(w, h)
        .png()
        .toBuffer();
    return { png, w, h, x: Math.round(S / 2 - w / 2), y: Math.round(S * COMPOSE_TUNING.feet - h) };
};

const svg = (body: string): Buffer => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${body}</svg>`);

const light = (tier: Tier, spark: number, cy: number): Buffer => {
    const c = COMPOSE_TUNING.colour[tier];
    const o = COMPOSE_TUNING.light[tier] * (0.75 + (0.25 * spark) / 99);
    const ray = (COMPOSE_TUNING.rays as Partial<Record<Tier, Rays>>)[tier];
    const rays = ray
        ? Array.from({ length: ray.n }, (_, i) => {
            const a = (i / ray.n) * 2 * Math.PI;
            const len = ray.len[i % ray.len.length]!;
            const w = ray.w[i % ray.w.length]!;
            return `<path d="M512 ${cy} L${512 + len * Math.cos(a - w)} ${cy + len * Math.sin(a - w)} L${512 + len * Math.cos(a + w)} ${cy + len * Math.sin(a + w)} Z" fill="url(#r)"/>`;
        }).join('')
        : '';
    const prism = COMPOSE_TUNING.prism;
    const extra = tier === 'Legendary'
        ? `<circle cx="512" cy="${cy}" r="560" fill="url(#haze)"/>`
        : tier === 'Fable'
            ? `<g filter="url(#soft)" fill="none" stroke-width="30" opacity="0.8">${prism.map((p, i) => `<circle cx="512" cy="${cy}" r="${300 + i * 26}" stroke="${p}"/>`).join('')}</g><circle cx="512" cy="${cy}" r="600" fill="url(#haze)"/>`
            : '';
    const rayTo = tier === 'Fable' ? '#eef2ff' : c;
    return svg(`<defs>
<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter>
<radialGradient id="g" cx="512" cy="${cy}" r="430" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="${o}"/><stop offset="0.35" stop-color="${c}" stop-opacity="${o * 0.9}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
<radialGradient id="haze" cx="512" cy="${cy}" r="600" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="${o * 0.35}"/><stop offset="0.6" stop-color="${c}" stop-opacity="${o * 0.25}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
<radialGradient id="r" cx="512" cy="${cy}" r="${ray ? Math.max(...ray.len) * 0.62 : 560}" gradientUnits="userSpaceOnUse"><stop offset="0.1" stop-color="#fff" stop-opacity="${o * (ray?.o ?? 0.55)}"/>${ray?.mid ? `<stop offset="0.5" stop-color="${ray.mid}" stop-opacity="${o * ray.o * 0.65}"/>` : ''}<stop offset="1" stop-color="${rayTo}" stop-opacity="0"/></radialGradient></defs>
${extra}${rays}<circle cx="512" cy="${cy}" r="430" fill="url(#g)"/>`);
};

/** Legendary's golden hour: a warm gold wash over the whole scene, laid on with soft light. */
const warmth = (cy: number): Buffer => svg(`<defs>
<radialGradient id="w" cx="512" cy="${cy}" r="760" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffe07a" stop-opacity="0.95"/><stop offset="0.55" stop-color="#ffb52e" stop-opacity="0.8"/><stop offset="1" stop-color="#e07a10" stop-opacity="0.75"/></radialGradient></defs>
<rect width="${S}" height="${S}" fill="url(#w)"/>`);

/** A four-pointed sparkle, its vertical arms longer than its horizontal ones. */
const star = (x: number, y: number, r: number, fill: string): string =>
    `<path d="M${x} ${y - r}Q${x} ${y} ${x + r * 0.62} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r * 0.62} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${fill}"/>`;

/** Sparkles round the pet for the top tiers, placed by its DNA so every pet's are its own. */
const sparkles = (tier: Tier, sparkleSeed: number, cy: number): Buffer | null => {
    const sp = (COMPOSE_TUNING.sparkle as Partial<Record<Tier, Sparkle>>)[tier];
    if (!sp) return null;
    let seed = (Math.abs(Math.trunc(sparkleSeed)) % 2147483646) + 1;
    const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const marks: string[] = [];
    for (let i = 0; i < sp.n; i++) {
        const a = rnd() * 2 * Math.PI;
        const d = S * (0.26 + rnd() * 0.19);
        const x = Math.round(Math.min(S - 80, Math.max(80, 512 + d * Math.cos(a))));
        const y = Math.round(Math.min(S - 80, Math.max(80, cy + d * Math.sin(a) * 0.85)));
        const r = sp.r[0] + rnd() * sp.r[1];
        const tint = sp.glow ?? COMPOSE_TUNING.prism[i % COMPOSE_TUNING.prism.length]!;
        marks.push(`<circle cx="${x}" cy="${y}" r="${r * 0.8}" fill="${tint}" fill-opacity="0.55" filter="url(#blur)"/>${star(x, y, r, sp.core)}`);
    }
    return svg(`<defs><filter id="blur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="7"/></filter></defs>${marks.join('')}`);
};

const shadow = (w: number): Buffer =>
    svg(`<ellipse cx="512" cy="${S * COMPOSE_TUNING.feet - 6}" rx="${Math.max(90, w * 0.34)}" ry="26" fill="#1a1020" fill-opacity="0.32"/>`);

/** A born Fable's seal: a pearl medallion with a white eight-pointed star, on the frame's foot. */
const seal = (): Buffer => {
    const { y, r } = COMPOSE_TUNING.seal;
    const points = Array.from({ length: 16 }, (_, k) => {
        const a = -Math.PI / 2 + (k * Math.PI) / 8;
        const d = k % 2 ? r * 0.32 : r * 0.78;
        return `${(512 + d * Math.cos(a)).toFixed(1)} ${(y + d * Math.sin(a)).toFixed(1)}`;
    });
    return svg(`<defs><radialGradient id="p" cx="0.4" cy="0.35" r="0.8"><stop offset="0" stop-color="#ffffff"/><stop offset="0.6" stop-color="#f2ecff"/><stop offset="1" stop-color="#c9d8ff"/></radialGradient>
<filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="10"/></filter></defs>
<circle cx="512" cy="${y}" r="${r + 14}" fill="#ffffff" fill-opacity="0.85" filter="url(#glow)"/>
<circle cx="512" cy="${y}" r="${r}" fill="url(#p)" stroke="#2a1708" stroke-width="5"/>
<circle cx="512" cy="${y}" r="${r - 8}" fill="none" stroke="#b9c6ff" stroke-width="3"/>
<path d="M${points.join(' L')} Z" fill="#ffffff" stroke="#8f86c9" stroke-width="3" stroke-linejoin="round"/>`);
};

/** The composed picture as PNG bytes. */
export const composeNftPicture = async (spec: ComposeSpec, sources: ComposeSources): Promise<Buffer> => {
    const tier = TIER_NAMES[spec.tier - 1];
    const element = ELEMENT_NAMES[spec.element];
    if (!tier || !element) throw new Error(`No picture for tier ${spec.tier} and element ${spec.element}`);
    const asset = sources.asset ?? readAsset;

    const pet = await placed(sources.pose);
    const cy = Math.round(pet.y + pet.h * 0.5);
    const glitter = sparkles(tier, spec.sparkleSeed, cy);
    const layers: sharp.OverlayOptions[] = [
        ...(tier === 'Legendary' ? [{ input: warmth(cy), blend: 'soft-light' as const }] : []),
        { input: light(tier, spec.spark, cy), blend: 'screen' },
        ...(glitter ? [{ input: glitter }] : []),
        { input: await sharp(shadow(pet.w)).blur(10).png().toBuffer() },
        { input: pet.png, left: pet.x, top: pet.y },
    ];
    const background = await sharp(await asset(`bg-${element.toLowerCase()}.webp`)).resize(S, S).toBuffer();
    const scene = await sharp(background).composite(layers).png().toBuffer();

    // A painted frame stands in a clear margin, so the scene fills only the square inside the
    // frame's outer edge, and the frame goes on top of it.
    const inset = COMPOSE_TUNING.frameInset;
    const clip = svg(`<rect x="${inset}" y="${inset}" width="${S - 2 * inset}" height="${S - 2 * inset}" rx="8" fill="#fff"/>`);
    const frame = await sharp(await asset(`frame-${tier.toLowerCase()}.webp`)).resize(S, S).png().toBuffer();
    return sharp(scene)
        .ensureAlpha()
        .composite([
            { input: clip, blend: 'dest-in' },
            { input: frame },
            ...(spec.bornFable ? [{ input: seal() }] : []),
        ])
        .png(COMPOSE_TUNING.png)
        .toBuffer();
};

/** The layers drawn in code, for artVersionGuard.test.ts to fingerprint: a change to how any of
 *  them is drawn changes every composed picture, which is a COMPOSE_VERSION bump. */
export const DRAWN_LAYERS = { light, warmth, sparkles, shadow, seal } as const;
