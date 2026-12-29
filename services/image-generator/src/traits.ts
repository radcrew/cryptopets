/**
 * Deterministic visual-trait derivation for pet NFT art
 * (docs/plan-future-features-roadmap.md §9). Pure integer math over the same
 * DNA the combat sim reads (16 digits for painted Solana pets, 24 for 3.0 EVM pets), so a pet's
 * art is reproducible from (dna, rarity, speciesId) alone: nothing is stored, nothing is inferred.
 * The 3.0 pets' composed pictures read their own subset, `deriveComposedTraits`, below.
 *
 * Digit-pair budget. The canonical layout lives in
 * contracts/ethereum/src/DnaLib.sol; `digitPair` below is re-implemented rather
 * than imported from @shared/core so this service stays deployable on its own,
 * with no monorepo package as a build dependency. It is two-digit slicing of a
 * decimal number, not combat math, so there is nothing here to drift.
 *
 *   pair 0     element gene  -> palette family (element = pair0 % 6)
 *   pairs 1-5  combat genes  -> proportions only (build, spark); pair 5, mixed with others,
 *                               also gives the persona and the signature feature
 *   pair 6     species pair  -> body archetype when speciesId is absent (v1/Solana),
 *                               and, mixed with pairs 2 and 3, which of its fifteen animals
 *   pair 7     cosmetic pair -> pattern / eyes / marking, decomposed 5 x 4 x 5 = 100
 *
 * Traits are plain indices; palette and geometry live elsewhere so this
 * derivation stays portable if Solidity or Rust ever needs the same trait
 * vector (roadmap §9's cross-chain parity note).
 */

/** Body archetypes, indexed to match the game's 8 passive skill archetypes
 *  (body = speciesId % 8), so a pet's silhouette reads as its skill. The pairing
 *  is checked against shared/src/utils/pets/skills.ts in traitAlignment.test.ts:
 *  a reorder on either side would otherwise draw a Phoenix with the Tank skill
 *  and fail nothing. */
export const BODY_NAMES = [
    'Bulwark',
    'Shelled',
    'Sleek',
    'Sly',
    'Brute',
    'Mystic',
    'Phoenix',
    'Fanged',
] as const;

/**
 * The animals of each body archetype, indexed [body][animal]. A body is a pet's skill archetype,
 * so there can only be eight; which animal of its archetype a pet is comes from its DNA, which
 * widens the collection without touching the skill: 120 animals in all. Each row keeps its
 * archetype's character (sturdy, armoured, quick, clever, headstrong, wise and mystic, bright and
 * changing, hunters). A name appears once, so an animal always means one skill. A slot's animal
 * can be replaced, never moved: the pets in it become the new animal (`ANIMALS_REPLACED_AT`).
 */
export const ANIMAL_NAMES = [
    ['Bear', 'Ox', 'Rhino', 'Elephant', 'Hippo', 'Whale', 'Manatee', 'Buffalo', 'Gorilla', 'Walrus', 'Moose', 'Camel', 'Panda', 'Mammoth', 'Polar Bear'],
    ['Turtle', 'Crocodile', 'Armadillo', 'Tortoise', 'Crab', 'Snail', 'Pangolin', 'Hedgehog', 'Lobster', 'Beetle', 'Ladybug', 'Porcupine', 'Ankylosaurus', 'Hermit Crab', 'Nautilus'],
    ['Fox', 'Horse', 'Rabbit', 'Deer', 'Cheetah', 'Squirrel', 'Antelope', 'Greyhound', 'Hare', 'Zebra', 'Kangaroo', 'Dolphin', 'Otter', 'Grasshopper', 'Chipmunk'],
    ['Cat', 'Tiger', 'Monkey', 'Raccoon', 'Lynx', 'Weasel', 'Lemur', 'Octopus', 'Mouse', 'Chameleon', 'Meerkat', 'Ant', 'Red Panda', 'Anglerfish', 'Gecko'],
    ['Bull', 'Pig', 'Ram', 'Pufferfish', 'Goat', 'Lion', 'Badger', 'Wolverine', 'Tasmanian Devil', 'Hyena', 'Bulldog', 'Warthog', 'Bee', 'Komodo Dragon', 'Donkey'],
    ['Owl', 'Eagle', 'Crane', 'Raven', 'Parrot', 'Heron', 'Falcon', 'Narwhal', 'Luna Moth', 'Pelican', 'Manta Ray', 'Toucan', 'Penguin', 'Peacock', 'Ibis'],
    ['Phoenix', 'Rooster', 'Duck', 'Butterfly', 'Frog', 'Hummingbird', 'Jellyfish', 'Firefly', 'Starfish', 'Canary', 'Flamingo', 'Dove', 'Koi', 'Axolotl', 'Dragonfly'],
    ['Wolf', 'Panther', 'Bat', 'Husky', 'Coyote', 'Jaguar', 'Snake', 'Vulture', 'Scorpion', 'Piranha', 'Velociraptor', 'Praying Mantis', 'Spider', 'Shark', 'Crow'],
] as const;

