// A development-only trial of Spine on the Sky Islands (docs/plan-pet-rigs.md). Every walking pet
// whose species has a pose sheet with legs is drawn by a Spine rig built here, in code, from that
// sheet: its idle picture laid over a mesh, with a bone in each leg found in the picture that the
// mesh is weighted to, so as it walks its legs swing and the picture bends round them instead of
// being cut.
// The pet's own element stays in the page for everything else (its tap, its name, its other moods)
// with its picture hidden while the rig stands in for it, and the rig follows the element's every
// move: its place, its gait's step, the way it faces.
//
// The Spine runtime may not ship until a Spine licence is bought, so `ShoreScene` imports this only
// behind `import.meta.env.DEV`, and a production build drops it. Search a build for
// `esotericsoftware` after touching this.
import Phaser from 'phaser';
import { SpinePlugin, type SpineGameObject } from '@esotericsoftware/spine-phaser-v4';

import { poseSheetNamed, type PoseSheet } from '@components/game/pose-sheets';
import { STRIDE, type Gait } from './parts/gait';
import { atlasOf, findLegs, rigOf } from './rig-data';

/** The size of the picture's copy the legs are found in: half a pose sheet's frame, fine enough
 *  that a thin leg stays whole. */
const LEG_MAP = 384;

/** A picture's alpha at `size` by `size`, read once per species to find its legs. */
const alphaOf = (image: CanvasImageSource, size: number): Uint8Array => {
    const alpha = new Uint8Array(size * size);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return alpha;
    g.drawImage(image, 0, 0, size, size);
    const { data } = g.getImageData(0, 0, size, size);
    for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3]!;
    return alpha;
};

/** How much of the rig's swing (`SWING`, rig-data.ts) each gait takes: long strides for a raptor or a crane, short heavy ones
 *  for a beast. A hopper's legs go with its hop, and a walrus or a snake has none, so those keep
 *  their picture. */
const SHARE: Partial<Record<Gait, number>> = {
    trot: 0.7,
    lumber: 0.45,
    scurry: 0.8,
    waddle: 0.6,
    strut: 0.9,
    crawl: 0.6,
    scuttle: 0.7,
};

type Rig = { view: SpineGameObject; moving: boolean };

const keys = (species: string) => ({ data: `rig-${species}`, atlas: `rig-${species}-atlas` });

class IslandRigs extends Phaser.Scene {
    private readonly host: HTMLElement;
    private readonly k: number;
    private readonly rigs = new Map<string, Rig>();
    /** Species whose rig is ready, those whose picture is still loading, and those in whose
     *  picture no legs could be told apart, which keep their picture. */
    private readonly loaded = new Set<string>();
    private readonly loading = new Set<string>();
    private readonly legless = new Set<string>();

    constructor(host: HTMLElement, k: number) {
        super({ key: 'island-rigs' });
        this.host = host;
        this.k = k;
    }

    /** Readies a species' rig: its picture loaded, its legs found in it, then its skeleton and
     *  atlas into the caches. */
    private ready(species: string, sheet: PoseSheet) {
        if (this.loaded.has(species)) return true;
        if (this.loading.has(species) || this.legless.has(species)) return false;
        this.loading.add(species);
        const { data, atlas } = keys(species);
        const texture = `${atlas}!idle.webp`;
        this.load.image(texture, sheet.poses.idle);
        this.load.once(Phaser.Loader.Events.COMPLETE, () => {
            this.loading.delete(species);
            const picture = this.textures.get(texture).getSourceImage() as CanvasImageSource;
            const rig = rigOf(sheet, findLegs(alphaOf(picture, LEG_MAP), LEG_MAP, sheet));
            if (!rig) {
                this.legless.add(species);
                return;
            }
            this.cache.json.add(data, rig);
            this.cache.text.add(atlas, atlasOf(sheet));
            this.loaded.add(species);
        });
        this.load.start();
        return false;
    }

    private pets() {
        return [...(this.host.parentElement?.querySelectorAll<HTMLElement>('[data-pet][data-species]') ?? [])];
    }

