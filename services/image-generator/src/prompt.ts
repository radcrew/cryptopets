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
 * Art version 5 (docs/plan-pet-rigs.md). It is version 1's style, the one the collection is
 * known by: a stylised creature with bold outlines, glowing eyes, its element's colours and a
 * finish by rarity. Three things differ from version 1, all so the pet can stand in a battle
 * and be rigged. It is painted on a flat white ground with nothing around it, which cutout.ts
 * removes, so what version 1 painted around the pet (embers, mist, an aura) is told as light
 * and marks on the pet itself, since anything loose around it would be cut away or be mistaken
 * for it. It faces left, so a battle can mirror one pet to face the other; the facing clause
 * leads the prompt, because a diffusion model weighs early words hardest, and the cut-out
 * mirrors a pet the model turned the wrong way anyway. And each of the eight body archetypes
 * is one of fifteen animals, picked by DNA (traits.ts). Versions 2 and 3 tried the same
 * cut-out with baby and then merely young animals, and both lost the collection's look.
 *
 * Wording and the safety filter. Phoenix refuses a prompt its filter reads as unsafe, and that
 * filter reads words, not intent: body words ("chest", "tummy", "skin", "wet sheen"), "baby" and
 * "infant" beside "human" in the negative prompt, or a menacing pose ("bared fangs") are what it
 * keys on. The tables below say the same thing in words it does not, and prompt.test.ts holds
 * them to a denylist. A refusal still happens, so the pipeline retries with plainer rungs of the
 * same prompt (`PROMPT_RUNGS`): without the archetype, then without the element, then only the
 * animal and the style.
 *
 * Art version 7 gives each pet a persona and a signature feature (traits.ts). Until then every
 * pet shared one "cute chibi collectible" line, so all of them came out as the same sweet
 * creature wearing a different animal's face, and none felt like anyone's own. The persona now
 * leads the prompt and decides the proportions, the expression and the mood, sweet or
 * formidable or unsettling, and the feature gives each pet one detail it is remembered by.
 */

import {
    ANIMAL_NAMES,
    BODY_NAMES,
    ELEMENT_NAMES,
    EYE_NAMES,
    FEATURE_NAMES,
    MARKING_NAMES,
    PERSONA_NAMES,
    RARITY_NAMES,
    type PetVisualTraits,
} from './traits.js';

/**
 * Each persona, indexed like PERSONA_NAMES: the word that leads the creature, its build and
 * expression, and the kind of art it is drawn as. Kept as plain lists so prompt.test.ts can hold
 * every phrase to the safety filter's words.
 */
const PERSONA_PROMPTS = [
    [
        'an adorable',
        'chibi proportions with an oversized round head and a small soft body, big glossy sparkling eyes, a delighted beaming expression',
        'cute collectible creature art, soft pastel highlights',
    ],
    [
        'a mighty',
        'a towering powerful heroic build, heavy armour plates and old battle scars, a proud fearless stance, a determined glare',
        'epic heroic creature art, dramatic low-angle lighting',
    ],
    [
        'an eerie',
        'a gaunt lanky build, stitched patchwork hide, mismatched hollow glowing eyes, a crooked unsettling grin',
        'creepy spooky creature art, ominous sickly neon glow',
    ],
    [
        'a regal',
        'a graceful slender build, flowing ornamental fins and silk ribbons, jewelled adornments, a calm noble gaze',
        'majestic fantasy creature art, elegant and refined',
    ],
    [
        'a feral',
        'a wild shaggy mane, jagged spikes along its back, scuffed claws, a fierce untamed look',
        'savage primal creature art, rough energetic linework',
    ],
    [
        'a cybernetic',
        'half chrome machine with exposed glowing circuitry, a robotic visor over one eye, segmented mechanical joints',
        'cyberpunk mecha creature art, chrome reflections',
    ],
    [
        'a mischievous',
        'a sly lopsided smirk, one ear bent, a playful crouched stance, a cheeky glint in its eyes',
        'cartoon trickster creature art, bouncy and expressive',
    ],
    [
        'an ancient',
        'a weathered stone-like hide covered in moss and carved glowing runes, crystal growths, wise old eyes',
        'mythic guardian creature art, timeless and grand',
    ],
] as const;

/** The detail each pet is remembered by, indexed like FEATURE_NAMES. Every one is joined to the
 *  pet, since the cut-out keeps only what touches it. */
