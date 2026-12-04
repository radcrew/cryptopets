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
 * flexes or looms. Each of the eight body archetypes is one of fifteen animals, picked by DNA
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
        'a baby bear with little armour plates on its back and stubby legs',
        'a baby ox with tiny horns, a broad back and stubby legs',
        'a baby rhino with a small rounded horn and thick little legs',
        'a baby elephant with big floppy ears and a short curled trunk',
        'a baby hippo with a round snout and a barrel tummy',
        'a baby bison with a shaggy hump and tiny horns',
        'a baby yak with a long shaggy coat and small horns',
        'a baby buffalo with wide curved little horns and a broad chest',
        'a baby gorilla with big round arms and a gentle face',
        'a baby walrus with tiny tusks, whiskers and round flippers',
        'a baby moose with small velvety antlers and long legs',
        'a baby camel with a soft round hump and long lashes',
        'a baby panda with round black ears and eye patches',
        'a baby mammoth with woolly fur, tiny tusks and a curled trunk',
        'a baby polar bear with thick fluffy fur and round ears',
    ],
    [
        'a baby turtle with a big round ridged shell and tiny feet',
        'a baby crocodile with a short snout, bumpy back and a stubby tail',
        'a baby armadillo with a rounded banded shell and tiny paws',
        'a baby tortoise with a tall domed shell and stumpy legs',
        'a baby crab with a round shell and two small claws',
        'a baby snail with a spiral shell and little eye stalks',
        'a baby pangolin with overlapping scales and a curled tail',
        'a baby hedgehog with soft rounded spines and a tiny nose',
        'a baby lobster with a segmented shell and small claws',
        'a baby beetle with a shiny rounded wing case and little feelers',
        'a baby alligator with a wide snout and a ridged tail',
        'a baby porcupine with a fan of soft quills',
        'a baby ankylosaurus with a plated back and a small club tail',
        'a baby hermit crab with a borrowed spiral shell and tiny claws',
        'a baby iguana with a row of soft back spikes and a long tail',
    ],
    [
        'a baby fox with a huge fluffy tapered tail and big ears',
        'a baby horse with a fluffy mane, long legs and a swishing tail',
        'a baby rabbit with long ears, a round fluffy tail and big hind feet',
        'a baby deer with slender legs, big ears and tiny antler buds',
        'a baby cheetah with a slim spotted body and a long tail',
        'a baby squirrel with a huge bushy curled tail',
        'a baby antelope with slender legs and small curved horns',
        'a baby greyhound with a slim body, long legs and folded ears',
        'a baby hare with very long ears and long hind legs',
        'a baby zebra with bold stripes and a short upright mane',
        'a baby kangaroo with big hind feet, a strong tail and a pouch',
        'a baby gazelle with slender legs and small ringed horns',
        'a baby otter with a sleek body, tiny ears and a thick tail',
        'a baby ferret with a long slim body and a masked face',
        'a baby chipmunk with striped back, puffy cheeks and a fluffy tail',
    ],
    [
        'a baby cat with tufted ears, a round face and a curled tail',
        'a baby tiger with soft stripes, round ears and big paws',
        'a baby monkey with round ears, a curled tail and tiny hands',
        'a baby raccoon with a masked face and a ringed tail',
        'a baby lynx with tufted ears and a short bobbed tail',
        'a baby weasel with a long slim body and bright eyes',
        'a baby lemur with a long ringed tail and wide eyes',
        'a baby leopard with a spotted coat and a long tail',
        'a baby mouse with big round ears and a thin tail',
        'a baby chameleon with a curled tail and a crested head',
        'a baby meerkat with an upright pose and dark eye patches',
        'a baby mongoose with a slim body and a bushy tail',
        'a baby red panda with a ringed fluffy tail and white face markings',
        'a baby jackal with big pointed ears and a slim muzzle',
        'a baby gecko with big round toes and a plump tail',
    ],
    [
        'a baby bull with tiny horns, round tummy and little hooves',
        'a baby pig with a round snout, floppy ears and a curly tail',
        'a baby ram with small curled horns and a woolly coat',
        'a baby boar with tiny tusks and a bristly back',
        'a baby goat with small horns and a little beard',
        'a baby lion with a fluffy starting mane and a tufted tail',
        'a baby badger with a striped face and stout little legs',
        'a baby wolverine with a stocky furry body and a bushy tail',
        'a baby tasmanian devil with round ears and a stout dark body',
        'a baby hyena with round ears and a spotted coat',
        'a baby bulldog with a wrinkled face and a stocky chest',
        'a baby warthog with tiny tusks and a tufted tail',
        'a baby baboon with a long muzzle and a fluffy cape of fur',
        'a baby komodo dragon with a long body, scaly skin and a thick tail',
        'a baby donkey with long ears and a fluffy forelock',
    ],
    [
        'a baby owl with fluffy plumage and big ear tufts',
        'a baby eagle with fluffy feathers, a small hooked beak and little wings',
        'a baby crane with long legs, a slender neck and fluffy down',
        'a baby raven with glossy feathers and a strong little beak',
        'a baby parrot with a curved beak and bright wing feathers',
        'a baby heron with long legs and a head plume',
        'a baby falcon with sharp little wings and a small hooked beak',
        'a baby swan with a long curved neck and fluffy down',
        'a baby stork with long legs and a long straight beak',
        'a baby pelican with a big pouched beak',
        'a baby hawk with broad little wings and a banded tail',
        'a baby toucan with a huge colourful beak',
        'a baby penguin with a round tummy and tiny flippers',
        'a baby peacock with a small fan of eyed tail feathers and a crest',
        'a baby ibis with a long curved beak and slender legs',
    ],
    [
        'a baby phoenix with small fluffy wings and long tail feathers',
        'a baby rooster with a small red comb, fluffy chest and tail feathers',
        'a baby duck with a flat beak, tiny wings and webbed feet',
        'a baby butterfly with big patterned wings and curled feelers',
        'a baby frog with big round eyes and springy legs',
        'a baby hummingbird with a long thin beak and tiny blurred wings',
        'a baby chicken with a fluffy round body and a tiny comb',
        'a baby goose with a long neck and wide webbed feet',
        'a baby robin with a round bright chest',
        'a baby canary with a small round fluffy body',
        'a baby flamingo with long thin legs and a curved neck',
        'a baby dove with soft folded wings and a small beak',
        'a baby sparrow with a round streaked body and a tiny beak',
        'a baby axolotl with feathery gills and a wide smile',
        'a baby dragonfly with four clear wings and a long slim tail',
    ],
    [
        'a baby wolf with a big neck ruff and a tiny fang peeking out',
        'a baby panther with a sleek coat, round ears and a long tail',
        'a baby bat with big ears, fluffy chest and small folded wings',
        'a baby husky with a masked face and a curled fluffy tail',
        'a baby coyote with big pointed ears and a bushy tail',
        'a baby jaguar with a rosette-spotted coat and big paws',
        'a baby snake with a coiled body and a tiny forked tongue',
        'a baby vulture with a fluffy neck ruff and broad little wings',
        'a baby dingo with upright ears and a sandy coat',
        'a baby puma with a plain sleek coat and a long thick tail',
        'a baby velociraptor with a feathered crest and a long tail',
        'a baby stoat with a long slim body and a dark tail tip',
        'a baby spider with eight short legs and big round eyes',
        'a baby shark with a tall back fin and a wide smile',
        'a baby crow with glossy feathers and a sturdy beak',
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
