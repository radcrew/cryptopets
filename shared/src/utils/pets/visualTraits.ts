/**
 * A pet's visual traits, from its DNA, rarity and species: the same indices the image
 * service paints a pet's art from (`services/image-generator/src/traits.ts`,
 * `derivePetVisualTraits`), so the game can build a pet's rig from exactly what its painting
 * shows. That service imports nothing from the monorepo, so this is a port rather than a shared
 * import; the two are held together by `contracts/test-vectors/pet-visual-traits.json`, which
 * both test against. Change neither alone: a pet whose rig and painting disagree is two pets.
 */

export interface PetVisualTraits {
    /** 0-5, the palette family: Fire, Water, Electric, Nature, Shadow, Cosmic. */
    element: number;
    /** 0-7, the body archetype, which is also the pet's skill archetype. */
    body: number;
    /** 0-14, which animal of its archetype: see `PET_ANIMALS`. */
    animal: number;
    /** 0-4: Solid, Spotted, Striped, Patched, Dappled. */
    pattern: number;
    /** 0-3: Round, Sharp, Sleepy, Blazing. */
    eyes: number;
    /** 0-4: None, Mask, Blaze, Cheeks, Crown. */
    marking: number;
    /** The tier: 0-4 (Common to Legendary) for a painted pet, 0-6 (Common to Fable) for a 3.0
     *  EVM pet, whose seven tiers put Mythic between Epic and Legendary. */
    aura: number;
    /** 0-99 body girth, from the HP gene. */
    build: number;
    /** 0-99 eye and aura intensity, from the INT gene. */
    spark: number;
    /** 0-7, who it is at heart, which sets how it is drawn: see `PET_PERSONAS`. */
    persona: number;
    /** 0-15, the detail it is remembered by: see `PET_FEATURES`. */
    feature: number;
}

/** Personas, named as the image service names them (its PERSONA_NAMES). */
export const PET_PERSONAS = ['Adorable', 'Mighty', 'Eerie', 'Regal', 'Feral', 'Mechanical', 'Mischievous', 'Ancient'] as const;

