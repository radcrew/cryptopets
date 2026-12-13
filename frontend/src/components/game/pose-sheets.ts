import type { PetVisualTraits } from '@shared/core';

import crabAttack from '@assets/pets/crab/attack.webp';
import crabDefeated from '@assets/pets/crab/defeated.webp';
import crabHurt from '@assets/pets/crab/hurt.webp';
import crabIdle from '@assets/pets/crab/idle.webp';
import crabVictory from '@assets/pets/crab/victory.webp';
import foxAttack from '@assets/pets/fox/attack.webp';
import foxDefeated from '@assets/pets/fox/defeated.webp';
import foxHurt from '@assets/pets/fox/hurt.webp';
import foxIdle from '@assets/pets/fox/idle.webp';
import foxVictory from '@assets/pets/fox/victory.webp';
import owlAttack from '@assets/pets/owl/attack.webp';
import owlDefeated from '@assets/pets/owl/defeated.webp';
import owlHurt from '@assets/pets/owl/hurt.webp';
import owlIdle from '@assets/pets/owl/idle.webp';
import owlVictory from '@assets/pets/owl/victory.webp';

/**
 * The preset pets' pose sheets (docs/plan-sky-islands.md, Preset pets): a species drawn once in a
 * few poses, shared by every pet of that species. The pictures are made by `scripts/sky-art/`
 * (assets.json lists each pose), all on one frame, facing left, so every pose of a species stands
 * at one scale on one footline. A species without a sheet keeps each pet's own painting.
 */
export const POSES = ['idle', 'attack', 'hurt', 'defeated', 'victory'] as const;
export type Pose = (typeof POSES)[number];

export type PoseSheet = {
    /** Which animal it is, as a pet's traits number it: its body archetype and its animal within
     *  it (`PET_ANIMALS[body][animal]` in @shared/core). The numbers, not the names, are read here,
     *  so the stage's chunk does not take in the shared package for a table of names; both are held
     *  by contracts/test-vectors/pet-visual-traits.json. */
    animal: readonly [body: number, animal: number];
    /** The pictures' frame, square, in pixels. */
    frame: number;
    poses: Readonly<Record<Pose, string>>;
    /** Measured off the defeated pose, as fractions of the frame: where the tears start (its two
     *  eyes) and the ring over its head the dizzy stars circle. */
    cry: {
        eyes: readonly [readonly [number, number], readonly [number, number]];
        halo: { x: number; y: number; rx: number; ry: number };
    };
};

const SHEETS: Readonly<Record<string, PoseSheet>> = {
    fox: {
        animal: [2, 0],
        frame: 768,
        poses: { idle: foxIdle, attack: foxAttack, hurt: foxHurt, defeated: foxDefeated, victory: foxVictory },
        cry: { eyes: [[0.271, 0.493], [0.441, 0.514]], halo: { x: 0.402, y: 0.327, rx: 0.176, ry: 0.047 } },
    },
    owl: {
        animal: [5, 0],
        frame: 768,
        poses: { idle: owlIdle, attack: owlAttack, hurt: owlHurt, defeated: owlDefeated, victory: owlVictory },
        cry: { eyes: [[0.327, 0.417], [0.535, 0.41]], halo: { x: 0.48, y: 0.205, rx: 0.19, ry: 0.045 } },
    },
    crab: {
        animal: [1, 4],
        frame: 768,
        poses: { idle: crabIdle, attack: crabAttack, hurt: crabHurt, defeated: crabDefeated, victory: crabVictory },
        cry: { eyes: [[0.397, 0.5], [0.543, 0.514]], halo: { x: 0.5, y: 0.39, rx: 0.17, ry: 0.045 } },
    },
};

/** The pose sheet of a pet's species, from its traits, or null when its species has none yet. */
export const poseSheetFor = (traits: PetVisualTraits | undefined): { species: string; sheet: PoseSheet } | null => {
    if (!traits) return null;
    const found = Object.entries(SHEETS).find(([, sheet]) => sheet.animal[0] === traits.body && sheet.animal[1] === traits.animal);
    return found ? { species: found[0], sheet: found[1] } : null;
};
