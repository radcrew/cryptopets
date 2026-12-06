import { describe, it, expect } from 'vitest';
import { buildPetPrompt, PET_PROMPT_SOURCE, PROMPT_RUNGS, seedFromDna, summarisePet } from './prompt.js';
import { derivePetVisualTraits } from './traits.js';

const DNA = 79_34_05_61_88_13_42_07n;

describe('buildPetPrompt', () => {
    it('is stable for a given pet', () => {
        const traits = derivePetVisualTraits({ dna: DNA, rarity: 3 });
        expect(buildPetPrompt(traits, DNA)).toEqual(buildPetPrompt(traits, DNA));
    });

    it('renders every trait into the prompt', () => {
        const { prompt } = buildPetPrompt(derivePetVisualTraits({ dna: DNA, rarity: 3 }), DNA);

        expect(prompt).toContain('a feral squirrel-like creature with a huge bushy curled tail'); // persona 4, body 2, animal 5
        expect(prompt).toContain('a wild shaggy mane'); // the persona's build and expression
        expect(prompt).toContain('savage primal creature art'); // the persona's kind of art
        expect(prompt).toContain('a large jewel set in its brow'); // feature 10
        expect(prompt).toContain('slender and built for speed'); // its archetype's character
        expect(prompt).toContain('dappled gradient coat'); // pattern 4
        expect(prompt).toContain('wide blazing eyes with an intense inner glow'); // eyes 3 + spark 61
        expect(prompt).toContain('round glowing spots on the cheeks'); // marking 3
        expect(prompt).toContain('water elemental creature'); // element 1
        expect(prompt).toContain('softly glowing markings'); // aura 2, Rare
        expect(prompt).toContain('clean stylised game art, crisp bold outlines'); // version 1's style
        expect(prompt).not.toContain('chibi'); // no longer every pet's proportions
        expect(prompt).toContain('plain flat pure white background'); // the ground cutout.ts removes
        expect(prompt).toContain('facing left'); // so a battle can mirror one pet to face the other
    });

    // Version 7: the persona decides what kind of creature it is, so two pets of one animal can be
    // as different as a sweet one and a sinister one.
    it('draws each persona as its own kind of creature', () => {
        const base = derivePetVisualTraits({ dna: DNA, rarity: 3 });
        const as = (persona: number) => buildPetPrompt({ ...base, persona }, DNA).prompt;
        expect(as(0)).toContain('an adorable squirrel-like creature');
        expect(as(0)).toContain('chibi proportions');
        expect(as(1)).toContain('a mighty squirrel-like creature');
        expect(as(2)).toContain('an eerie squirrel-like creature');
        expect(as(2)).toContain('creepy spooky creature art');
        expect(as(5)).toContain('half chrome machine');
        expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(as)).size).toBe(8);
    });

    it('gives each pet its signature feature', () => {
        const base = derivePetVisualTraits({ dna: DNA, rarity: 3 });
        expect(buildPetPrompt({ ...base, feature: 2 }, DNA).prompt).toContain('a long tail ending in a glowing lantern');
        expect(new Set(Array.from({ length: 16 }, (_, feature) => buildPetPrompt({ ...base, feature }, DNA).prompt)).size).toBe(16);
    });

    // A diffusion model weighs early words hardest, and the pose was the part it ignored.
    it('leads with the facing clause', () => {
        const { prompt } = buildPetPrompt(derivePetVisualTraits({ dna: DNA, rarity: 3 }), DNA);
        expect(prompt.startsWith('side view of a creature facing left')).toBe(true);
    });

    it('forbids in the negative prompt what the style promises', () => {
        const { negativePrompt } = buildPetPrompt(derivePetVisualTraits({ dna: DNA, rarity: 1 }), DNA);

        expect(negativePrompt).toContain('text');
        expect(negativePrompt).toContain('multiple creatures');
        expect(negativePrompt).toContain('photorealistic');
        // What the cut-out cannot tell from the pet, and what would stop it being cute.
        expect(negativePrompt).toContain('cast shadow');
        expect(negativePrompt).toContain('loose embers');
        expect(negativePrompt).toContain('facing right');
    });

    it('gives different pets different prompts', () => {
        const a = buildPetPrompt(derivePetVisualTraits({ dna: DNA, rarity: 3 }), DNA);
        const other = 12_11_05_61_88_13_42_09n;
        const b = buildPetPrompt(derivePetVisualTraits({ dna: other, rarity: 5 }), other);

        expect(b.prompt).not.toBe(a.prompt);
        expect(b.seed).not.toBe(a.seed);
    });

    it('varies the prompt across every trait axis independently', () => {
        const base = derivePetVisualTraits({ dna: DNA, rarity: 3 });
        const axes = ['element', 'body', 'animal', 'pattern', 'eyes', 'marking', 'aura'] as const;

        for (const axis of axes) {
            const shifted = { ...base, [axis]: base[axis] === 0 ? 1 : 0 };
            expect(buildPetPrompt(shifted, DNA).prompt).not.toBe(buildPetPrompt(base, DNA).prompt);
        }
    });
});