    update() {
        const box = this.host.getBoundingClientRect();
        const seen = new Set<string>();
        for (const el of this.pets()) {
            const { pet: id = '', species = '', gait = '', pose } = el.dataset;
            const sheet = poseSheetNamed(species);
            const share = SHARE[gait as Gait];
            if (!sheet?.legs || !share) continue;
            seen.add(id);
            let rig = this.rigs.get(id);
            if (!rig) {
                if (!this.ready(species, sheet)) continue;
                const { data, atlas } = keys(species);
                rig = { view: this.add.spine(0, 0, data, atlas), moving: false };
                this.rigs.set(id, rig);
            }
            // Only standing or walking: a turn, a nap, a cheer or a pair in love keep their pictures.
            const shown = pose === 'idle';
            rig.view.setVisible(shown);
            if (!shown) {
                delete el.dataset.rig;
                continue;
            }
            el.dataset.rig = '';
            this.walk(rig, el.dataset.moving !== undefined, gait as Gait, share);
            this.place(rig.view, el, sheet, box);
        }
        for (const [id, rig] of this.rigs) {
            if (seen.has(id)) continue;
            rig.view.destroy();
            this.rigs.delete(id);
        }
    }

    private walk(rig: Rig, moving: boolean, gait: Gait, share: number) {
        if (moving === rig.moving) return;
        rig.moving = moving;
        const state = rig.view.animationState;
        if (!moving) {
            state.setEmptyAnimation(0, 0.15);
            return;
        }
        // From standing, mixed in from the setup pose rather than snapping to the stride's start.
        state.setEmptyAnimation(0, 0);
        const entry = state.addAnimation(0, 'walk', true, 0);
        entry.mixDuration = 0.12;
        entry.timeScale = 1 / STRIDE[gait];
        entry.alpha = share;
    }

    /**
     * Stands the rig where the pet's picture would be: the element's box, the portrait's zoom the
     * picture is drawn with, and the step its gait is taking (`[data-step]`'s transform, about its
     * feet), turned round when it faces right.
     */
    private place(view: SpineGameObject, el: HTMLElement, sheet: PoseSheet, box: DOMRect) {
        const r = el.getBoundingClientRect();
        const { x: fx, y: fy, zoom } = sheet.portrait;
        const step = el.querySelector<HTMLElement>('[data-step]');
        const css = step ? getComputedStyle(step).transform : 'none';
        const m = css && css !== 'none' ? new DOMMatrixReadOnly(css) : new DOMMatrixReadOnly();
        const ox = r.left + r.width / 2;
        const oy = r.bottom;
        const px = r.left + fx * r.width - ox;
        const py = r.top + (fy + (1 - fy) * zoom) * r.height - oy;
        const x = ox + m.a * px + m.c * py + m.e - box.left;
        const y = oy + m.b * px + m.d * py + m.f - box.top;
        const sx = Math.hypot(m.a, m.b);
        const sy = (m.a * m.d - m.b * m.c) / (sx || 1);
        const s = ((r.width * zoom) / sheet.frame) * this.k;
        view.setPosition(x * this.k, y * this.k);
        view.setRotation(Math.atan2(m.b, m.a));
        view.setScale(s * sx, s * sy);
        view.skeleton.scaleX = el.dataset.facing === 'right' ? -1 : 1;
        view.setDepth(r.bottom);
    }

    /** Hands every pet its own picture back. */
    release() {
        for (const el of this.pets()) delete el.dataset.rig;
    }
}

/** Starts the rigs drawing over the pets of the islands' walkers layer that `host` sits in; the
 *  returned function stops them and gives every pet its picture back. */
export function startIslandRigs(host: HTMLElement): () => void {
    const k = Math.min(globalThis.devicePixelRatio || 1, 2);
    const size = () => ({ width: Math.max(1, Math.round(host.clientWidth * k)), height: Math.max(1, Math.round(host.clientHeight * k)) });
    const canvas = document.createElement('canvas');
    const scene = new IslandRigs(host, k);
    const game = new Phaser.Game({
        type: Phaser.WEBGL,
        canvas,
        parent: host,
        transparent: true,
        banner: false,
        autoFocus: false,
        input: { keyboard: false, mouse: false, touch: false, gamepad: false, windowEvents: false },
        audio: { noAudio: true },
        plugins: { scene: [{ key: 'spine.SpinePlugin', plugin: SpinePlugin, mapping: 'spine' }] },
        scale: { mode: Phaser.Scale.NONE, ...size(), zoom: 1 / k },
        scene,
    });
    const observer = new ResizeObserver(() => {
        const { width, height } = size();
        game.scale.resize(width, height);
    });
    observer.observe(host);
    return () => {
        observer.disconnect();
        scene.release();
        const { renderer } = game;
        const gl = renderer && 'gl' in renderer ? renderer.gl : null;
        game.events.once(Phaser.Core.Events.DESTROY, () => gl?.getExtension('WEBGL_lose_context')?.loseContext());
        game.destroy(true);
    };
}
