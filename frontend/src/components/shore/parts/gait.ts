import { PET_ANIMALS, petVisualTraits, type Pet } from '@shared/core';

/**
 * How a pet gets about on the islands, from the shape of its animal (docs/plan-sky-islands.md, Body
 * shapes): a heavy beast lumbers, a small one scurries, a bird waddles, a lizard crawls, a sea
 * creature swims through the air, and so on. Each gait has its own step, drawn in the stylesheet, and its own pace along the paths.
 */
export type Gait = 'trot' | 'lumber' | 'scurry' | 'waddle' | 'strut' | 'crawl' | 'scuttle' | 'hop' | 'flutter' | 'slither' | 'flop' | 'swim';

const GAITS: Readonly<Record<Exclude<Gait, 'trot'>, readonly string[]>> = {
    lumber: ['Bear', 'Ox', 'Rhino', 'Elephant', 'Hippo', 'Buffalo', 'Moose', 'Camel', 'Panda', 'Mammoth', 'Polar Bear', 'Bull', 'Gorilla'],
    scurry: ['Mouse', 'Meerkat', 'Squirrel', 'Chipmunk', 'Weasel', 'Hedgehog', 'Porcupine', 'Armadillo', 'Pangolin', 'Monkey', 'Lemur'],
    waddle: ['Owl', 'Raven', 'Parrot', 'Pelican', 'Toucan', 'Penguin', 'Rooster', 'Duck', 'Canary', 'Dove', 'Vulture', 'Crow'],
    strut: ['Eagle', 'Crane', 'Heron', 'Falcon', 'Peacock', 'Ibis', 'Phoenix', 'Flamingo', 'Velociraptor'],
    crawl: ['Turtle', 'Tortoise', 'Crocodile', 'Ankylosaurus', 'Chameleon', 'Gecko', 'Komodo Dragon', 'Axolotl', 'Octopus', 'Starfish'],
    scuttle: ['Crab', 'Lobster', 'Hermit Crab', 'Beetle', 'Spider', 'Ladybug', 'Ant', 'Scorpion', 'Praying Mantis'],
    hop: ['Rabbit', 'Hare', 'Kangaroo', 'Frog', 'Grasshopper'],
    flutter: ['Bat', 'Butterfly', 'Dragonfly', 'Hummingbird', 'Bee', 'Firefly', 'Luna Moth'],
    slither: ['Snake', 'Snail'],
    flop: ['Walrus', 'Shark'],
    swim: ['Whale', 'Manatee', 'Nautilus', 'Dolphin', 'Anglerfish', 'Pufferfish', 'Narwhal', 'Manta Ray', 'Jellyfish', 'Koi', 'Piranha'],
};

const BY_ANIMAL = new Map<string, Gait>(
    Object.entries(GAITS).flatMap(([gait, animals]) => animals.map((animal) => [animal, gait as Gait] as const)),
);

/** How fast each gait covers the paths, in the painting's units a second. */
export const PACE: Readonly<Record<Gait, number>> = {
    trot: 50,
    lumber: 32,
    scurry: 62,
    waddle: 34,
    strut: 48,
    crawl: 28,
    scuttle: 42,
    hop: 46,
    flutter: 52,
    slither: 26,
    flop: 22,
    swim: 30,
};

/** How long one stride of each gait takes, in seconds: its body's step keeps this time, and so
 *  do its legs where a rig draws it (development only, `shore/rigs.ts`). */
export const STRIDE: Readonly<Record<Gait, number>> = {
    trot: 0.56,
    lumber: 1,
    scurry: 0.4,
    waddle: 0.7,
    strut: 0.56,
    crawl: 0.84,
    scuttle: 0.4,
    hop: 0.62,
    flutter: 0.4,
    slither: 0.9,
    flop: 0.9,
    swim: 1.4,
};

/** A pet's gait, from its animal; every four-legged animal not named above trots. */
export const gaitOf = (pet: Pick<Pet, 'dna' | 'rarity' | 'speciesId'> & { chain?: Pet['chain'] }): Gait => {
    try {
        const { body, animal } = petVisualTraits({ dna: BigInt(pet.dna), rarity: pet.rarity, speciesId: pet.speciesId, chain: pet.chain });
        return BY_ANIMAL.get(PET_ANIMALS[body]?.[animal] ?? '') ?? 'trot';
    } catch {
        return 'trot';
    }
};
