// A development-only trial of rigged pets (docs/plan-pet-rigs.md): Esoteric Software's own
// "mix-and-match" example character stands in for every pet on the battle stage, dressed from
// the pet's traits, so the Spine runtime can be tried in our stage before any art of ours
// exists. `useBattleStage` imports this only behind `import.meta.env.DEV` and `?rigs` in the
// address, so a production build never contains the Spine runtime, which may not ship until a
// Spine licence is bought. The example's files are Esoteric's, fetched into `trial-rig/` beside
// this module and kept out of git. They are referenced from here rather than put in `public/`,
// which every build copies, so a production build, which drops this module, emits none of them.
// Without them the stage keeps its tokens.
import { Skin, SpinePlugin, type SpineGameObject } from '@esotericsoftware/spine-phaser-v4';
import type { PetVisualTraits } from '@shared/core';

import type { PetRig, RigClip, RigKit, StagePet } from './stage';

const DATA = 'eval-rig-data';
const ATLAS = 'eval-rig-atlas';
const DATA_URL = new URL('./trial-rig/mix-and-match-pro.skel', import.meta.url).href;
const ATLAS_URL = new URL('./trial-rig/mix-and-match-pma.atlas', import.meta.url).href;
/** The example skeleton's height, in its own units; its origin is at its feet. */
const HEIGHT = 807;

// Each trait picks from one of the example's groups of skins, standing in for the parts a pet's
// own rig would swap.
const EYES = ['eyes/eyes-blue', 'eyes/green', 'eyes/violet', 'eyes/yellow'];
const MARKING = ['hair/brown', 'hair/blue', 'hair/short-red', 'hair/pink', 'hair/long-blue-with-scarf'];
const PATTERN = ['clothes/hoodie-orange', 'clothes/dress-blue', 'clothes/hoodie-blue-and-scarf', 'clothes/dress-green'];
const LEGS = ['legs/boots-red', 'legs/pants-jeans', 'legs/boots-pink', 'legs/pants-green'];
const AURA = [null, 'accessories/scarf', 'accessories/backpack', 'accessories/cape-blue', 'accessories/hat-pointy-blue-yellow'];
/** The element's colour, tinted onto the clothing slots: Fire, Water, Electric, Nature, Shadow, Cosmic. */
const ELEMENT = [0xff9a6b, 0x5fd6cc, 0xffe36b, 0x86d98f, 0x9a8ae0, 0xc39cff];
const COAT = ['body-dress', 'skirt', 'underskirt', 'body', 'body-up', 'sleeve-front', 'sleeve-inner-front', 'sleeve-inner-back'];

/** Builds the pet's own skin from the example's, as a pet's rig would combine its trait skins.
 *  Named per pet, because skins of the same name are shared between instances. */
const dress = (rig: SpineGameObject, key: string, traits: PetVisualTraits) => {
    const { skeleton } = rig;
    const skin = new Skin(`pet-${key}`);
    const picks = [
        'skin-base',
        EYES[traits.eyes],
        MARKING[traits.marking],
        PATTERN[traits.pattern % PATTERN.length],
        LEGS[traits.element % LEGS.length],
        traits.build >= 50 ? 'nose/long' : 'nose/short',
        AURA[traits.aura],
    ];
    for (const name of picks) {
        const part = name ? skeleton.data.findSkin(name) : null;
        if (part) skin.addSkin(part);
    }
    skeleton.setSkin(skin);
    skeleton.setupPoseSlots();
    const colour = ELEMENT[traits.element] ?? 0xffffff;
    for (const name of COAT) {
        skeleton.findSlot(name)?.pose.color.set(((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255, 1);
    }
};

/** The example's clips standing in for a pet's: it has no attack, cast, hurt or knock-out clip,
 *  so "aware" plays for both kinds of blow and the stage's own squash shows the rest. */
const play = (rig: SpineGameObject, clip: RigClip) => {
    const state = rig.animationState;
    const now = state.getTrack(0)?.animation?.name;
    if (clip === 'idle' && now !== 'idle') state.setAnimation(0, 'idle', true);
    if (clip === 'attack' || clip === 'cast') {
        state.setAnimation(0, 'aware', false);
        state.addAnimation(0, 'idle', true, 0);
    }
    if (clip === 'victory' && now !== 'dance') state.setAnimation(0, 'dance', true);
};

export function createEvalRigKit(): RigKit {
    return {
        plugin: { key: 'spine.SpinePlugin', plugin: SpinePlugin, mapping: 'spine' },
        preload(scene) {
            scene.load.spineSkeleton(DATA, DATA_URL);
            scene.load.spineAtlas(ATLAS, ATLAS_URL);
        },
        make(scene, pet: StagePet): PetRig | null {
            if (!pet.traits) return null;
            const traits = pet.traits;
            let rig: SpineGameObject;
            try {
                // Throws when the example's files did not load; the pet then stays a token.
                rig = scene.add.spine(0, 0, DATA, ATLAS);
            } catch {
                return null;
            }
            dress(rig, pet.key, traits);
            play(rig, 'idle');
            return {
                view: rig,
                fit(size, team) {
                    // About the token's height again, so the figure stands a little taller than it.
                    const scale = (size * 1.5) / HEIGHT;
                    // Build widens the body, as it fills out the painting's frame.
                    rig.setScale(scale * (0.92 + (traits.build / 99) * 0.2), scale);
                    rig.skeleton.scaleX = team === 0 ? 1 : -1;
                },
                play: (clip) => play(rig, clip),
                tint(colour) {
                    if (colour === null) rig.clearTint();
                    else rig.setTint(colour);
                },
            };
        },
    };
}
