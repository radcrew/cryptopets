/**
 * Traits -> text-to-image prompt. Pure and deterministic: the same pet always
 * produces the same prompt string, negative prompt, and seed, so a generated
 * image can be re-derived from DNA alone rather than only from whatever the
 * model happened to return the first time.
 *
 * Determinism stops at this module's edge. Diffusion output is reproducible for
 * a fixed (model, prompt, seed, size, steps) tuple *on one model version*, and
 * not across versions or providers, so a pet's art is authoritative only once
 * cached (see store.ts). This file's job is to make the input side stable.
 *
 * No LLM writes the prompt. An LLM would reintroduce nondeterminism and a
 * second inference cost for something a lookup table does exactly.
 *
 * Art version 2 (docs/plan-pet-rigs.md). Version 1 painted each pet in a scene: a dark
 * vignette, its element's embers or splashes around it, an aura by rarity. Version 2 paints the
 * pet alone on a flat white ground, which cutout.ts removes, so the art is a transparent picture
 * of the pet that can stand in a battle and be rigged. Two things follow. An element gives the
 * pet its colours only, and rarity no aura, because anything painted around the pet cannot be
 * told from it when the ground is cut away; the game draws those effects live instead. And the
 * creatures are told as babies: a pet is something to be fond of, so nothing here snarls,
 * flexes or looms. Each of the eight body archetypes is one of three animals, picked by DNA
 * (traits.ts), and every pet faces right.
 */

import {
    ANIMAL_NAMES,
    BODY_NAMES,
    ELEMENT_NAMES,
    EYE_NAMES,
    MARKING_NAMES,
    RARITY_NAMES,
    type PetVisualTraits,
} from './traits.js';

/** Palette per element, indexed like ELEMENT_NAMES. */
const ELEMENT_PROMPTS = [
    'molten orange and ember red colours',
    'deep teal and aqua colours',
    'electric yellow and violet colours',
    'verdant green and moss colours',
    'indigo and charcoal colours',
    'starlit violet and cyan colours',
] as const;

/** The creature, indexed [body][animal] like ANIMAL_NAMES. Each row keeps its archetype's
 *  character (sturdy, shelled, quick, sly, headstrong, wise, bright-feathered, fanged), told as
 *  a baby animal. */
const ANIMAL_PROMPTS = [
    [
        'a chubby baby bear cub with little armour plates on its back and stubby legs',
        'a chubby baby ox calf with tiny horns, a broad back and stubby legs',
        'a chubby baby rhino calf with a small rounded horn and thick little legs',
    ],
    [
        'a baby turtle with a big round ridged shell and tiny feet',
        'a baby crocodile hatchling with a short snout, bumpy back and a stubby tail',
        'a baby armadillo with a rounded banded shell and tiny paws',
    ],
    [
        'a baby fox with a huge fluffy tapered tail and big ears',
        'a baby horse foal with a fluffy mane, long legs and a swishing tail',
        'a baby rabbit with long ears, a round fluffy tail and big hind feet',
    ],
    [
        'a kitten with tufted ears, a round face and a curled tail',
        'a baby tiger cub with soft stripes, round ears and big paws',
        'a baby monkey with round ears, a curled tail and tiny hands',
    ],
    [
        'a chubby baby bull calf with tiny horns, round tummy and little hooves',
        'a chubby baby pig with a round snout, floppy ears and a curly tail',
        'a fluffy baby ram lamb with small curled horns and a woolly coat',
    ],
    [
        'a round baby owl with fluffy plumage and big ear tufts',
        'a baby eagle chick with fluffy feathers, a small hooked beak and little wings',
        'a baby crane chick with long legs, a slender neck and fluffy down',
    ],
    [
        'a baby phoenix chick with small fluffy wings and long tail feathers',
        'a baby rooster chick with a small red comb, fluffy chest and tail feathers',
        'a fluffy baby duckling with a flat beak, tiny wings and webbed feet',
    ],
    [
        'a fluffy wolf puppy with a big neck ruff and a tiny fang peeking out',
        'a baby panther cub with a sleek coat, round ears and a long tail',
        'a baby bat pup with big ears, fluffy chest and small folded wings',
    ],
] as const;

const PATTERN_PROMPTS = [
    'a smooth solid coat',
    'a spotted coat',
    'a striped coat',
    'a two-tone patched coat',
    'a dappled gradient coat',
] as const;

/** Four different looks, all of them friendly. Indexed like EYE_NAMES. */
const EYE_PROMPTS = [
    'huge round sparkling eyes',
    'big bright almond-shaped eyes with a playful look',
    'big sleepy half-closed eyes',
    'huge shining eyes with a warm glow',
] as const;