const FEATURE_PROMPTS = [
    'a pair of glowing crystal horns',
    'a third glowing eye in the middle of its brow',
    'a long tail ending in a glowing lantern',
    'one mechanical robotic arm',
    'a cracked porcelain mask over half its face',
    'a tattered scarf streaming behind it',
    'a spiked collar',
    'tiny wings far too small for its body',
    'a row of glowing plates along its spine',
    'a crown of thorny vines on its head',
    'a large jewel set in its brow',
    'branching coral antlers',
    'a shell on its back with glowing vents',
    'stitched patchwork ears',
    'a tail ending in a curved blade',
    'a hood made of leaves',
] as const;

/** Palette and mood per element, indexed like ELEMENT_NAMES. The mood is on the creature:
 *  version 1 let it drift around the pet, which a cut-out cannot keep. */
const ELEMENT_PROMPTS = [
    'molten orange and ember red colours, glowing ember cracks and small flames along its body',
    'deep teal and aqua colours, rippling wave patterns and flowing water markings on its body',
    'electric yellow and violet colours, crackling lightning markings across its body',
    'verdant green and moss colours, leaves and curling vines growing on its body',
    'indigo and charcoal colours, smoky dark wisps trailing from its body',
    'starlit violet and cyan colours, glowing star specks and nebula markings on its body',
] as const;

/** What each body archetype is like, indexed like BODY_NAMES (= skill archetype): version 1's
 *  eight creatures, as the character every animal of the archetype shares. */
const BODY_PROMPTS = [
    'stocky and armour-plated with a broad shielded back',
    'carrying thick ridged armour',
    'slender and built for speed',
    'nimble with a sly narrow face',
    'hulking and powerful with heavy armoured shoulders and big claws',
    'mystic with glowing arcane sigils on its body',
    'radiant with long trailing plumes',
    'a fierce hunter with sharp fangs and a bristling ruff',
] as const;

