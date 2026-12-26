import type { PetVisualTraits } from '@shared/core';

/**
 * The preset pets' pose sheets (docs/plan-sky-islands.md, Preset pets): a species drawn once in a
 * few poses and moods, shared by every pet of that species, and drawn for it everywhere a pet is
 * pictured (`PetArt`). The pictures are made by `scripts/sky-art/` (assets.json lists each pose),
 * all on one frame, facing left, so every pose of a species stands at one scale on one footline.
 * A species without a sheet keeps each pet's own painting.
 */
export const POSES = ['idle', 'attack', 'hurt', 'defeated', 'victory', 'happy', 'sleep', 'love', 'front'] as const;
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
    /** Measured off the idle pose, as fractions of the frame: the middle of the animal and how far a
     *  portrait zooms in on it, so it fills a pet's window as a painting does. The frame leaves room
     *  round the animal for its other poses, which a portrait does not need. */
    portrait: { x: number; y: number; zoom: number };
    /** Measured off the idle pose, as fractions of the frame: the line its legs hang from (`hip`),
     *  the span they stand across (`from` to `to`) and where its front legs end and its back legs
     *  begin (`split`), so a rig can bend its legs out of its own picture as it walks
     *  (`shore/rig-data.ts`). Null for an animal with no legs to swing. */
    legs: { hip: number; split: number; from: number; to: number } | null;
    /** Measured off the idle pose, as a fraction of the frame: the line its feet stand on, the
     *  animal's lowest row. It differs by species (a manta ray's frame ends far below it, an ibis's
     *  just under its toes), so a picture standing in a scene is moved to put it on `FOOTLINE`. */
    foot: number;
};

/** Where every whole pose picture stands its animal's feet, as a fraction of its frame: the line
 *  the pages' pedestals, tiles and drums are placed from (`PetArt whole`). */
export const FOOTLINE = 0.93;

/** Every pose picture, by its path: `assets/pets/<species>/<pose>.webp`. */
const PICTURES = import.meta.glob<string>('../../assets/pets/*/*.webp', { eager: true, import: 'default' });

/** A species' pictures, one for every pose; a sheet missing one fails here, as the page loads. */
const posesOf = (species: string): Record<Pose, string> =>
    Object.fromEntries(
        POSES.map((pose) => {
            const picture = PICTURES[`../../assets/pets/${species}/${pose}.webp`];
            if (!picture) throw new Error(`pose-sheets: ${species} has no ${pose} picture`);
            return [pose, picture];
        }),
    ) as Record<Pose, string>;

const sheet = (animal: PoseSheet['animal'], species: string, rest: Pick<PoseSheet, 'foot' | 'cry' | 'portrait' | 'legs'>): PoseSheet => ({
    animal,
    frame: 768,
    poses: posesOf(species),
    ...rest,
});

