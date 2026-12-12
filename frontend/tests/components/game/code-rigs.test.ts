import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import type { PetVisualTraits } from '@shared/core';

import { createCodeRigKit, DRAWN_BODIES } from '@components/game/battle-stage/rigs/kit';
import { PALETTES, rigLook } from '@components/game/battle-stage/rigs/look';

import { Scene } from './fake-phaser';

const traits: PetVisualTraits = { element: 1, body: 2, animal: 0, pattern: 1, eyes: 3, marking: 1, aura: 2, build: 0, spark: 99 };

describe('rigLook', () => {
    it("takes the element's palette, and draws the same traits the same way every time", () => {
        expect(rigLook(traits).palette).toBe(PALETTES[1]);
        expect(rigLook({ ...traits, element: 5 }).palette).toBe(PALETTES[5]);
        expect(rigLook(traits)).toEqual(rigLook({ ...traits }));
    });

    it('widens the body with the build gene and brightens the eyes with the spark gene', () => {
        expect(rigLook({ ...traits, build: 0 }).girth).toBeCloseTo(0.9);
        expect(rigLook({ ...traits, build: 99 }).girth).toBeCloseTo(1.15);
        expect(rigLook({ ...traits, spark: 0 }).glow).toBe(0);
        expect(rigLook({ ...traits, spark: 99 }).glow).toBe(1);
    });

    it('seeds the fur from the traits, so a pet is drawn the same way every time', () => {
        expect(rigLook(traits).seed).toBe(rigLook({ ...traits }).seed);
        expect(rigLook({ ...traits, build: 1 }).seed).not.toBe(rigLook(traits).seed);
        expect(rigLook(traits).element).toBe(1);
    });

    it('keeps values outside the trait ranges inside them', () => {
        const look = rigLook({ ...traits, element: 9, pattern: -1, eyes: 7, build: 300 });
        expect(look.palette).toBe(PALETTES[PALETTES.length - 1]);
        expect(look.pattern).toBe(0);
        expect(look.eyes).toBe(3);
        expect(look.girth).toBeCloseTo(1.15);
    });
});

describe('createCodeRigKit', () => {
    // Deciding whom to draw happens before any drawing, so no scene is needed for it.
    const scene = {} as Phaser.Scene;
    const pet = { key: 'fighter', art: null, emoji: '🦊', team: 0 as const };

    it('leaves a pet as its token when its body is not drawn yet, or it has no traits', () => {
        expect(DRAWN_BODIES.has(2)).toBe(true);
        const kit = createCodeRigKit();
        expect(kit.make(scene, { ...pet, traits: { ...traits, body: 0 } })).toBeNull();
        expect(kit.make(scene, pet)).toBeNull();
    });

    it('needs no scene plugin, so the stage needs nothing licensed for it', () => {
        expect(createCodeRigKit().plugin).toBeUndefined();
    });

    it('keeps only the next blink and twitch while idling, not every one so far', () => {
        // The fox's parts are painted on canvases jsdom cannot draw on; drawing is not tested here.
        const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const scene = new Scene();
        const fox = createCodeRigKit().make(scene as unknown as Phaser.Scene, { ...pet, traits })!;
        fox.play('idle');
        // A minute of idling: a dozen blinks and twitches or more.
        scene.time.advance(60_000);
        expect(scene.time.all.filter((t) => t.fired).length).toBeGreaterThan(12);

        // A new clip clears what is waiting; a timer that has already fired is no longer kept.
        fox.play('attack');
        expect(scene.time.all.filter((t) => t.fired && t.removed)).toEqual([]);
        expect(scene.time.all.filter((t) => t.removed)).toHaveLength(2);
        getContext.mockRestore();
    });
});