/** The creature, indexed [body][animal] like ANIMAL_NAMES. */
const ANIMAL_PROMPTS = [
    [
        'a bear-like creature with little armour plates on its back and stubby legs',
        'a ox-like creature with tiny horns, a broad back and stubby legs',
        'a rhino-like creature with a small rounded horn and thick little legs',
        'a elephant-like creature with big floppy ears and a short curled trunk',
        'a hippo-like creature with a round snout and a barrel-shaped body',
        'a whale-like creature with a round chubby body, a wide smile, little flippers and a broad tail fluke',
        'a manatee-like creature with a plump round body, a whiskery snout and a round paddle tail',
        'a buffalo-like creature with wide curved little horns and a broad build',
        'a gorilla-like creature with big round arms and a gentle face',
        'a walrus-like creature with tiny tusks, whiskers and round flippers',
        'a moose-like creature with small velvety antlers and long legs',
        'a camel-like creature with a soft round hump and long lashes',
        'a panda-like creature with round black ears and eye patches',
        'a mammoth-like creature with woolly fur, tiny tusks and a curled trunk',
        'a polar bear-like creature with thick fluffy fur and round ears',
    ],
    [
        'a turtle-like creature with a big round ridged shell and tiny feet',
        'a crocodile-like creature with a short snout, bumpy back and a stubby tail',
        'a armadillo-like creature with a rounded banded shell and tiny paws',
        'a tortoise-like creature with a tall domed shell and stumpy legs',
        'a crab-like creature with a round shell and two small claws',
        'a snail-like creature with a spiral shell and little eye stalks',
        'a pangolin-like creature with overlapping scales and a curled tail',
        'a hedgehog-like creature with soft rounded spines and a tiny nose',
        'a lobster-like creature with a segmented shell and small claws',
        'a beetle-like creature with a shiny rounded wing case and little feelers',
        'a ladybug-like creature with a round spotted shell and tiny curly antennae',
        'a porcupine-like creature with a fan of soft quills',
        'a ankylosaurus-like creature with a plated back and a small club tail',
        'a hermit crab-like creature with a borrowed spiral shell and tiny claws',
        'a nautilus-like creature with a striped spiral shell and little curling tentacles',
    ],
    [
        'a fox-like creature with a huge fluffy tapered tail and big ears',
        'a horse-like creature with a fluffy mane, long legs and a swishing tail',
        'a rabbit-like creature with long ears, a round fluffy tail and big hind feet',
        'a deer-like creature with slender legs, big ears and tiny antler buds',
        'a cheetah-like creature with a slim spotted body and a long tail',
        'a squirrel-like creature with a huge bushy curled tail',
        'a antelope-like creature with slender legs and small curved horns',
        'a greyhound-like creature with a slim body, long legs and folded ears',
        'a hare-like creature with very long ears and long hind legs',
        'a zebra-like creature with bold stripes and a short upright mane',
        'a kangaroo-like creature with big hind feet, long ears and a long balancing tail',
        'a dolphin-like creature with a sleek curved body, a smiling beak and a tail fluke',
        'a otter-like creature with a sleek body, tiny ears and a long tapered tail',
        'a grasshopper-like creature with long folded jumping legs and long antennae',
        'a chipmunk-like creature with striped back, puffy cheeks and a fluffy tail',
    ],
    [
        'a cat-like creature with tufted ears, a round face and a curled tail',
        'a tiger-like creature with soft stripes, round ears and big paws',
        'a monkey-like creature with round ears, a long curled tail and nimble paws',
        'a raccoon-like creature with dark eye patches and a ringed tail',
        'a lynx-like creature with tufted ears and a short bobbed tail',
        'a weasel-like creature with a long slim body and bright eyes',
        'a lemur-like creature with a long ringed tail and wide eyes',
        'a octopus-like creature with a round head, big clever eyes and curling tentacles',
        'a mouse-like creature with big round ears and a thin tail',
        'a chameleon-like creature with a curled tail and a crested head',
        'a meerkat-like creature with a slim alert body and dark eye patches',
        'a ant-like creature with a shiny three-part body, bent antennae and small mandibles',
        'a red panda-like creature with a ringed fluffy tail and white face markings',
        'a anglerfish-like creature with a toothy grin and a glowing lantern on its head',
        'a gecko-like creature with big round toes and a plump tail',
    ],
    [
        'a bull-like creature with tiny horns, a stout body and little hooves',
        'a pig-like creature with a round snout, floppy ears and a curly tail',
        'a ram-like creature with small curled horns and a woolly coat',
        'a pufferfish-like creature with a round spiky body and tiny fins',
        'a goat-like creature with small horns and a little beard',
        'a lion-like creature with a fluffy starting mane and a tufted tail',
        'a badger-like creature with a striped face and stout little legs',
        'a wolverine-like creature with a stocky furry body and a bushy tail',
        'a stout black marsupial-like creature with round ears, a broad head and a white collar stripe',
        'a hyena-like creature with round ears and a spotted coat',
        'a bulldog-like creature with a wrinkled face and a stocky build',
        'a warthog-like creature with tiny tusks and a tufted tail',
        'a bee-like creature with a fuzzy striped body and little wings',
        'a komodo dragon-like creature with a long body covered in rough scales and a long heavy tail',
        'a donkey-like creature with long ears and a fluffy forelock',
    ],
    [
        'a owl-like creature with fluffy plumage and big ear tufts',
        'a eagle-like creature with fluffy feathers, a small hooked beak and little wings',
        'a crane-like creature with long legs, a slender neck and fluffy down',
        'a raven-like creature with glossy feathers and a strong little beak',
        'a parrot-like creature with a curved beak and bright wing feathers',
        'a heron-like creature with long legs and a head plume',
        'a falcon-like creature with sharp little wings and a small hooked beak',
        'a narwhal-like creature with a plump speckled body and one long spiral tusk',
        'a luna moth-like creature with long-tailed pale green wings and feathery antennae',
        'a pelican-like creature with a big pouched beak',
        'a manta ray-like creature with wide wing-like fins and a gentle smile',
        'a toucan-like creature with a huge colourful beak',
        'a penguin-like creature with a round body and tiny flippers',
        'a peacock-like creature with a small fan of eyed tail feathers and a crest',
        'a ibis-like creature with a long curved beak and slender legs',
    ],
    [
        'a phoenix-like creature with small fluffy wings and long tail feathers',
        'a rooster-like creature with a small red comb, a ruff of neck feathers and tail feathers',
        'a duck-like creature with a flat beak, tiny wings and webbed feet',
        'a butterfly-like creature with big patterned wings and curled feelers',
        'a frog-like creature with big round eyes and springy legs',
        'a hummingbird-like creature with a long thin beak and tiny blurred wings',
        'a jellyfish-like creature with a round glossy bell and long ribbon tentacles',
        'a firefly-like creature with little wings and a softly glowing tail lantern',
        'a starfish-like creature with five plump bumpy arms and a cheerful face',
        'a canary-like creature with a small round fluffy body',
        'a flamingo-like creature with long thin legs and a curved neck',
        'a dove-like creature with soft folded wings and a small beak',
        'a koi-like creature with flowing frilly fins and bright patches',
        'a axolotl-like creature with feathery gills and a wide smile',
        'a dragonfly-like creature with four clear wings and a long slim tail',
    ],
    [
        'a wolf-like creature with a big neck ruff and one small fang showing',
        'a panther-like creature with a sleek coat, round ears and a long tail',
        'a bat-like creature with big ears, a fluffy collar of fur and small folded wings',
        'a husky-like creature with a two-tone face and a curled fluffy tail',
        'a coyote-like creature with big pointed ears and a bushy tail',
        'a jaguar-like creature with a rosette-spotted coat and big paws',
        'a snake-like creature with a coiled body and a tiny forked tongue',
        'a vulture-like creature with a fluffy neck ruff and broad little wings',
        'a scorpion-like creature with two big pincers and a tail curled over its back',
        'a piranha-like creature with a round body and a big toothy underbite',
        'a velociraptor-like creature with a feathered crest and a long tail',
        'a praying mantis-like creature with folded spiked front arms and a triangle head',
        'a spider-like creature with eight short legs and big round eyes',
        'a shark-like creature with a tall back fin and a wide smile',
        'a crow-like creature with glossy feathers and a sturdy beak',
    ],
] as const;

