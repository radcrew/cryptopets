import { describe, expect, it } from 'vitest';

import type { Pet } from '../../../src/types/pet';
import {
    achievementsOf,
    bestiaryOf,
    BESTIARY_KINDS,
    BESTIARY_SIZE,
    BESTIARY_SKILLS,
    trainerTotals,
} from '../../../src/utils/pets/progression';

/** A pet of a given kind (its DNA modulo six) and, optionally, a species. */
const pet = (id: string, kind: number, extra: Partial<Pet> = {}): Pet => ({
    id,
    chain: 'evm',
    name: `Pet ${id}`,
    dna: BigInt(600 + kind),
    level: 1,
    rarity: 1,
    winCount: 0,
    lossCount: 0,
    readyAt: 0,
    ...extra,
});

describe('bestiaryOf', () => {
    it('is six kinds by eight skills', () => {
        expect(BESTIARY_KINDS).toHaveLength(6);
        expect(BESTIARY_SKILLS).toEqual(['Tank', 'Shell', 'Swift', 'Cunning', 'Fury', 'Sage', 'Rebirth', 'Bloodlust']);
        expect(BESTIARY_SIZE).toBe(48);
        const { rows } = bestiaryOf([]);
        expect(rows).toHaveLength(6);
        expect(rows.every((row) => row.length === 8)).toBe(true);
    });

    it('files a pet by its DNA kind and its species skill', () => {
        // Kind 1 (Water Dragon), species 10 (skill 10 % 8 = 2, Swift).
        const { rows, owned, kindsSeen } = bestiaryOf([pet('7', 1, { speciesId: 10 })]);
        expect(rows[1][2].best?.id).toBe('7');
        expect(owned).toBe(1);
        expect(kindsSeen).toBe(1);
    });

    it('shows the best pet of an entry: highest level, then rarest, then most wins', () => {
        const pets = [
            pet('1', 0, { speciesId: 0, level: 3, rarity: 1 }),
            pet('2', 0, { speciesId: 8, level: 5, rarity: 1 }),
            pet('3', 0, { speciesId: 16, level: 5, rarity: 3 }),
        ];
        expect(bestiaryOf(pets).rows[0][0].best?.id).toBe('3');
        expect(bestiaryOf(pets).owned).toBe(1);
    });

    it('counts a pet with no species towards its kind only', () => {
        const { owned, kindsSeen } = bestiaryOf([pet('1', 4), pet('2', 5, { speciesId: 3 })]);
        expect(owned).toBe(1);
        expect(kindsSeen).toBe(2);
    });
});

describe('trainerTotals', () => {
    it('adds every pet record and finds the highest level', () => {
        const pets = [pet('1', 0, { winCount: 3, lossCount: 1, level: 4 }), pet('2', 1, { winCount: 2, lossCount: 5, level: 9 })];
        expect(trainerTotals(pets)).toEqual({ wins: 5, losses: 6, topLevel: 9 });
    });
});

describe('achievementsOf', () => {
    const find = (list: ReturnType<typeof achievementsOf>, id: string) => list.find((a) => a.id === id)!;

    it('earns nothing for a new trainer, and says how far along each one is', () => {
        const list = achievementsOf({ pets: [pet('1', 0)], ledgerBattles: 0, married: false });
        expect(list).toHaveLength(7);
        expect(list.every((a) => !a.earned)).toBe(true);
        expect(find(list, 'level-ten').progress).toBe(1);
        expect(list.every((a) => a.source.length > 0)).toBe(true);
    });

    it('earns each one from its own source', () => {
        const pets = [
            pet('1', 0, { winCount: 7, level: 10, speciesId: 0 }),
            pet('2', 1, { winCount: 4, generation: 2, speciesId: 1 }),
            pet('3', 2, { speciesId: 2 }),
            pet('4', 3, { speciesId: 3 }),
            pet('5', 4, { speciesId: 4 }),
        ];
        const list = achievementsOf({ pets, ledgerBattles: 12, married: true });
        expect(list.every((a) => a.earned)).toBe(true);
        // Progress stops at the goal, so a bar never overflows.
        expect(find(list, 'ten-wins').progress).toBe(10);
        expect(find(list, 'ten-stones').progress).toBe(10);
    });

    it('treats a starter as generation 1 when the chain does not say', () => {
        const list = achievementsOf({ pets: [pet('1', 0)], ledgerBattles: 0, married: false });
        expect(find(list, 'first-hatch').earned).toBe(false);
    });

    it('claims nothing about a source that has not answered yet', () => {
        const list = achievementsOf({ pets: [], ledgerBattles: null, married: null });
        expect(find(list, 'ten-stones')).toMatchObject({ progress: null, earned: false });
        expect(find(list, 'wedding')).toMatchObject({ progress: null, earned: false });
    });
});