/** Animals per archetype. */
export const ANIMALS_PER_BODY = 15;

/**
 * The slots, [body, animal], whose animal an art version replaced: version 8 swapped twenty-one
 * look-alikes for sea creatures and insects (the bison and yak for the whale and manatee, the boar
 * for the pufferfish, the swan for the narwhal, and so on). A pet in such a slot is now another
 * animal, so no picture from before is carried forward or stands in for it (pipeline.ts).
 */
export const ANIMALS_REPLACED_AT: Readonly<Record<number, readonly (readonly [body: number, animal: number])[]>> = {
    8: [
        [0, 5], [0, 6], [1, 10], [1, 14], [2, 11], [2, 13], [3, 7], [3, 11], [3, 13], [4, 3], [4, 12],
        [5, 7], [5, 8], [5, 10], [6, 6], [6, 7], [6, 8], [6, 12], [7, 8], [7, 9], [7, 11],
    ],
};

/** Whether a pet's slot held another animal at `version` than it holds now. */
export const animalChangedSince = (traits: { body: number; animal: number }, version: number): boolean =>
    Object.entries(ANIMALS_REPLACED_AT).some(
        ([at, slots]) => Number(at) > version && slots.some(([body, animal]) => body === traits.body && animal === traits.animal),
    );

export const PATTERN_NAMES = ['Solid', 'Spotted', 'Striped', 'Patched', 'Dappled'] as const;

export const EYE_NAMES = ['Round', 'Sharp', 'Sleepy', 'Blazing'] as const;

export const MARKING_NAMES = ['None', 'Mask', 'Blaze', 'Cheeks', 'Crown'] as const;

/** Element order matches DnaLib's element wheel, and is checked against the
 *  game's own list in traitAlignment.test.ts: the index decides both the palette
 *  and the Element trait, so the two must name element 1 the same thing. */
export const ELEMENT_NAMES = ['Fire', 'Water', 'Electric', 'Nature', 'Shadow', 'Cosmic'] as const;

export const RARITY_NAMES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'] as const;

/**
 * Who a pet is at heart, which sets how it is drawn: its proportions, its expression and its
 * mood. Without it every pet was the same cute collectible with a different animal's face, and
 * none felt like anyone's own. Some are sweet, some formidable, some unsettling.
 */
export const PERSONA_NAMES = ['Adorable', 'Mighty', 'Eerie', 'Regal', 'Feral', 'Mechanical', 'Mischievous', 'Ancient'] as const;

/** One detail each pet is remembered by, beside its animal, persona and element. */
export const FEATURE_NAMES = [
    'Crystal Horns',
    'Third Eye',
    'Lantern Tail',
    'Mechanical Arm',
    'Cracked Mask',
    'Tattered Scarf',
    'Spiked Collar',
    'Tiny Wings',
    'Glowing Spine',
    'Thorn Crown',
    'Brow Jewel',
    'Coral Antlers',
    'Vented Shell',
    'Patchwork Ears',
    'Blade Tail',
    'Leaf Hood',
] as const;

export interface PetArtInput {
    dna: bigint;
    rarity: number;
    /** v2 EVM pets only; v1/Solana pets fall back to DNA pair 6. */
    speciesId?: number;
}

/** One pet's appearance, fully determined by its DNA plus stored rarity and
 *  species. Every field is a small non-negative index except build/spark (0-99). */