const PATTERN_PROMPTS = [
    'a smooth solid coat',
    'a spotted coat',
    'a striped coat',
    'a two-tone patched coat',
    'a dappled gradient coat',
] as const;

/** Only the eyes' shape: what they say is the persona's. */
const EYE_PROMPTS = [
    'large round eyes',
    'sharp narrowed eyes',
    'heavy-lidded eyes',
    'wide blazing eyes',
] as const;

const MARKING_PROMPTS = [
    'no facial markings',
    'a dark band across the eyes',
    'a bright blaze running down the muzzle',
    'round glowing spots on the cheeks',
    'a crown-shaped marking on the brow',
] as const;

/** Finish per rarity tier, indexed like RARITY_NAMES (aura). On the creature, not around it. */
const AURA_PROMPTS = [
    'plain matte finish',
    'a faint rim light along its edges',
    'softly glowing markings',
    'ornate luminous markings and small glowing gems',
    'brilliant glowing markings, gilded ornamental armour pieces and glowing runes on its body',
] as const;

/** The pose, first in every prompt. Facing left, so a battle can stand two pets face to face
 *  by mirroring one of them. Left and not right because it is the way the model draws a profile
 *  unasked: told "facing right", seven of eight test pets faced left anyway. */
const FACING = 'side view of a creature facing left, full body, standing, body and head turned to the left, looking to the left, single subject';

/** Fixed style contract. Every pet shares it so a collection reads as one set
 *  instead of eight unrelated art styles. The flat white ground is what cutout.ts
 *  cuts away; "sticker" is deliberately absent, because it draws a white border
 *  round the pet that the cut-out cannot tell from fur. */
const STYLE = [
    'collectible creature character',
    'clean stylised game art, crisp bold outlines, dramatic neon rim lighting, rich saturated colours',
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
    'facing right, looking right, front view, facing the viewer, back view',
    'background scenery, ground, floor, cast shadow, drop shadow, reflection, vignette, gradient background, dark background',
    'floating particles, detached sparks, loose embers, smoke cloud, halo behind the creature',
    'plush toy, nursery',
].join(', ');

/** Every table and fixed phrase that decides what a pet looks like, for the test that demands an
 *  ART_VERSION bump whenever any of it changes (artVersionGuard.test.ts). */
export const PET_PROMPT_SOURCE = {
    PERSONA_PROMPTS,
    FEATURE_PROMPTS,
    ELEMENT_PROMPTS,
    BODY_PROMPTS,
    ANIMAL_PROMPTS,
    PATTERN_PROMPTS,
    EYE_PROMPTS,
    MARKING_PROMPTS,
    AURA_PROMPTS,
    FACING,
    STYLE,
    NEGATIVE_PROMPT,
} as const;

/**
 * Rungs of the same prompt, plainer each time, for a pet whose prompt the model's safety filter
 * refused: 0 is the whole prompt, 1 drops the archetype's character, 2 drops the element's
 * phrase, the persona's build and the feature as well, and 3 is only the persona's word, the
 * animal and the style. The pipeline climbs them in order and
 * records the rung a picture was painted from in its manifest.
 */
