// How a pet's traits look on a rig drawn in code (docs/plan-pet-rigs.md): its palette, coat
// pattern, eyes, marking, rarity finish and build. Pure, so the same DNA always draws the same pet.
import type { PetVisualTraits } from '@shared/core';

/** A coat's colours, as canvas colour strings. */
export type Palette = {
    /** The main coat. */
    coat: string;
    /** The coat in shadow, and the far legs. */
    shade: string;
    /** Belly, muzzle, chest and the tail's tip. */
    light: string;
    /** Paws, ear tips, nose and pattern marks. */
    trim: string;
    /** Eyes, the aura, a crown marking. */
    accent: string;
    /** The element's glowing marks and particles, bright enough to read as light. */
    glow: string;
};

/** One palette per element, from the words the paintings are prompted with: Fire molten orange
 *  and ember red, Water deep teal and aqua, Electric yellow and violet, Nature verdant green and
 *  moss, Shadow indigo and charcoal, Cosmic starlit violet and cyan. */
export const PALETTES: readonly Palette[] = [
    { coat: '#ff7b3d', shade: '#c44a22', light: '#ffd9ae', trim: '#7a2414', accent: '#ffd25a', glow: '#ffe68a' },
    { coat: '#36b5c8', shade: '#1d7a93', light: '#c9f5ef', trim: '#0f4a63', accent: '#7df0ff', glow: '#8ff8ff' },
    { coat: '#ffd23f', shade: '#d39a1c', light: '#fff5c4', trim: '#6b3fb8', accent: '#b58cff', glow: '#e2ccff' },
    { coat: '#69c267', shade: '#3f8a45', light: '#dcf5bf', trim: '#2c5a2e', accent: '#c4ef6e', glow: '#efffb8' },
    { coat: '#5c5585', shade: '#38335a', light: '#bdb6dc', trim: '#1f1b33', accent: '#a493f0', glow: '#c39bff' },
    { coat: '#8b68ff', shade: '#5a43c2', light: '#e6dcff', trim: '#2e2280', accent: '#7dd6ff', glow: '#a6f0ff' },
];

export type RigLook = {
    palette: Palette;
    /** 0-5, the element: Fire, Water, Electric, Nature, Shadow, Cosmic. Picks its glowing marks. */
    element: number;
    /** 0-4: Solid, Spotted, Striped, Patched, Dappled. */
    pattern: number;
    /** 0-3: Round, Sharp, Sleepy, Blazing. */
    eyes: number;
    /** 0-4: None, Mask, Blaze, Cheeks, Crown. */
    marking: number;
    /** 0-4, rarity: Common to Legendary. */
    aura: number;
    /** How much wider the body is than a slight one: 0.9 to 1.15, from the build gene. */
    girth: number;
    /** 0 to 1, how strongly the eyes glow, from the spark gene. */
    glow: number;
    /** A number from the traits that places fur strokes and marks, so a pet is drawn the same way
     *  every time and two pets with different genes are drawn a little differently. */
    seed: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const rigLook = (traits: PetVisualTraits): RigLook => ({
    palette: PALETTES[clamp(traits.element, 0, PALETTES.length - 1)]!,
    element: clamp(traits.element, 0, PALETTES.length - 1),
    pattern: clamp(traits.pattern, 0, 4),
    eyes: clamp(traits.eyes, 0, 3),
    marking: clamp(traits.marking, 0, 4),
    aura: clamp(traits.aura, 0, 4),
    girth: 0.9 + (clamp(traits.build, 0, 99) / 99) * 0.25,
    glow: clamp(traits.spark, 0, 99) / 99,
    seed:
        (((traits.element * 7 + traits.pattern) * 11 + traits.eyes * 13 + traits.marking) * 101 + traits.build) * 97 +
        traits.spark,
});