describe('prompt rungs, for a prompt the safety filter refused', () => {
    const traits = derivePetVisualTraits({ dna: DNA, rarity: 3 }); // a Water Sleek squirrel
    const at = (rung: number) => buildPetPrompt(traits, DNA, { rung }).prompt;

    it('starts from the whole prompt', () => {
        expect(at(0)).toBe(buildPetPrompt(traits, DNA).prompt);
    });

    it('drops the archetype, then the element, build and feature, then everything but the creature and the style', () => {
        expect(at(1)).not.toContain('slender and built for speed');
        expect(at(1)).toContain('water elemental creature');
        expect(at(1)).toContain('a wild shaggy mane');
        expect(at(2)).not.toContain('water elemental creature');
        expect(at(2)).not.toContain('a wild shaggy mane');
        expect(at(2)).not.toContain('a large jewel set in its brow');
        expect(at(2)).toContain('dappled gradient coat');
        expect(at(3)).not.toContain('dappled gradient coat');
        for (let rung = 0; rung < PROMPT_RUNGS; rung++) {
            expect(at(rung)).toContain('a feral squirrel-like creature');
            expect(at(rung)).toContain('plain flat pure white background');
            expect(at(rung).startsWith('side view of a creature facing left')).toBe(true);
        }
        expect(new Set([0, 1, 2, 3].map(at)).size).toBe(4);
    });

    it('stays on the last rung past the end, and keeps the seed', () => {
        expect(at(9)).toBe(at(PROMPT_RUNGS - 1));
        expect(buildPetPrompt(traits, DNA, { rung: 3 }).seed).toBe(seedFromDna(DNA));
    });

    it('moves the seed by the attempt, for a second painting of the same prompt', () => {
        const first = buildPetPrompt(traits, DNA);
        const second = buildPetPrompt(traits, DNA, { attempt: 1 });
        expect(second.prompt).toBe(first.prompt);
        expect(second.seed).toBe(first.seed + 1);
    });
});

/**
 * Words Phoenix's safety filter has refused, or that the audit of version 4's tables found most
 * likely to trip it: body words, a menacing pose, and child words beside "human" in the negative
 * prompt. The filter reads words, not intent, so a table phrase must say the same thing without
 * them. Matched as whole words or phrases.
 */
const RISKY = [
    'wet', 'glistening', 'sheen', 'bared', 'predatory', 'muscular', 'clenched', 'lithe', 'blush',
    'skin', 'tummy', 'belly', 'chest', 'breast', 'pouch', 'peeking', 'upright pose', 'devil',
    'hands', 'masked', 'strong tail', 'thick tail', 'baby', 'infant', 'toddler', 'child', 'kid',
    'nude', 'naked', 'sexy', 'seductive', 'flesh', 'blood', 'gore',
] as const;

describe('the prompt tables', () => {
    const phrases = (value: unknown): string[] =>
        typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(phrases) : [];

    it.each(Object.entries(PET_PROMPT_SOURCE))('%s holds none of the words the safety filter keys on', (_name, table) => {
        for (const phrase of phrases(table)) {
            for (const word of RISKY) {
                expect(new RegExp(`\\b${word}\\b`, 'i').test(phrase), `"${word}" in "${phrase}"`).toBe(false);
            }
        }
    });
});

describe('seedFromDna', () => {
    it('folds 16-digit DNA into a non-negative int32 seed', () => {
        for (const dna of [0n, 1n, DNA, 9_999_999_999_999_999n]) {
            const seed = seedFromDna(dna);
            expect(Number.isInteger(seed)).toBe(true);
            expect(seed).toBeGreaterThanOrEqual(0);
            expect(seed).toBeLessThan(2_147_483_647);
        }
    });

    it('is a pure function of DNA', () => {
        expect(seedFromDna(DNA)).toBe(seedFromDna(DNA));
    });
});

describe('summarisePet', () => {
    it('summarises a pet in one sentence', () => {
        expect(summarisePet(derivePetVisualTraits({ dna: DNA, rarity: 3 }))).toBe(
            'Rare Feral Water Squirrel (Sleek) with brow jewel, a dappled gradient coat, blazing eyes, and a cheeks marking.',
        );
    });

    it('says "no markings" rather than naming the None marking', () => {
        const traits = { ...derivePetVisualTraits({ dna: DNA, rarity: 1 }), marking: 0 };
        expect(summarisePet(traits)).toContain('no markings');
    });
});