const SHEETS: Readonly<Record<string, PoseSheet>> = {
    fox: sheet([2, 0], 'fox', {
        foot: 0.884,
        cry: { eyes: [[0.271, 0.493], [0.441, 0.514]], halo: { x: 0.402, y: 0.327, rx: 0.176, ry: 0.047 } },
        portrait: { x: 0.559, y: 0.506, zoom: 1.16 },
        legs: { hip: 0.783, split: 0.44, from: 0.26, to: 0.66 },
    }),
    owl: sheet([5, 0], 'owl', {
        foot: 0.855,
        cry: { eyes: [[0.327, 0.417], [0.535, 0.41]], halo: { x: 0.48, y: 0.205, rx: 0.19, ry: 0.045 } },
        portrait: { x: 0.516, y: 0.505, zoom: 1.22 },
        legs: { hip: 0.824, split: 0.48, from: 0.31, to: 0.62 },
    }),
    crab: sheet([1, 4], 'crab', {
        foot: 0.807,
        cry: { eyes: [[0.397, 0.5], [0.543, 0.514]], halo: { x: 0.5, y: 0.39, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.52, y: 0.507, zoom: 1.22 },
        legs: { hip: 0.63, split: 0.52, from: 0.21, to: 0.8 },
    }),
    ox: sheet([0, 1], 'ox', {
        foot: 0.849,
        cry: { eyes: [[0.29, 0.43], [0.45, 0.44]], halo: { x: 0.38, y: 0.22, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.531, y: 0.492, zoom: 1.22 },
        legs: { hip: 0.747, split: 0.565, from: 0.29, to: 0.75 },
    }),
    moose: sheet([0, 10], 'moose', {
        foot: 0.898,
        cry: { eyes: [[0.33, 0.46], [0.46, 0.47]], halo: { x: 0.42, y: 0.27, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.501, y: 0.479, zoom: 1.05 },
        legs: { hip: 0.62, split: 0.54, from: 0.29, to: 0.75 },
    }),
    mammoth: sheet([0, 13], 'mammoth', {
        foot: 0.826,
        cry: { eyes: [[0.31, 0.4], [0.47, 0.44]], halo: { x: 0.44, y: 0.17, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.489, y: 0.503, zoom: 1.18 },
        legs: { hip: 0.74, split: 0.56, from: 0.31, to: 0.8 },
    }),
    meerkat: sheet([3, 10], 'meerkat', {
        foot: 0.913,
        cry: { eyes: [[0.3, 0.33], [0.51, 0.34]], halo: { x: 0.47, y: 0.13, rx: 0.16, ry: 0.04 } },
        portrait: { x: 0.537, y: 0.508, zoom: 1.08 },
        legs: { hip: 0.848, split: 0.48, from: 0.29, to: 0.62 },
    }),
    velociraptor: sheet([7, 10], 'velociraptor', {
        foot: 0.909,
        cry: { eyes: [[0.28, 0.35], [0.44, 0.35]], halo: { x: 0.45, y: 0.13, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.532, y: 0.513, zoom: 1.1 },
        legs: { hip: 0.69, split: 0.47, from: 0.24, to: 0.65 },
    }),
    gorilla: sheet([0, 8], 'gorilla', {
        foot: 0.906,
        cry: { eyes: [[0.3, 0.37], [0.42, 0.38]], halo: { x: 0.45, y: 0.12, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.527, y: 0.52, zoom: 1.13 },
        legs: { hip: 0.701, split: 0.443, from: 0.18, to: 0.8 },
    }),
    otter: sheet([2, 12], 'otter', {
        foot: 0.875,
        cry: { eyes: [[0.27, 0.4], [0.45, 0.4]], halo: { x: 0.38, y: 0.19, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.511, y: 0.542, zoom: 1.1 },
        legs: { hip: 0.85, split: 0.501, from: 0.26, to: 0.66 },
    }),
    'komodo-dragon': sheet([4, 13], 'komodo-dragon', {
        foot: 0.818,
        cry: { eyes: [[0.21, 0.55], [0.39, 0.53]], halo: { x: 0.32, y: 0.4, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.481, y: 0.551, zoom: 1.1 },
        legs: { hip: 0.685, split: 0.424, from: 0.14, to: 0.7 },
    }),
    walrus: sheet([0, 9], 'walrus', {
        foot: 0.893,
        cry: { eyes: [[0.2, 0.67], [0.36, 0.66]], halo: { x: 0.28, y: 0.55, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.553, y: 0.525, zoom: 1.19 },
        legs: null,
    }),
    lynx: sheet([3, 4], 'lynx', {
        foot: 0.882,
        cry: { eyes: [[0.3, 0.46], [0.46, 0.46]], halo: { x: 0.43, y: 0.3, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.514, y: 0.508, zoom: 1.17 },
        legs: { hip: 0.73, split: 0.49, from: 0.26, to: 0.68 },
    }),
    gecko: sheet([3, 14], 'gecko', {
        foot: 0.906,
        cry: { eyes: [[0.22, 0.56], [0.44, 0.57]], halo: { x: 0.32, y: 0.42, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.507, y: 0.555, zoom: 1.18 },
        legs: { hip: 0.63, split: 0.5, from: 0.16, to: 0.75 },
    }),
    chameleon: sheet([3, 9], 'chameleon', {
        foot: 0.876,
        cry: { eyes: [[0.2, 0.62], [0.38, 0.62]], halo: { x: 0.36, y: 0.3, rx: 0.13, ry: 0.04 } },
        portrait: { x: 0.52, y: 0.511, zoom: 1.2 },
        legs: { hip: 0.736, split: 0.41, from: 0.18, to: 0.62 },
    }),
    kangaroo: sheet([2, 10], 'kangaroo', {
        foot: 0.9,
        cry: { eyes: [[0.31, 0.44], [0.47, 0.43]], halo: { x: 0.42, y: 0.29, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.554, y: 0.497, zoom: 1.09 },
        legs: { hip: 0.73, split: 0.43, from: 0.26, to: 0.55 },
    }),
    lobster: sheet([1, 8], 'lobster', {
        foot: 0.885,
        cry: { eyes: [[0.33, 0.44], [0.44, 0.45]], halo: { x: 0.4, y: 0.37, rx: 0.12, ry: 0.035 } },
        portrait: { x: 0.531, y: 0.523, zoom: 1.19 },
        legs: { hip: 0.68, split: 0.5, from: 0.26, to: 0.7 },
    }),
    dove: sheet([6, 11], 'dove', {
        foot: 0.876,
        cry: { eyes: [[0.22, 0.4], [0.41, 0.41]], halo: { x: 0.4, y: 0.17, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.543, y: 0.514, zoom: 1.2 },
        legs: { hip: 0.879, split: 0.509, from: 0.29, to: 0.62 },
    }),
    peacock: sheet([5, 13], 'peacock', {
        foot: 0.875,
        cry: { eyes: [[0.27, 0.45], [0.38, 0.43]], halo: { x: 0.34, y: 0.32, rx: 0.12, ry: 0.035 } },
        portrait: { x: 0.587, y: 0.51, zoom: 1.19 },
        legs: { hip: 0.73, split: 0.37, from: 0.21, to: 0.5 },
    }),
    crane: sheet([5, 2], 'crane', {
        foot: 0.918,
        cry: { eyes: [[0.34, 0.27], [0.39, 0.28]], halo: { x: 0.37, y: 0.2, rx: 0.1, ry: 0.035 } },
        portrait: { x: 0.538, y: 0.511, zoom: 1.07 },
        legs: { hip: 0.641, split: 0.49, from: 0.34, to: 0.6 },
    }),
    husky: sheet([7, 3], 'husky', {
        foot: 0.868,
        cry: { eyes: [[0.29, 0.5], [0.47, 0.5]], halo: { x: 0.42, y: 0.33, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.549, y: 0.499, zoom: 1.19 },
        legs: { hip: 0.74, split: 0.5, from: 0.26, to: 0.7 },
    }),
    warthog: sheet([4, 11], 'warthog', {
        foot: 0.84,
        cry: { eyes: [[0.3, 0.45], [0.45, 0.46]], halo: { x: 0.38, y: 0.29, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.512, y: 0.494, zoom: 1.25 },
        legs: { hip: 0.72, split: 0.53, from: 0.26, to: 0.75 },
    }),
    bat: sheet([7, 2], 'bat', {
        foot: 0.879,
        cry: { eyes: [[0.29, 0.51], [0.47, 0.5]], halo: { x: 0.4, y: 0.32, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.525, y: 0.496, zoom: 1.15 },
        legs: { hip: 0.76, split: 0.5, from: 0.33, to: 0.61 },
    }),
    snake: sheet([7, 6], 'snake', {
        foot: 0.835,
        cry: { eyes: [[0.19, 0.58], [0.32, 0.57]], halo: { x: 0.28, y: 0.46, rx: 0.12, ry: 0.035 } },
        portrait: { x: 0.539, y: 0.493, zoom: 1.27 },
        legs: null,
    }),
    rabbit: sheet([2, 2], 'rabbit', {
        foot: 0.913,
        cry: { eyes: [[0.31, 0.54], [0.47, 0.54]], halo: { x: 0.42, y: 0.31, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.512, y: 0.497, zoom: 1.05 },
        legs: { hip: 0.74, split: 0.47, from: 0.29, to: 0.64 },
    }),
    penguin: sheet([5, 12], 'penguin', {
        foot: 0.904,
        cry: { eyes: [[0.38, 0.38], [0.55, 0.37]], halo: { x: 0.5, y: 0.18, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.507, y: 0.504, zoom: 1.09 },
        legs: { hip: 0.82, split: 0.465, from: 0.3, to: 0.64 },
    }),
    wolf: sheet([7, 0], 'wolf', {
        foot: 0.892,
        cry: { eyes: [[0.29, 0.44], [0.46, 0.43]], halo: { x: 0.42, y: 0.27, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.556, y: 0.502, zoom: 1.12 },
        legs: { hip: 0.71, split: 0.52, from: 0.29, to: 0.74 },
    }),
    turtle: sheet([1, 0], 'turtle', {
        foot: 0.806,
        cry: { eyes: [[0.28, 0.48], [0.44, 0.5]], halo: { x: 0.36, y: 0.37, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.517, y: 0.549, zoom: 1.49 },
        legs: { hip: 0.68, split: 0.66, from: 0.32, to: 0.8 },
    }),
    cat: sheet([3, 0], 'cat', {
        foot: 0.872,
        cry: { eyes: [[0.28, 0.47], [0.45, 0.43]], halo: { x: 0.39, y: 0.28, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.5, y: 0.516, zoom: 1.15 },
        legs: { hip: 0.69, split: 0.53, from: 0.33, to: 0.73 },
    }),
    bear: sheet([0, 0], 'bear', {
        foot: 0.889,
        cry: { eyes: [[0.29, 0.43], [0.46, 0.43]], halo: { x: 0.45, y: 0.2, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.478, y: 0.505, zoom: 1.14 },
        legs: { hip: 0.73, split: 0.58, from: 0.3, to: 0.75 },
    }),
    lion: sheet([4, 5], 'lion', {
        foot: 0.888,
        cry: { eyes: [[0.28, 0.44], [0.44, 0.42]], halo: { x: 0.43, y: 0.16, rx: 0.18, ry: 0.045 } },
        portrait: { x: 0.538, y: 0.504, zoom: 1.14 },
        legs: { hip: 0.7, split: 0.52, from: 0.29, to: 0.74 },
    }),
    duck: sheet([6, 2], 'duck', {
        foot: 0.915,
        cry: { eyes: [[0.31, 0.39], [0.48, 0.37]], halo: { x: 0.45, y: 0.14, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.518, y: 0.501, zoom: 1.05 },
        legs: { hip: 0.8, split: 0.49, from: 0.3, to: 0.67 },
    }),
    frog: sheet([6, 4], 'frog', {
        foot: 0.858,
        cry: { eyes: [[0.29, 0.48], [0.52, 0.45]], halo: { x: 0.42, y: 0.36, rx: 0.16, ry: 0.04 } },
        portrait: { x: 0.507, y: 0.529, zoom: 1.3 },
        legs: { hip: 0.68, split: 0.5, from: 0.17, to: 0.84 },
    }),
    phoenix: sheet([6, 0], 'phoenix', {
        foot: 0.919,
        cry: { eyes: [[0.27, 0.46], [0.43, 0.46]], halo: { x: 0.4, y: 0.27, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.583, y: 0.499, zoom: 1.03 },
        legs: { hip: 0.8, split: 0.445, from: 0.32, to: 0.59 },
    }),
    hedgehog: sheet([1, 7], 'hedgehog', {
        foot: 0.835,
        cry: { eyes: [[0.28, 0.54], [0.43, 0.53]], halo: { x: 0.36, y: 0.36, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.535, y: 0.493, zoom: 1.28 },
        legs: { hip: 0.71, split: 0.56, from: 0.31, to: 0.74 },
    }),
    crocodile: sheet([1, 1], 'crocodile', {
        foot: 0.797,
        cry: { eyes: [[0.4, 0.59], [0.49, 0.55]], halo: { x: 0.42, y: 0.47, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.51, y: 0.538, zoom: 1.17 },
        legs: { hip: 0.68, split: 0.58, from: 0.29, to: 0.75 },
    }),
    pig: sheet([4, 1], 'pig', {
        foot: 0.842,
        cry: { eyes: [[0.29, 0.48], [0.44, 0.47]], halo: { x: 0.38, y: 0.27, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.475, y: 0.52, zoom: 1.35 },
        legs: { hip: 0.7, split: 0.56, from: 0.34, to: 0.76 },
    }),
    goat: sheet([4, 4], 'goat', {
        foot: 0.879,
        cry: { eyes: [[0.29, 0.44], [0.44, 0.43]], halo: { x: 0.38, y: 0.26, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.472, y: 0.518, zoom: 1.21 },
        legs: { hip: 0.7, split: 0.525, from: 0.33, to: 0.76 },
    }),
    deer: sheet([2, 3], 'deer', {
        foot: 0.924,
        cry: { eyes: [[0.32, 0.39], [0.46, 0.39]], halo: { x: 0.4, y: 0.24, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.509, y: 0.513, zoom: 1.06 },
        legs: { hip: 0.67, split: 0.545, from: 0.4, to: 0.74 },
    }),
    butterfly: sheet([6, 3], 'butterfly', {
        foot: 0.875,
        cry: { eyes: [[0.32, 0.51], [0.46, 0.5]], halo: { x: 0.4, y: 0.36, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.553, y: 0.507, zoom: 1.13 },
        legs: { hip: 0.78, split: 0.45, from: 0.29, to: 0.61 },
    }),
    armadillo: sheet([1, 2], 'armadillo', {
        foot: 0.831,
        cry: { eyes: [[0.28, 0.54], [0.44, 0.5]], halo: { x: 0.36, y: 0.36, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.536, y: 0.503, zoom: 1.22 },
        legs: { hip: 0.7, split: 0.52, from: 0.31, to: 0.74 },
    }),
    horse: sheet([2, 1], 'horse', {
        foot: 0.913,
        cry: { eyes: [[0.29, 0.33], [0.43, 0.36]], halo: { x: 0.37, y: 0.14, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.519, y: 0.52, zoom: 1.12 },
        legs: { hip: 0.66, split: 0.49, from: 0.32, to: 0.68 },
    }),
    tiger: sheet([3, 1], 'tiger', {
        foot: 0.88,
        cry: { eyes: [[0.28, 0.43], [0.43, 0.42]], halo: { x: 0.4, y: 0.22, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.54, y: 0.524, zoom: 1.23 },
        legs: { hip: 0.7, split: 0.52, from: 0.29, to: 0.77 },
    }),
    bull: sheet([4, 0], 'bull', {
        foot: 0.865,
        cry: { eyes: [[0.29, 0.44], [0.44, 0.43]], halo: { x: 0.41, y: 0.2, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.489, y: 0.507, zoom: 1.22 },
        legs: { hip: 0.71, split: 0.56, from: 0.33, to: 0.78 },
    }),
    parrot: sheet([5, 4], 'parrot', {
        foot: 0.854,
        cry: { eyes: [[0.23, 0.45], [0.41, 0.35]], halo: { x: 0.36, y: 0.21, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.589, y: 0.525, zoom: 1.28 },
        legs: { hip: 0.76, split: 0.485, from: 0.36, to: 0.62 },
    }),
    flamingo: sheet([6, 10], 'flamingo', {
        foot: 0.928,
        cry: { eyes: [[0.28, 0.31], [0.38, 0.3]], halo: { x: 0.34, y: 0.15, rx: 0.11, ry: 0.035 } },
        portrait: { x: 0.533, y: 0.506, zoom: 1.03 },
        legs: { hip: 0.64, split: 0.51, from: 0.39, to: 0.63 },
    }),
    panda: sheet([0, 12], 'panda', {
        foot: 0.878,
        cry: { eyes: [[0.29, 0.47], [0.45, 0.45]], halo: { x: 0.4, y: 0.22, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.493, y: 0.522, zoom: 1.23 },
        legs: { hip: 0.71, split: 0.56, from: 0.32, to: 0.77 },
    }),
    ankylosaurus: sheet([1, 12], 'ankylosaurus', {
        foot: 0.755,
        cry: { eyes: [[0.23, 0.64], [0.34, 0.62]], halo: { x: 0.28, y: 0.55, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.56, y: 0.496, zoom: 1.22 },
        legs: { hip: 0.67, split: 0.6, from: 0.28, to: 0.74 },
    }),
    squirrel: sheet([2, 5], 'squirrel', {
        foot: 0.863,
        cry: { eyes: [[0.29, 0.46], [0.45, 0.45]], halo: { x: 0.41, y: 0.27, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.561, y: 0.517, zoom: 1.27 },
        legs: { hip: 0.75, split: 0.45, from: 0.33, to: 0.56 },
    }),
    raccoon: sheet([3, 3], 'raccoon', {
        foot: 0.863,
        cry: { eyes: [[0.29, 0.44], [0.44, 0.44]], halo: { x: 0.41, y: 0.25, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.544, y: 0.525, zoom: 1.27 },
        legs: { hip: 0.71, split: 0.52, from: 0.33, to: 0.7 },
    }),
    bulldog: sheet([4, 10], 'bulldog', {
        foot: 0.833,
        cry: { eyes: [[0.31, 0.41], [0.45, 0.42]], halo: { x: 0.44, y: 0.2, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.503, y: 0.523, zoom: 1.4 },
        legs: { hip: 0.72, split: 0.65, from: 0.32, to: 0.8 },
    }),
    eagle: sheet([5, 1], 'eagle', {
        foot: 0.895,
        cry: { eyes: [[0.3, 0.39], [0.41, 0.4]], halo: { x: 0.42, y: 0.24, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.561, y: 0.502, zoom: 1.1 },
        legs: { hip: 0.76, split: 0.495, from: 0.36, to: 0.64 },
    }),
    axolotl: sheet([6, 13], 'axolotl', {
        foot: 0.832,
        cry: { eyes: [[0.25, 0.69], [0.44, 0.69]], halo: { x: 0.35, y: 0.5, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.5, y: 0.492, zoom: 1.06 },
        legs: { hip: 0.68, split: 0.58, from: 0.31, to: 0.71 },
    }),
    panther: sheet([7, 1], 'panther', {
        foot: 0.875,
        cry: { eyes: [[0.29, 0.44], [0.43, 0.44]], halo: { x: 0.44, y: 0.22, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.563, y: 0.514, zoom: 1.21 },
        legs: { hip: 0.72, split: 0.555, from: 0.32, to: 0.76 },
    }),
    rhino: sheet([0, 2], 'rhino', {
        foot: 0.863,
        cry: { eyes: [[0.24, 0.47], [0.36, 0.44]], halo: { x: 0.33, y: 0.25, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.514, y: 0.51, zoom: 1.24 },
        legs: { hip: 0.71, split: 0.54, from: 0.33, to: 0.78 },
    }),
    tortoise: sheet([1, 3], 'tortoise', {
        foot: 0.799,
        cry: { eyes: [[0.27, 0.51], [0.36, 0.52]], halo: { x: 0.31, y: 0.42, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.576, y: 0.512, zoom: 1.3 },
        legs: { hip: 0.62, split: 0.69, from: 0.24, to: 0.9 },
    }),
    raven: sheet([5, 3], 'raven', {
        foot: 0.865,
        cry: { eyes: [[0.3, 0.38], [0.45, 0.37]], halo: { x: 0.43, y: 0.21, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.551, y: 0.497, zoom: 1.19 },
        legs: { hip: 0.73, split: 0.46, from: 0.31, to: 0.62 },
    }),
    cheetah: sheet([2, 4], 'cheetah', {
        foot: 0.839,
        cry: { eyes: [[0.29, 0.43], [0.43, 0.44]], halo: { x: 0.39, y: 0.23, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.545, y: 0.514, zoom: 1.34 },
        legs: { hip: 0.64, split: 0.52, from: 0.33, to: 0.71 },
    }),
    rooster: sheet([6, 1], 'rooster', {
        foot: 0.896,
        cry: { eyes: [[0.25, 0.4], [0.38, 0.4]], halo: { x: 0.33, y: 0.28, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.555, y: 0.503, zoom: 1.11 },
        legs: { hip: 0.75, split: 0.46, from: 0.35, to: 0.58 },
    }),
    coyote: sheet([7, 4], 'coyote', {
        foot: 0.878,
        cry: { eyes: [[0.28, 0.44], [0.43, 0.45]], halo: { x: 0.37, y: 0.3, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.553, y: 0.495, zoom: 1.14 },
        legs: { hip: 0.68, split: 0.51, from: 0.31, to: 0.69 },
    }),
    monkey: sheet([3, 2], 'monkey', {
        foot: 0.902,
        cry: { eyes: [[0.3, 0.32], [0.46, 0.33]], halo: { x: 0.42, y: 0.12, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.52, y: 0.494, zoom: 1.07 },
        legs: { hip: 0.76, split: 0.5, from: 0.37, to: 0.64 },
    }),
    ram: sheet([4, 2], 'ram', {
        foot: 0.849,
        cry: { eyes: [[0.26, 0.42], [0.42, 0.42]], halo: { x: 0.36, y: 0.2, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.516, y: 0.508, zoom: 1.26 },
        legs: { hip: 0.68, split: 0.6, from: 0.38, to: 0.79 },
    }),
    elephant: sheet([0, 3], 'elephant', {
        foot: 0.861,
        cry: { eyes: [[0.29, 0.42], [0.44, 0.42]], halo: { x: 0.4, y: 0.26, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.498, y: 0.51, zoom: 1.24 },
        legs: { hip: 0.72, split: 0.6, from: 0.35, to: 0.75 },
    }),
    snail: sheet([1, 5], 'snail', {
        foot: 0.803,
        cry: { eyes: [[0.23, 0.4], [0.43, 0.4]], halo: { x: 0.33, y: 0.35, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.499, y: 0.51, zoom: 1.36 },
        legs: null,
    }),
    antelope: sheet([2, 6], 'antelope', {
        foot: 0.93,
        cry: { eyes: [[0.3, 0.43], [0.45, 0.43]], halo: { x: 0.38, y: 0.33, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.467, y: 0.481, zoom: 1 },
        legs: { hip: 0.66, split: 0.57, from: 0.39, to: 0.75 },
    }),
    hummingbird: sheet([6, 5], 'hummingbird', {
        foot: 0.868,
        cry: { eyes: [[0.3, 0.34], [0.47, 0.36]], halo: { x: 0.43, y: 0.17, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.511, y: 0.51, zoom: 1.11 },
        legs: { hip: 0.77, split: 0.49, from: 0.37, to: 0.63 },
    }),
    jaguar: sheet([7, 5], 'jaguar', {
        foot: 0.888,
        cry: { eyes: [[0.27, 0.41], [0.43, 0.42]], halo: { x: 0.38, y: 0.22, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.54, y: 0.524, zoom: 1.2 },
        legs: { hip: 0.66, split: 0.53, from: 0.3, to: 0.72 },
    }),
    heron: sheet([5, 5], 'heron', {
        foot: 0.882,
        cry: { eyes: [[0.37, 0.36], [0.47, 0.35]], halo: { x: 0.44, y: 0.22, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.493, y: 0.503, zoom: 1.15 },
        legs: { hip: 0.7, split: 0.53, from: 0.41, to: 0.68 },
    }),
    weasel: sheet([3, 5], 'weasel', {
        foot: 0.833,
        cry: { eyes: [[0.27, 0.38], [0.42, 0.38]], halo: { x: 0.36, y: 0.24, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.555, y: 0.507, zoom: 1.24 },
        legs: { hip: 0.65, split: 0.52, from: 0.34, to: 0.68 },
    }),
    hippo: sheet([0, 4], 'hippo', {
        foot: 0.841,
        cry: { eyes: [[0.29, 0.36], [0.44, 0.37]], halo: { x: 0.38, y: 0.26, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.518, y: 0.52, zoom: 1.26 },
        legs: { hip: 0.68, split: 0.57, from: 0.31, to: 0.8 },
    }),
    pangolin: sheet([1, 6], 'pangolin', {
        foot: 0.806,
        cry: { eyes: [[0.26, 0.49], [0.37, 0.48]], halo: { x: 0.32, y: 0.36, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.562, y: 0.522, zoom: 1.28 },
        legs: { hip: 0.7, split: 0.48, from: 0.25, to: 0.7 },
    }),
    zebra: sheet([2, 9], 'zebra', {
        foot: 0.913,
        cry: { eyes: [[0.28, 0.42], [0.42, 0.42]], halo: { x: 0.36, y: 0.22, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.517, y: 0.522, zoom: 1.12 },
        legs: { hip: 0.66, split: 0.53, from: 0.35, to: 0.69 },
    }),
    lemur: sheet([3, 6], 'lemur', {
        foot: 0.867,
        cry: { eyes: [[0.3, 0.41], [0.44, 0.42]], halo: { x: 0.38, y: 0.25, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.565, y: 0.509, zoom: 1.22 },
        legs: { hip: 0.78, split: 0.45, from: 0.34, to: 0.58 },
    }),
    badger: sheet([4, 6], 'badger', {
        foot: 0.878,
        cry: { eyes: [[0.28, 0.4], [0.42, 0.41]], halo: { x: 0.38, y: 0.25, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.523, y: 0.531, zoom: 1.26 },
        legs: { hip: 0.73, split: 0.52, from: 0.31, to: 0.7 },
    }),
    falcon: sheet([5, 6], 'falcon', {
        foot: 0.901,
        cry: { eyes: [[0.27, 0.39], [0.41, 0.4]], halo: { x: 0.37, y: 0.23, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.571, y: 0.531, zoom: 1.18 },
        legs: { hip: 0.78, split: 0.47, from: 0.33, to: 0.62 },
    }),
    beetle: sheet([1, 9], 'beetle', {
        foot: 0.891,
        cry: { eyes: [[0.27, 0.56], [0.36, 0.57]], halo: { x: 0.33, y: 0.46, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.527, y: 0.501, zoom: 1.12 },
        legs: { hip: 0.73, split: 0.5, from: 0.3, to: 0.79 },
    }),
    hare: sheet([2, 8], 'hare', {
        foot: 0.921,
        cry: { eyes: [[0.3, 0.48], [0.44, 0.48]], halo: { x: 0.38, y: 0.34, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.508, y: 0.512, zoom: 1.07 },
        legs: { hip: 0.72, split: 0.5, from: 0.33, to: 0.72 },
    }),
    'red-panda': sheet([3, 12], 'red-panda', {
        foot: 0.879,
        cry: { eyes: [[0.28, 0.45], [0.43, 0.45]], halo: { x: 0.38, y: 0.24, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.538, y: 0.518, zoom: 1.21 },
        legs: { hip: 0.63, split: 0.54, from: 0.3, to: 0.69 },
    }),
    hyena: sheet([4, 9], 'hyena', {
        foot: 0.85,
        cry: { eyes: [[0.27, 0.4], [0.41, 0.41]], halo: { x: 0.37, y: 0.22, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.51, y: 0.493, zoom: 1.22 },
        legs: { hip: 0.66, split: 0.54, from: 0.32, to: 0.77 },
    }),
    toucan: sheet([5, 11], 'toucan', {
        foot: 0.902,
        cry: { eyes: [[0.4, 0.31], [0.53, 0.3]], halo: { x: 0.5, y: 0.2, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.485, y: 0.549, zoom: 1.24 },
        legs: { hip: 0.79, split: 0.52, from: 0.42, to: 0.65 },
    }),
    whale: sheet([0, 5], 'whale', {
        foot: 0.759,
        cry: { eyes: [[0.18, 0.48], [0.35, 0.49]], halo: { x: 0.28, y: 0.4, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.521, y: 0.49, zoom: 1.16 },
        legs: null,
    }),
    octopus: sheet([3, 7], 'octopus', {
        foot: 0.887,
        cry: { eyes: [[0.3, 0.37], [0.43, 0.37]], halo: { x: 0.47, y: 0.16, rx: 0.18, ry: 0.045 } },
        portrait: { x: 0.507, y: 0.524, zoom: 1.1 },
        legs: null,
    }),
    jellyfish: sheet([6, 6], 'jellyfish', {
        foot: 0.905,
        cry: { eyes: [[0.25, 0.52], [0.39, 0.52]], halo: { x: 0.42, y: 0.3, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.514, y: 0.514, zoom: 1.11 },
        legs: null,
    }),
    firefly: sheet([6, 7], 'firefly', {
        foot: 0.829,
        cry: { eyes: [[0.29, 0.42], [0.41, 0.42]], halo: { x: 0.37, y: 0.27, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.498, y: 0.496, zoom: 1.31 },
        legs: { hip: 0.71, split: 0.48, from: 0.37, to: 0.59 },
    }),
    shark: sheet([7, 13], 'shark', {
        foot: 0.848,
        cry: { eyes: [[0.17, 0.56], [0.3, 0.57]], halo: { x: 0.26, y: 0.48, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.552, y: 0.492, zoom: 1.23 },
        legs: null,
    }),
    spider: sheet([7, 12], 'spider', {
        foot: 0.844,
        cry: { eyes: [[0.3, 0.43], [0.46, 0.43]], halo: { x: 0.45, y: 0.32, rx: 0.17, ry: 0.045 } },
        portrait: { x: 0.504, y: 0.503, zoom: 1.22 },
        legs: { hip: 0.6, split: 0.52, from: 0.15, to: 0.86 },
    }),
    manatee: sheet([0, 6], 'manatee', {
        foot: 0.73,
        cry: { eyes: [[0.27, 0.51], [0.43, 0.52]], halo: { x: 0.37, y: 0.4, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.521, y: 0.507, zoom: 1.2 },
        legs: null,
    }),
    ladybug: sheet([1, 10], 'ladybug', {
        foot: 0.874,
        cry: { eyes: [[0.29, 0.6], [0.41, 0.61]], halo: { x: 0.34, y: 0.5, rx: 0.12, ry: 0.035 } },
        portrait: { x: 0.522, y: 0.616, zoom: 1.52 },
        legs: { hip: 0.74, split: 0.53, from: 0.31, to: 0.77 },
    }),
    dolphin: sheet([2, 11], 'dolphin', {
        foot: 0.779,
        cry: { eyes: [[0.22, 0.6], [0.37, 0.61]], halo: { x: 0.3, y: 0.48, rx: 0.13, ry: 0.04 } },
        portrait: { x: 0.535, y: 0.496, zoom: 1.35 },
        legs: null,
    }),
    pufferfish: sheet([4, 3], 'pufferfish', {
        foot: 0.742,
        cry: { eyes: [[0.24, 0.51], [0.45, 0.52]], halo: { x: 0.4, y: 0.26, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.497, y: 0.492, zoom: 1.43 },
        legs: null,
    }),
    narwhal: sheet([5, 7], 'narwhal', {
        foot: 0.729,
        cry: { eyes: [[0.29, 0.57], [0.47, 0.58]], halo: { x: 0.42, y: 0.42, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.535, y: 0.436, zoom: 1.04 },
        legs: null,
    }),
    scorpion: sheet([7, 8], 'scorpion', {
        foot: 0.883,
        cry: { eyes: [[0.3, 0.58], [0.47, 0.6]], halo: { x: 0.39, y: 0.43, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.5, y: 0.508, zoom: 1.17 },
        legs: { hip: 0.76, split: 0.5, from: 0.28, to: 0.83 },
    }),
    nautilus: sheet([1, 14], 'nautilus', {
        foot: 0.814,
        cry: { eyes: [[0.28, 0.58], [0.47, 0.61]], halo: { x: 0.35, y: 0.49, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.518, y: 0.498, zoom: 1.38 },
        legs: null,
    }),
    'manta-ray': sheet([5, 10], 'manta-ray', {
        foot: 0.68,
        cry: { eyes: [[0.26, 0.59], [0.45, 0.57]], halo: { x: 0.36, y: 0.44, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.574, y: 0.441, zoom: 1.11 },
        legs: null,
    }),
    koi: sheet([6, 12], 'koi', {
        foot: 0.833,
        cry: { eyes: [[0.25, 0.56], [0.41, 0.57]], halo: { x: 0.33, y: 0.45, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.499, y: 0.494, zoom: 1.26 },
        legs: null,
    }),
    anglerfish: sheet([3, 13], 'anglerfish', {
        foot: 0.755,
        cry: { eyes: [[0.29, 0.53], [0.47, 0.57]], halo: { x: 0.4, y: 0.37, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.501, y: 0.469, zoom: 1.21 },
        legs: null,
    }),
    piranha: sheet([7, 9], 'piranha', {
        foot: 0.763,
        cry: { eyes: [[0.28, 0.52], [0.46, 0.53]], halo: { x: 0.38, y: 0.38, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.538, y: 0.462, zoom: 1.31 },
        legs: null,
    }),
    starfish: sheet([6, 8], 'starfish', {
        foot: 0.879,
        cry: { eyes: [[0.45, 0.42], [0.6, 0.43]], halo: { x: 0.53, y: 0.33, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.516, y: 0.5, zoom: 1.15 },
        legs: { hip: 0.66, split: 0.47, from: 0.34, to: 0.69 },
    }),
    ant: sheet([3, 11], 'ant', {
        foot: 0.901,
        cry: { eyes: [[0.24, 0.52], [0.44, 0.53]], halo: { x: 0.4, y: 0.31, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.482, y: 0.529, zoom: 1.18 },
        legs: { hip: 0.66, split: 0.5, from: 0.28, to: 0.72 },
    }),
    grasshopper: sheet([2, 13], 'grasshopper', {
        foot: 0.883,
        cry: { eyes: [[0.22, 0.49], [0.36, 0.5]], halo: { x: 0.31, y: 0.35, rx: 0.13, ry: 0.04 } },
        portrait: { x: 0.531, y: 0.5, zoom: 1.14 },
        legs: { hip: 0.73, split: 0.56, from: 0.28, to: 0.82 },
    }),
    bee: sheet([4, 12], 'bee', {
        foot: 0.867,
        cry: { eyes: [[0.28, 0.49], [0.43, 0.49]], halo: { x: 0.4, y: 0.3, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.546, y: 0.505, zoom: 1.21 },
        legs: { hip: 0.78, split: 0.48, from: 0.34, to: 0.62 },
    }),
    'luna-moth': sheet([5, 8], 'luna-moth', {
        foot: 0.888,
        cry: { eyes: [[0.31, 0.58], [0.47, 0.58]], halo: { x: 0.4, y: 0.4, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.512, y: 0.504, zoom: 1.13 },
        legs: { hip: 0.78, split: 0.41, from: 0.32, to: 0.52 },
    }),
    dragonfly: sheet([6, 14], 'dragonfly', {
        foot: 0.87,
        cry: { eyes: [[0.29, 0.57], [0.43, 0.58]], halo: { x: 0.37, y: 0.49, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.566, y: 0.497, zoom: 1.16 },
        legs: { hip: 0.6, split: 0.4, from: 0.29, to: 0.58 },
    }),
    'praying-mantis': sheet([7, 11], 'praying-mantis', {
        foot: 0.891,
        cry: { eyes: [[0.33, 0.31], [0.46, 0.32]], halo: { x: 0.4, y: 0.25, rx: 0.12, ry: 0.035 } },
        portrait: { x: 0.516, y: 0.492, zoom: 1.1 },
        legs: { hip: 0.7, split: 0.5, from: 0.29, to: 0.8 },
    }),
    buffalo: sheet([0, 7], 'buffalo', {
        foot: 0.904,
        cry: { eyes: [[0.28, 0.45], [0.43, 0.46]], halo: { x: 0.43, y: 0.25, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.501, y: 0.514, zoom: 1.12 },
        legs: { hip: 0.73, split: 0.65, from: 0.37, to: 0.81 },
    }),
    camel: sheet([0, 11], 'camel', {
        foot: 0.919,
        cry: { eyes: [[0.23, 0.28], [0.38, 0.29]], halo: { x: 0.35, y: 0.15, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.496, y: 0.524, zoom: 1.11 },
        legs: { hip: 0.68, split: 0.61, from: 0.39, to: 0.8 },
    }),
    wolverine: sheet([4, 7], 'wolverine', {
        foot: 0.888,
        cry: { eyes: [[0.27, 0.41], [0.4, 0.41]], halo: { x: 0.37, y: 0.15, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.534, y: 0.525, zoom: 1.2 },
        legs: { hip: 0.73, split: 0.58, from: 0.24, to: 0.76 },
    }),
    'tasmanian-devil': sheet([4, 8], 'tasmanian-devil', {
        foot: 0.862,
        cry: { eyes: [[0.28, 0.42], [0.42, 0.42]], halo: { x: 0.4, y: 0.28, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.509, y: 0.5, zoom: 1.21 },
        legs: { hip: 0.7, split: 0.57, from: 0.33, to: 0.72 },
    }),
    donkey: sheet([4, 14], 'donkey', {
        foot: 0.892,
        cry: { eyes: [[0.32, 0.43], [0.47, 0.45]], halo: { x: 0.43, y: 0.26, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.533, y: 0.501, zoom: 1.12 },
        legs: { hip: 0.68, split: 0.56, from: 0.39, to: 0.73 },
    }),
    'polar-bear': sheet([0, 14], 'polar-bear', {
        foot: 0.884,
        cry: { eyes: [[0.29, 0.42], [0.43, 0.42]], halo: { x: 0.4, y: 0.18, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.486, y: 0.52, zoom: 1.2 },
        legs: { hip: 0.73, split: 0.6, from: 0.25, to: 0.77 },
    }),
    pelican: sheet([5, 9], 'pelican', {
        foot: 0.908,
        cry: { eyes: [[0.38, 0.31], [0.52, 0.33]], halo: { x: 0.5, y: 0.14, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.531, y: 0.499, zoom: 1.07 },
        legs: { hip: 0.78, split: 0.52, from: 0.4, to: 0.66 },
    }),
    ibis: sheet([5, 14], 'ibis', {
        foot: 0.931,
        cry: { eyes: [[0.34, 0.28], [0.46, 0.3]], halo: { x: 0.45, y: 0.13, rx: 0.14, ry: 0.04 } },
        portrait: { x: 0.529, y: 0.51, zoom: 1.04 },
        legs: { hip: 0.74, split: 0.55, from: 0.39, to: 0.67 },
    }),
    canary: sheet([6, 9], 'canary', {
        foot: 0.908,
        cry: { eyes: [[0.3, 0.4], [0.46, 0.41]], halo: { x: 0.45, y: 0.17, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.57, y: 0.516, zoom: 1.11 },
        legs: { hip: 0.77, split: 0.46, from: 0.32, to: 0.62 },
    }),
    vulture: sheet([7, 7], 'vulture', {
        foot: 0.926,
        cry: { eyes: [[0.3, 0.37], [0.45, 0.37]], halo: { x: 0.42, y: 0.17, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.543, y: 0.519, zoom: 1.06 },
        legs: { hip: 0.8, split: 0.49, from: 0.36, to: 0.64 },
    }),
    crow: sheet([7, 14], 'crow', {
        foot: 0.876,
        cry: { eyes: [[0.31, 0.39], [0.5, 0.4]], halo: { x: 0.47, y: 0.2, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.569, y: 0.501, zoom: 1.14 },
        legs: { hip: 0.71, split: 0.5, from: 0.37, to: 0.65 },
    }),
    'hermit-crab': sheet([1, 13], 'hermit-crab', {
        foot: 0.786,
        cry: { eyes: [[0.38, 0.52], [0.48, 0.53]], halo: { x: 0.45, y: 0.45, rx: 0.12, ry: 0.035 } },
        portrait: { x: 0.505, y: 0.52, zoom: 1.46 },
        legs: { hip: 0.64, split: 0.49, from: 0.32, to: 0.76 },
    }),
    porcupine: sheet([1, 11], 'porcupine', {
        foot: 0.807,
        cry: { eyes: [[0.28, 0.48], [0.43, 0.5]], halo: { x: 0.35, y: 0.37, rx: 0.13, ry: 0.035 } },
        portrait: { x: 0.544, y: 0.477, zoom: 1.33 },
        legs: { hip: 0.7, split: 0.53, from: 0.31, to: 0.7 },
    }),
    greyhound: sheet([2, 7], 'greyhound', {
        foot: 0.884,
        cry: { eyes: [[0.29, 0.32], [0.41, 0.33]], halo: { x: 0.38, y: 0.16, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.525, y: 0.526, zoom: 1.22 },
        legs: { hip: 0.63, split: 0.51, from: 0.29, to: 0.77 },
    }),
    chipmunk: sheet([2, 14], 'chipmunk', {
        foot: 0.888,
        cry: { eyes: [[0.29, 0.42], [0.47, 0.42]], halo: { x: 0.43, y: 0.21, rx: 0.16, ry: 0.045 } },
        portrait: { x: 0.566, y: 0.507, zoom: 1.15 },
        legs: { hip: 0.78, split: 0.47, from: 0.31, to: 0.62 },
    }),
    mouse: sheet([3, 8], 'mouse', {
        foot: 0.871,
        cry: { eyes: [[0.3, 0.48], [0.47, 0.52]], halo: { x: 0.44, y: 0.24, rx: 0.15, ry: 0.04 } },
        portrait: { x: 0.527, y: 0.491, zoom: 1.15 },
        legs: { hip: 0.79, split: 0.43, from: 0.32, to: 0.57 },
    }),
};

/** A species' pose sheet by its name (`fox`, `komodo-dragon`), or null. */
export const poseSheetNamed = (species: string): PoseSheet | null => (Object.hasOwn(SHEETS, species) ? SHEETS[species] : null);

/** The pose sheet of a pet's species, from its traits, or null when its species has none yet. */
export const poseSheetFor = (traits: PetVisualTraits | undefined): { species: string; sheet: PoseSheet } | null => {
    if (!traits) return null;
    const found = Object.entries(SHEETS).find(([, sheet]) => sheet.animal[0] === traits.body && sheet.animal[1] === traits.animal);
    return found ? { species: found[0], sheet: found[1] } : null;
};