const MARKING_PROMPTS = [
    'no facial markings',
    'a dark mask across the eyes',
    'a bright blaze running down the muzzle',
    'rounded blush patches on the cheeks',
    'a crown-shaped marking on the brow',
] as const;

/** Fixed style contract. Every pet shares it so a collection reads as one set
 *  instead of eight unrelated art styles. The flat white ground is what cutout.ts
 *  cuts away; "sticker" is deliberately absent, because it draws a white border
 *  round the pet that the cut-out cannot tell from fur. */
const STYLE = [
    'adorable kawaii chibi baby creature, mascot character, collectible pet',
    'oversized head, small round body, short limbs, happy friendly expression, gentle smile',
    // Facing right, so a battle can stand two pets face to face by mirroring the rival's.
    'full body, standing, side view facing right, body and head turned to the right, looking to the right, single subject',
    'clean stylised game art, crisp bold dark outlines, soft even lighting',
    'isolated on a plain flat pure white background, game sprite, character art',
    'high detail, 1:1 square composition',
].join(', ');

/** Kept in sync with STYLE: whatever STYLE promises, this forbids the opposite. */
const NEGATIVE_PROMPT = [
    'text, letters, watermark, signature, logo',
    'human, humanoid, person, face closeup',
    'multiple creatures, duplicate subject, extra limbs, extra heads',
    'cropped, out of frame, cut off',
    'blurry, low quality, jpeg artifacts, noisy',
    'photorealistic, photograph, 3d render',
    'sticker, white border, white outline, die-cut border, frame',
    'facing left, looking left, front view, facing the viewer, back view',
    'scary, angry, snarling, growling, menacing, aggressive, muscular, abs, realistic anatomy, adult proportions, sharp teeth',
    'background scenery, ground, floor, cast shadow, drop shadow, reflection',
    'fire, flames, water splash, smoke, sparks, particles, glow, aura, halo, vignette, gradient background, dark background',
].join(', ');

/** SDXL takes a uint32-ish seed; DNA is 16 digits, so fold it down. */
const SEED_MODULUS = 2_147_483_647n;

export interface PetPromptSpec {
    prompt: string;
    negativePrompt: string;
    /** Stable per-pet seed, derived from DNA. */
    seed: number;
}

const buildDescriptor = (value: number, options: readonly string[]): string => options[value]!;

/** Body girth from the HP gene (0-99). Rarity (aura) and the INT gene's glow (spark) are
 *  not in the prompt any more: both were light around the pet, which version 2 leaves to
 *  the game. They still key the art (store.ts) and reach metadata and the rig. */
const buildPrompt = (traits: PetVisualTraits): string => {
    const girth = traits.build < 33 ? 'slight wiry frame' : traits.build < 67 ? 'sturdy frame' : 'heavyset frame';

    return [
        ANIMAL_PROMPTS[traits.body]![traits.animal]!,
        `a ${girth}`,
        buildDescriptor(traits.pattern, PATTERN_PROMPTS),
        buildDescriptor(traits.eyes, EYE_PROMPTS),
        buildDescriptor(traits.marking, MARKING_PROMPTS),
        `${ELEMENT_NAMES[traits.element]!.toLowerCase()} elemental creature, ${buildDescriptor(traits.element, ELEMENT_PROMPTS)}`,
        STYLE,
    ].join(', ');
};

/** Fold DNA into a seed. Uses the whole DNA rather than the cosmetic pair alone
 *  so two pets that share cosmetics still get different compositions. */
export const seedFromDna = (dna: bigint): number => Number(((dna % SEED_MODULUS) + SEED_MODULUS) % SEED_MODULUS);

export const buildPetPrompt = (traits: PetVisualTraits, dna: bigint): PetPromptSpec => ({
    prompt: buildPrompt(traits),
    negativePrompt: NEGATIVE_PROMPT,
    seed: seedFromDna(dna),
});

/** Short human-facing summary of a pet's look, for metadata `description` and
 *  for logs where the full prompt is too long to be useful. */
export const summarisePet = (traits: PetVisualTraits): string =>
    `${RARITY_NAMES[traits.aura]!} ${ELEMENT_NAMES[traits.element]!} ${ANIMAL_NAMES[traits.body]![traits.animal]!} (${BODY_NAMES[traits.body]!})`
    + ` with ${PATTERN_PROMPTS[traits.pattern]!.replace(/^a /, '')},`
    + ` ${EYE_NAMES[traits.eyes]!.toLowerCase()} eyes,`
    + ` and ${MARKING_NAMES[traits.marking]! === 'None' ? 'no markings' : `a ${MARKING_NAMES[traits.marking]!.toLowerCase()} marking`}.`;