export interface PetVisualTraits {
    /** 0-5, palette family. */
    element: number;
    /** 0-7, silhouette (see BODY_NAMES). */
    body: number;
    /** 0-14, which animal of its body's archetype (see ANIMAL_NAMES). */
    animal: number;
    /** 0-4, coat pattern. */
    pattern: number;
    /** 0-3, eye style. */
    eyes: number;
    /** 0-4, face marking. */
    marking: number;
    /** 0-4 (rarity - 1): frame and glow tier. */
    aura: number;
    /** 0-99 body girth, from the HP gene. */
    build: number;
    /** 0-99 eye and aura intensity, from the INT gene. */
    spark: number;
    /** 0-7, who it is at heart (see PERSONA_NAMES). */
    persona: number;
    /** 0-15, the detail it is remembered by (see FEATURE_NAMES). */
    feature: number;
}

/** Two-digit value at pairIdx (0-indexed, LSB-first): (dna / 100^pairIdx) % 100.
 *  Mirrors DnaLib.digitPair. */
export const digitPair = (dna: bigint, pairIdx: number): bigint => (dna / 100n ** BigInt(pairIdx)) % 100n;

const mod = (value: number, m: number): number => ((Math.trunc(value) % m) + m) % m;

export const derivePetVisualTraits = ({ dna, rarity, speciesId }: PetArtInput): PetVisualTraits => {
    const cosmetic = Number(digitPair(dna, 7));
    const species = Number(digitPair(dna, 6));
    // Which of its archetype's fifteen animals: one pair holds only a hundred values, too few to
    // spread over fifteen evenly beside the body it also gives, so three pairs are mixed.
    const animal = (species * 7 + Number(digitPair(dna, 3)) * 3 + Number(digitPair(dna, 2))) % ANIMALS_PER_BODY;

    return {
        element: Number(digitPair(dna, 0) % 6n),
        body: mod(speciesId ?? species, BODY_NAMES.length),
        animal,
        pattern: cosmetic % PATTERN_NAMES.length,
        eyes: Math.floor(cosmetic / 5) % EYE_NAMES.length,
        marking: Math.floor(cosmetic / 20) % MARKING_NAMES.length,
        aura: clampRarity(rarity) - 1,
        build: Number(digitPair(dna, 1)),
        spark: Number(digitPair(dna, 4)),
        // Pair 5 has no look of its own; mixed with others so neither lines up with the element,
        // the animal or the coat.
        persona: (Number(digitPair(dna, 5)) + Number(digitPair(dna, 1)) * 3 + cosmetic * 7) % PERSONA_NAMES.length,
        feature:
            (Number(digitPair(dna, 5)) * 5 + Number(digitPair(dna, 4)) * 3 + Number(digitPair(dna, 0)) * 11 + Number(digitPair(dna, 2)))
            % FEATURE_NAMES.length,
    };
};

/** Rarity as a 1-5 tier, tolerating the 0 an unset/legacy record can carry. */
export const clampRarity = (rarity: number): number => Math.min(5, Math.max(1, Math.trunc(rarity) || 1));

/**
 * The 3.0 contracts' seven tiers, 1 (Common) to 7 (Fable). Mythic sits between Epic and Legendary,
 * so a 3.0 pet's Legendary is 6 where a painted (Solana) pet's is 5: painted art keeps the five
 * tiers above (`RARITY_NAMES`, `clampRarity`), and only composed pictures read these.
 */
export const TIER_NAMES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Mythic', 'Legendary', 'Fable'] as const;

/** A 3.0 tier, 1 to 7, tolerating the 0 an unset record can carry. */
export const clampTier = (tier: number): number => Math.min(TIER_NAMES.length, Math.max(1, Math.trunc(tier) || 1));

/** The lowest gene total of tiers 2 to 7: GameConfig's defaults, and the battle ruleset's
 *  (docs/battle-protocol.md §F, "Attributes 2.0: ruleset layout 4"). */
export const DEFAULT_TIER_CUTS = [298, 347, 390, 430, 459, 492] as const;

/** The digit pairs of the six stat genes in 24-digit DNA: HP, ATK, DEF, INT, MDEF, then SPD
 *  (DnaLib.sol). */
export const STAT_GENE_PAIRS = [1, 2, 3, 4, 5, 8] as const;

/** The six birth stat genes' total, 0 to 594. */
export const birthGeneTotal = (dna: bigint): number =>
    STAT_GENE_PAIRS.reduce((total, pair) => total + Number(digitPair(dna, pair)), 0);

