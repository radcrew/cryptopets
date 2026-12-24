import { describe, expect, it } from 'vitest';
import { PET_ANIMALS, type PetVisualTraits } from '@shared/core';

import { POSES, poseSheetFor } from '@components/game/pose-sheets';

const traitsOf = (body: number, animal: number) => ({ body, animal }) as PetVisualTraits;

describe('poseSheetFor', () => {
    // The registry names its animals by the numbers a pet's traits carry rather than reading the
    // shared table of names; this holds the two together. A name of two words is hyphenated.
    it('finds a sheet exactly for the animal each one is named after', () => {
        const found: string[] = [];
        PET_ANIMALS.forEach((animals, body) =>
            animals.forEach((name, animal) => {
                const sheet = poseSheetFor(traitsOf(body, animal));
                if (sheet) {
                    expect(sheet.species).toBe(name.toLowerCase().replace(/ /g, '-'));
                    found.push(sheet.species);
                }
            }),
        );
        expect(found.sort()).toEqual([
            'anglerfish',
            'ankylosaurus',
            'ant',
            'antelope',
            'armadillo',
            'axolotl',
            'badger',
            'bat',
            'bear',
            'bee',
            'beetle',
            'buffalo',
            'bull',
            'bulldog',
            'butterfly',
            'camel',
            'canary',
            'cat',
            'chameleon',
            'cheetah',
            'coyote',
            'crab',
            'crane',
            'crocodile',
            'crow',
            'deer',
            'dolphin',
            'donkey',
            'dove',
            'dragonfly',
            'duck',
            'eagle',
            'elephant',
            'falcon',
            'firefly',
            'flamingo',
            'fox',
            'frog',
            'gecko',
            'goat',
            'gorilla',
            'grasshopper',
            'hare',
            'hedgehog',
            'hermit-crab',
            'heron',
            'hippo',
            'horse',
            'hummingbird',
            'husky',
            'hyena',
            'ibis',
            'jaguar',
            'jellyfish',
            'kangaroo',
            'koi',
            'komodo-dragon',
            'ladybug',
            'lemur',
            'lion',
            'lobster',
            'luna-moth',
            'lynx',
            'mammoth',
            'manatee',
            'manta-ray',
            'meerkat',
            'monkey',
            'moose',
            'narwhal',
            'nautilus',
            'octopus',
            'otter',
            'owl',
            'ox',
            'panda',
            'pangolin',
            'panther',
            'parrot',
            'peacock',
            'pelican',
            'penguin',
            'phoenix',
            'pig',
            'piranha',
            'polar-bear',
            'praying-mantis',
            'pufferfish',
            'rabbit',
            'raccoon',
            'ram',
            'raven',
            'red-panda',
            'rhino',
            'rooster',
            'scorpion',
            'shark',
            'snail',
            'snake',
            'spider',
            'squirrel',
            'starfish',
            'tasmanian-devil',
            'tiger',
            'tortoise',
            'toucan',
            'turtle',
            'velociraptor',
            'vulture',
            'walrus',
            'warthog',
            'weasel',
            'whale',
            'wolf',
            'wolverine',
            'zebra',
        ]);
    });

    it('gives every sheet all its poses, and leaves pets without traits to their paintings', () => {
        PET_ANIMALS.forEach((animals, body) =>
            animals.forEach((_, animal) => {
                const sheet = poseSheetFor(traitsOf(body, animal))?.sheet;
                if (!sheet) return;
                for (const pose of POSES) expect(sheet.poses[pose]).toBeTruthy();
                expect(sheet.cry.eyes).toHaveLength(2);
                expect(sheet.portrait.zoom).toBeGreaterThanOrEqual(1);
                // Legs hang below the middle, front pair left of the back pair.
                if (sheet.legs) {
                    const { hip, split, from, to } = sheet.legs;
                    expect(hip).toBeGreaterThan(0.5);
                    expect(hip).toBeLessThan(1);
                    expect(from).toBeLessThan(split);
                    expect(split).toBeLessThan(to);
                }
            }),
        );
        expect(poseSheetFor(undefined)).toBeNull();
        // The mouse has no sheet yet.
        expect(poseSheetFor(traitsOf(3, 8))).toBeNull();
    });
});
