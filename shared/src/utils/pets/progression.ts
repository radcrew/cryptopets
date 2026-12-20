import type { Pet } from '../../types/pet';
import { PET_ELEMENT_NAMES } from './kindName';
import { getPetSkill } from './skills';

/**
 * The player's progress, as the Lodge shows it (docs/plan-moonlit-isle.md, "Progression").
 *
 * Everything here is computed from data the client already reads, under the rule that no
 * figure is invented: the bestiary from the player's own pets, the achievements from those
 * pets, the Ledger's receipts and their marriages. Nothing is stored, so nothing says when an
 * achievement was earned; it is earned the moment the data says so.
 */

/** The six kinds a pet's DNA picks from: its element (`getPetElement`), in DNA order. */
export const BESTIARY_KINDS = PET_ELEMENT_NAMES;

/** The eight skills a pet's species picks from (`getPetSkill`), in species order. */
export const BESTIARY_SKILLS = Array.from({ length: 8 }, (_, i) => getPetSkill(i)!.name);

export const BESTIARY_SIZE = BESTIARY_KINDS.length * BESTIARY_SKILLS.length;

export interface BestiaryEntry {
    kind: number;
    skill: number;
    /** The player's best pet of this kind and skill, or null when they have none. */
    best: Pet | null;
}

export interface Bestiary {
    /** One row per kind, one entry per skill in each. */
    rows: BestiaryEntry[][];
    /** Entries the player has a pet for, out of `BESTIARY_SIZE`. */
    owned: number;
    /** Kinds the player has any pet of, a species or not, out of `BESTIARY_KINDS.length`. */
    kindsSeen: number;
}

const kindOf = (pet: Pet): number => Number(pet.dna % BigInt(BESTIARY_KINDS.length));

/** The pet to show for an entry: the highest level, then the rarest, then the most wins. */
const better = (a: Pet, b: Pet): Pet => {
    if (a.level !== b.level) return a.level > b.level ? a : b;
    if (a.rarity !== b.rarity) return a.rarity > b.rarity ? a : b;
    if (a.winCount !== b.winCount) return a.winCount > b.winCount ? a : b;
    return a.id <= b.id ? a : b;
};

/**
 * The 48 entries, six kinds by eight skills, with the player's best pet in each they own.
 * A pet without a `speciesId` (older and Solana pets) has no skill to file it under, so it
 * counts towards its kind only.
 */
export function bestiaryOf(pets: readonly Pet[]): Bestiary {
    const rows: BestiaryEntry[][] = BESTIARY_KINDS.map((_, kind) =>
        BESTIARY_SKILLS.map((__, skill) => ({ kind, skill, best: null })),
    );
    const kinds = new Set<number>();
    for (const pet of pets) {
        const kind = kindOf(pet);
        kinds.add(kind);
        const skill = getPetSkill(pet.speciesId)?.index;
        if (skill === undefined) continue;
        const entry = rows[kind][skill];
        entry.best = entry.best ? better(entry.best, pet) : pet;
    }
    const owned = rows.flat().filter((entry) => entry.best !== null).length;
    return { rows, owned, kindsSeen: kinds.size };
}

export type AchievementId = 'first-win' | 'ten-wins' | 'first-hatch' | 'wedding' | 'level-ten' | 'ten-stones' | 'five-entries';

export interface Achievement {
    id: AchievementId;
    title: string;
    /** What earns it, in the player's words. */
    text: string;
    /** Where the figure comes from, so the player can check it. */
    source: string;
    goal: number;
    /** How far along the player is, or null while its source has not answered yet. */
    progress: number | null;
    earned: boolean;
}

export interface ProgressRecord {
    pets: readonly Pet[];
    /** Battles recorded in the player's Ledger, or null while it is being read. */
    ledgerBattles: number | null;
    /** Whether any of the player's pets is married, or null while that is being read. */
    married: boolean | null;
}

/** A trainer's totals across every pet, from the same merged records each pet shows. */
export function trainerTotals(pets: readonly Pet[]): { wins: number; losses: number; topLevel: number } {
    return {
        wins: pets.reduce((sum, pet) => sum + pet.winCount, 0),
        losses: pets.reduce((sum, pet) => sum + pet.lossCount, 0),
        topLevel: pets.reduce((top, pet) => Math.max(top, pet.level), 0),
    };
}

/** The Lodge's achievements, each with its progress and the source it was read from. */
export function achievementsOf({ pets, ledgerBattles, married }: ProgressRecord): Achievement[] {
    const { wins, topLevel } = trainerTotals(pets);
    const hatched = pets.some((pet) => (pet.generation ?? 1) >= 2) ? 1 : 0;
    const entries = bestiaryOf(pets).owned;
    const make = (
        id: AchievementId,
        title: string,
        text: string,
        source: string,
        goal: number,
        progress: number | null,
    ): Achievement => ({
        id,
        title,
        text,
        source,
        goal,
        progress: progress === null ? null : Math.min(progress, goal),
        earned: progress !== null && progress >= goal,
    });
    return [
        make('first-win', 'First victory', 'Win a battle.', "Your pets' records", 1, wins),
        make('ten-wins', 'Seasoned', 'Win ten battles.', "Your pets' records", 10, wins),
        make('first-hatch', 'First hatch', 'Hatch a pet in the Nest.', "Your pets' generations", 1, hatched),
        make('wedding', 'Wedding bells', 'Marry one of your pets.', 'Your marriages', 1, married === null ? null : married ? 1 : 0),
        make('level-ten', 'Veteran', 'Raise a pet to level 10.', "Your pets' levels", 10, topLevel),
        make('ten-stones', 'Carved in stone', 'Have ten battles in the Ledger.', 'The Ledger', 10, ledgerBattles),
        make('five-entries', 'Naturalist', 'Fill five entries in the bestiary.', 'The bestiary', 5, entries),
    ];
}