/** Signature features, named as the image service names them (its FEATURE_NAMES). */
export const PET_FEATURES = [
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

/** The animals of each body archetype, indexed [body][animal], named as the image service
 *  names them (its ANIMAL_NAMES). */
export const PET_ANIMALS = [
    ['Bear', 'Ox', 'Rhino', 'Elephant', 'Hippo', 'Whale', 'Manatee', 'Buffalo', 'Gorilla', 'Walrus', 'Moose', 'Camel', 'Panda', 'Mammoth', 'Polar Bear'],
    ['Turtle', 'Crocodile', 'Armadillo', 'Tortoise', 'Crab', 'Snail', 'Pangolin', 'Hedgehog', 'Lobster', 'Beetle', 'Ladybug', 'Porcupine', 'Ankylosaurus', 'Hermit Crab', 'Nautilus'],
    ['Fox', 'Horse', 'Rabbit', 'Deer', 'Cheetah', 'Squirrel', 'Antelope', 'Greyhound', 'Hare', 'Zebra', 'Kangaroo', 'Dolphin', 'Otter', 'Grasshopper', 'Chipmunk'],
    ['Cat', 'Tiger', 'Monkey', 'Raccoon', 'Lynx', 'Weasel', 'Lemur', 'Octopus', 'Mouse', 'Chameleon', 'Meerkat', 'Ant', 'Red Panda', 'Anglerfish', 'Gecko'],
    ['Bull', 'Pig', 'Ram', 'Pufferfish', 'Goat', 'Lion', 'Badger', 'Wolverine', 'Tasmanian Devil', 'Hyena', 'Bulldog', 'Warthog', 'Bee', 'Komodo Dragon', 'Donkey'],
    ['Owl', 'Eagle', 'Crane', 'Raven', 'Parrot', 'Heron', 'Falcon', 'Narwhal', 'Luna Moth', 'Pelican', 'Manta Ray', 'Toucan', 'Penguin', 'Peacock', 'Ibis'],
    ['Phoenix', 'Rooster', 'Duck', 'Butterfly', 'Frog', 'Hummingbird', 'Jellyfish', 'Firefly', 'Starfish', 'Canary', 'Flamingo', 'Dove', 'Koi', 'Axolotl', 'Dragonfly'],
    ['Wolf', 'Panther', 'Bat', 'Husky', 'Coyote', 'Jaguar', 'Snake', 'Vulture', 'Scorpion', 'Piranha', 'Velociraptor', 'Praying Mantis', 'Spider', 'Shark', 'Crow'],
] as const;

export interface PetVisualInput {
    dna: bigint;
    rarity: number;
    /** The pet's species id, when its chain assigns one; v1 and Solana pets without one fall back
     *  to DNA pair 6. */
    speciesId?: number;
    /**
     * The pet's chain. An EVM pet is a 3.0 contracts' pet, whose species id names its animal as
     * well as its body: GameLogic stores skill plus eight times the animal number, so the animal
     * is `speciesId >> 3` (held to the image service by `contracts/test-vectors/
     * pet-visual-traits-v3.json`). Without it, or on Solana, the animal comes from the DNA as
     * every painting's did.
     */
    chain?: 'evm' | 'solana';
}

/** The two-digit value at `pairIdx`, least significant first. */
const digitPair = (dna: bigint, pairIdx: number): number => Number((dna / 100n ** BigInt(pairIdx)) % 100n);

const mod = (value: number, m: number): number => ((Math.trunc(value) % m) + m) % m;

/** A tier from 1 to `max`, tolerating the 0 an unset record can carry: five tiers for painted
 *  pets, seven for 3.0 EVM pets. */
export const clampRarity = (rarity: number, max = 5): number => Math.min(max, Math.max(1, Math.trunc(rarity) || 1));

/** A 3.0 pet's body and animal from its species id, or null for an id past the 120 drawn species. */
const v3Slot = (speciesId: number | undefined): { body: number; animal: number } | null => {
    if (speciesId === undefined || !Number.isInteger(speciesId) || speciesId < 0) return null;
    const animal = Math.floor(speciesId / 8);
    return animal < 15 ? { body: speciesId % 8, animal } : null;
};

/**
 * Whether a pet's animal can be known from what the caller holds. A 3.0 EVM pet's animal is its
 * species id, so one without a usable id (a battle snapshot's pet, a row whose query left the
 * field out, a lookup still loading) cannot be drawn: the DNA rule `petVisualTraits` falls back
 * to would name a different animal. Solana pets, and pets with no chain (previews, samples), keep
 * the DNA rule. Every picture and name checks this before trusting the traits.
 */
export const hasKnownSpecies = (pet: { chain?: 'evm' | 'solana' | null; speciesId?: number | null }): boolean =>
    pet.chain !== 'evm' || v3Slot(pet.speciesId ?? undefined) !== null;

export const petVisualTraits = ({ dna, rarity, speciesId, chain }: PetVisualInput): PetVisualTraits => {
    const cosmetic = digitPair(dna, 7);
    const species = digitPair(dna, 6);
    const v3 = chain === 'evm' ? v3Slot(speciesId) : null;
    return {
        element: digitPair(dna, 0) % 6,
        body: v3?.body ?? mod(speciesId ?? species, 8),
        animal: v3?.animal ?? (species * 7 + digitPair(dna, 3) * 3 + digitPair(dna, 2)) % 15,
        pattern: cosmetic % 5,
        eyes: Math.floor(cosmetic / 5) % 4,
        marking: Math.floor(cosmetic / 20) % 5,
        aura: clampRarity(rarity, chain === 'evm' ? 7 : 5) - 1,
        build: digitPair(dna, 1),
        spark: digitPair(dna, 4),
        persona: (digitPair(dna, 5) + digitPair(dna, 1) * 3 + cosmetic * 7) % 8,
        feature: (digitPair(dna, 5) * 5 + digitPair(dna, 4) * 3 + digitPair(dna, 0) * 11 + digitPair(dna, 2)) % 16,
    };
};