/** The tier a gene total falls in, as DnaLib.tierFor: 1, raised for every cut reached. */
export const tierFor = (total: number, cuts: readonly number[] = DEFAULT_TIER_CUTS): number =>
    cuts.reduce((tier, cut, i) => (total >= cut ? i + 2 : tier), 1);

/**
 * A 3.0 pet's animal, from its species id. GameLogic stores a species as its skill plus eight
 * times its animal number (GameConfig.speciesRoster), so the body is `speciesId % 8` and the
 * animal `speciesId >> 3`, indexing `ANIMAL_NAMES` exactly as the 120-bit roster does. Null for
 * an id past the table, which a later roster could add before its art exists.
 */
export const speciesSlot = (speciesId: number): { body: number; animal: number } | null => {
    if (!Number.isInteger(speciesId) || speciesId < 0) return null;
    const body = speciesId % BODY_NAMES.length;
    const animal = Math.floor(speciesId / BODY_NAMES.length);
    return animal < ANIMALS_PER_BODY ? { body, animal } : null;
};

/** The folder a species' pose sheet lives in (frontend/src/assets/pets/<species>/), which is its
 *  animal's name in lower case with hyphens for spaces. */
export const speciesFolder = (slot: { body: number; animal: number }): string =>
    ANIMAL_NAMES[slot.body]![slot.animal]!.toLowerCase().replaceAll(' ', '-');

/** The five poses of every pose sheet that suit a portrait, indexed by the DNA's pattern value
 *  (pair 7 % 5): a finished pose cannot show a coat pattern, so the pattern picks the pose. */
export const PORTRAIT_POSES = ['idle', 'happy', 'victory', 'love', 'front'] as const;

/** Range from DNA pair 9 and temperament from pair 11, as the 3.0 battle rules read them. */
export const RANGE_NAMES = ['Melee', 'Reach', 'Ranged'] as const;
export const TEMPERAMENT_NAMES = ['Brave', 'Clever', 'Wild', 'Steady', 'Loyal'] as const;

/** Everything a 3.0 pet's composed picture and metadata read from its chain record. */
export interface ComposedTraits {
    body: number;
    animal: number;
    species: string;
    element: number;
    pose: (typeof PORTRAIT_POSES)[number];
    /** 0-99, the INT gene, which brightens the tier's light. */
    spark: number;
    birthTotal: number;
    birthTier: number;
    range: number;
    temperament: number;
}

/** A 3.0 pet's composed traits, or null when its species has no pose sheet to draw from. */
export const deriveComposedTraits = (dna: bigint, speciesId: number): ComposedTraits | null => {
    const slot = speciesSlot(speciesId);
    if (!slot) return null;
    const birthTotal = birthGeneTotal(dna);
    const rangeGene = Number(digitPair(dna, 9));
    return {
        ...slot,
        species: speciesFolder(slot),
        element: Number(digitPair(dna, 0) % 6n),
        pose: PORTRAIT_POSES[Number(digitPair(dna, 7)) % PORTRAIT_POSES.length]!,
        spark: Number(digitPair(dna, 4)),
        birthTotal,
        birthTier: tierFor(birthTotal),
        range: rangeGene >= 90 ? 2 : rangeGene >= 60 ? 1 : 0,
        temperament: Number(digitPair(dna, 11)) % TEMPERAMENT_NAMES.length,
    };
};

/** Human-readable trait labels, in the order ERC-721 metadata `attributes`
 *  lists them. */
export const describePetVisualTraits = (traits: PetVisualTraits): { trait: string; value: string }[] => [
    { trait: 'Element', value: ELEMENT_NAMES[traits.element]! },
    { trait: 'Body', value: BODY_NAMES[traits.body]! },
    { trait: 'Animal', value: ANIMAL_NAMES[traits.body]![traits.animal]! },
    { trait: 'Persona', value: PERSONA_NAMES[traits.persona]! },
    { trait: 'Signature', value: FEATURE_NAMES[traits.feature]! },
    { trait: 'Pattern', value: PATTERN_NAMES[traits.pattern]! },
    { trait: 'Eyes', value: EYE_NAMES[traits.eyes]! },
    { trait: 'Marking', value: MARKING_NAMES[traits.marking]! },
    { trait: 'Rarity', value: RARITY_NAMES[traits.aura]! },
];
