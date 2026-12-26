import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A guard over every GraphQL query the shared hooks send: one that selects a pet's `dna` must
 * select its `speciesId` beside it.
 *
 * A 3.0 EVM pet's animal is its species id (body `speciesId % 8`, animal `speciesId >> 3`), and
 * `petVisualTraits`, `PetArt` and `petKindName` read the DNA only when there is no species id.
 * So a query that brings a pet's DNA to a screen without its species draws a different animal
 * than the one its owner raised, and nothing else catches it: the picture still renders, just as
 * the wrong creature. The Hall of Champions, the spouse lookups and Messages all shipped that way.
 */

const HOOKS = join(__dirname, '../../src/hooks');

/**
 * Hooks whose queries may select `dna` without `speciesId`, because the DNA they read is never
 * drawn. Each needs its reason; a hook that draws a pet does not belong here. Neither selects
 * `dna` in a GraphQL query today (dialogue posts the DNA in a REST body for the persona, growth
 * reads the chain), and they are listed so that reading DNA there for those purposes stays an
 * explicit choice rather than an oversight.
 */
const ALLOWED: Record<string, string> = {
    'battle/useBattleDialogue.ts': 'the DNA becomes a persona for the banter, never a picture',
    'pets/usePetGrowth.ts': 'the DNA feeds the growth numbers on the sheet, never a picture',
};

const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? walk(join(dir, entry.name))
            : /\.tsx?$/.test(entry.name)
              ? [join(dir, entry.name)]
              : [],
    );

/** The GraphQL operations in a source file: its template strings that open a query or mutation. */
const operationsIn = (source: string): string[] =>
    (source.match(/`[^`]*`/g) ?? []).filter((text) => /\b(query|mutation)\b[^{]*\{/.test(text));

/**
 * The fields of every selection set in a query that selects `dna` but not `speciesId`, one
 * string per such set. A field with a sub-selection counts in its parent's set, so a pet's own
 * fields are checked together, apart from anything nested in it.
 */
const selectionsMissingSpecies = (query: string): string[] => {
    const stack: string[][] = [];
    const missing: string[] = [];
    // Arguments are not fields: drop everything inside parentheses first.
    let text = query;
    for (let previous = ''; previous !== text; ) {
        previous = text;
        text = text.replace(/\([^()]*\)/g, ' ');
    }
    for (const token of text.match(/[{}]|[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
        if (token === '{') stack.push([]);
        else if (token === '}') {
            const fields = stack.pop() ?? [];
            if (fields.includes('dna') && !fields.includes('speciesId')) missing.push(fields.join(' '));
        } else stack.at(-1)?.push(token);
    }
    return missing;
};

describe('the shared hooks select a pet species wherever they select its DNA', () => {
    const files = walk(HOOKS).map((file) => ({
        path: relative(HOOKS, file).split('\\').join('/'),
        operations: operationsIn(readFileSync(file, 'utf8')),
    }));

    it('finds the queries it guards, so an empty scan cannot pass for a clean one', () => {
        const selectingDna = files.filter(({ operations }) => operations.some((op) => /\bdna\b/.test(op)));
        expect(selectingDna.map(({ path }) => path)).toEqual(
            expect.arrayContaining([
                'battle/useOpponents.ts',
                'leaderboard/useLeaderboard.ts',
                'pets/useAllPets.ts',
                'pets/usePetNames.ts',
                'pets/useSearchPets.ts',
                'pets/useSpousePet.ts',
            ]),
        );
    });

    it('selects speciesId beside dna in every query outside the allow-list', () => {
        const offenders = files
            .filter(({ path }) => !(path in ALLOWED))
            .flatMap(({ path, operations }) => operations.flatMap((op) => selectionsMissingSpecies(op).map((set) => `${path}: { ${set} }`)));
        expect(offenders).toEqual([]);
    });

    it('lists only hooks that exist, each with its reason', () => {
        for (const [path, reason] of Object.entries(ALLOWED)) {
            expect(existsSync(join(HOOKS, path)), path).toBe(true);
            expect(reason.length, path).toBeGreaterThan(0);
        }
    });

    it('catches a pet selected with its DNA alone, nested or not', () => {
        expect(selectionsMissingSpecies('query A($id: String!) { pet(chain: "evm", id: $id) { id name dna } }')).toEqual(['id name dna']);
        expect(selectionsMissingSpecies('query B { board { entries { id dna speciesId } owner } }')).toEqual([]);
        expect(selectionsMissingSpecies('query C { thread { pets { petId dna } speciesId } }')).toEqual(['petId dna']);
    });
});