export const PROMPT_RUNGS = 4;

/** SDXL takes a uint32-ish seed; DNA is 16 digits, so fold it down. */
const SEED_MODULUS = 2_147_483_647n;

export interface PetPromptSpec {
    prompt: string;
    negativePrompt: string;
    /** Stable per-pet seed, derived from DNA. */
    seed: number;
}

export interface PetPromptOptions {
    /** 0 to PROMPT_RUNGS - 1; see PROMPT_RUNGS. */
    rung?: number;
    /** Added to the seed, so a painting the cut-out could not read can be painted again with a
     *  different composition while staying a pure function of the DNA. */
    attempt?: number;
}

const buildDescriptor = (value: number, options: readonly string[]): string => options[value]!;

/** The persona leads, right after the pose, since a diffusion model weighs early words hardest:
 *  it decides what kind of creature this is, and the rest dresses it. Eye glow is from the INT
 *  gene (0-99). The persona's build replaces the old girth from the HP gene, which made every
 *  pet one of three sizes of the same creature. */
const buildPrompt = (traits: PetVisualTraits, rung: number): string => {
    const [lead, build, art] = PERSONA_PROMPTS[traits.persona]!;
    const glow = traits.spark < 50 ? 'a soft inner glow' : 'an intense inner glow';
    // "an eerie fox-like creature with ...": the persona's word in place of the animal's article.
    const creature = `${lead} ${ANIMAL_PROMPTS[traits.body]![traits.animal]!.replace(/^an? /, '')}`;

    if (rung >= 3) return [FACING, creature, STYLE].join(', ');
    return [
        FACING,
        rung >= 1 ? creature : `${creature}, ${buildDescriptor(traits.body, BODY_PROMPTS)}`,
        ...(rung >= 2 ? [] : [build, FEATURE_PROMPTS[traits.feature]!]),
        buildDescriptor(traits.pattern, PATTERN_PROMPTS),
        `${buildDescriptor(traits.eyes, EYE_PROMPTS)} with ${glow}`,
        buildDescriptor(traits.marking, MARKING_PROMPTS),
        ...(rung >= 2
            ? []
            : [`${ELEMENT_NAMES[traits.element]!.toLowerCase()} elemental creature, ${buildDescriptor(traits.element, ELEMENT_PROMPTS)}`]),
        buildDescriptor(traits.aura, AURA_PROMPTS),
        art,
        STYLE,
    ].join(', ');
};

/** Fold DNA into a seed. Uses the whole DNA rather than the cosmetic pair alone
 *  so two pets that share cosmetics still get different compositions. */
export const seedFromDna = (dna: bigint): number => Number(((dna % SEED_MODULUS) + SEED_MODULUS) % SEED_MODULUS);

export const buildPetPrompt = (traits: PetVisualTraits, dna: bigint, options: PetPromptOptions = {}): PetPromptSpec => {
    const rung = Math.min(Math.max(0, Math.trunc(options.rung ?? 0)), PROMPT_RUNGS - 1);
    return {
        prompt: buildPrompt(traits, rung),
        negativePrompt: NEGATIVE_PROMPT,
        // Folded again so seed plus attempt stays inside the range the model accepts.
        seed: (seedFromDna(dna) + Math.max(0, Math.trunc(options.attempt ?? 0))) % Number(SEED_MODULUS),
    };
};

/** Short human-facing summary of a pet's look, for metadata `description` and
 *  for logs where the full prompt is too long to be useful. */
export const summarisePet = (traits: PetVisualTraits): string =>
    `${RARITY_NAMES[traits.aura]!} ${PERSONA_NAMES[traits.persona]!} ${ELEMENT_NAMES[traits.element]!}`
    + ` ${ANIMAL_NAMES[traits.body]![traits.animal]!} (${BODY_NAMES[traits.body]!})`
    + ` with ${FEATURE_NAMES[traits.feature]!.toLowerCase()},`
    + ` ${PATTERN_PROMPTS[traits.pattern]!},`
    + ` ${EYE_NAMES[traits.eyes]!.toLowerCase()} eyes,`
    + ` and ${MARKING_NAMES[traits.marking]! === 'None' ? 'no markings' : `a ${MARKING_NAMES[traits.marking]!.toLowerCase()} marking`}.`;
