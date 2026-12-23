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
    /** 0-4, rarity: Common to Legendary. */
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
    /** v2 EVM pets only; v1 and Solana pets fall back to DNA pair 6. */
    speciesId?: number;
}

/** The two-digit value at `pairIdx`, least significant first. */
const digitPair = (dna: bigint, pairIdx: number): number => Number((dna / 100n ** BigInt(pairIdx)) % 100n);

const mod = (value: number, m: number): number => ((Math.trunc(value) % m) + m) % m;

const clampRarity = (rarity: number): number => Math.min(5, Math.max(1, Math.trunc(rarity) || 1));

export const petVisualTraits = ({ dna, rarity, speciesId }: PetVisualInput): PetVisualTraits => {
    const cosmetic = digitPair(dna, 7);
    const species = digitPair(dna, 6);
    return {
        element: digitPair(dna, 0) % 6,
        body: mod(speciesId ?? species, 8),
        animal: (species * 7 + digitPair(dna, 3) * 3 + digitPair(dna, 2)) % 15,
        pattern: cosmetic % 5,
        eyes: Math.floor(cosmetic / 5) % 4,
        marking: Math.floor(cosmetic / 20) % 5,
        aura: clampRarity(rarity) - 1,
        build: digitPair(dna, 1),
        spark: digitPair(dna, 4),
        persona: (digitPair(dna, 5) + digitPair(dna, 1) * 3 + cosmetic * 7) % 8,
        feature: (digitPair(dna, 5) * 5 + digitPair(dna, 4) * 3 + digitPair(dna, 0) * 11 + digitPair(dna, 2)) % 16,
    };
};
