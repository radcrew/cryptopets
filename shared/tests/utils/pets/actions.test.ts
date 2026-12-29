import { describe, expect, it } from 'vitest';

import {
    chainLevelOf,
    nameByteLength,
    petNameProblem,
    renameBlockReason,
    trainPrice,
    type OwnPet,
} from '../../../src/utils/pets/actions';

const pet = (over: Partial<OwnPet> = {}): OwnPet => ({
    id: '1',
    chain: 'evm',
    name: 'Yasu',
    dna: 0n,
    level: 1,
    rarity: 1,
    winCount: 0,
    lossCount: 0,
    readyAt: 0,
    ...over,
});

describe('chainLevelOf', () => {
    it('reads the chain level kept beside a merged battle level', () => {
        expect(chainLevelOf(pet({ level: 6, chainLevel: 1 }))).toBe(1);
    });

    it('falls back to the level when nothing was merged', () => {
        expect(chainLevelOf(pet({ level: 4 }))).toBe(4);
    });
});

describe('trainPrice', () => {
    it('is one flat fee on EVM, whatever the level, as GameLogic 3.0 charges it', () => {
        expect(trainPrice('evm', 1000n, 1)).toBe(1000n);
        expect(trainPrice('evm', 1000n, 40)).toBe(1000n);
    });

    it("scales with the level on Solana, as the program's train_fee_for does", () => {
        // level 5: 1000 * (100 + 2 * 5) / 100
        expect(trainPrice('solana', 1000n, 5)).toBe(1100n);
        // integer division, as on chain: 333 * 102 / 100 = 339.66
        expect(trainPrice('solana', 333n, 1)).toBe(339n);
    });
});

describe('renameBlockReason', () => {
    it('checks the chain level, not the battle level', () => {
        expect(renameBlockReason(pet({ level: 6, chainLevel: 1 }), 2)).toMatch(/level 1 on chain/);
        expect(renameBlockReason(pet({ level: 2 }), 2)).toBeNull();
    });

    it('asks for training when both levels are below the floor', () => {
        expect(renameBlockReason(pet({ level: 1 }), 2)).toBe('Renaming needs a level 2 pet. Train Yasu up first.');
    });
});

describe('names', () => {
    it('counts bytes the way the chains do', () => {
        expect(nameByteLength('Rex')).toBe(3);
        expect(nameByteLength('ルナ')).toBe(6);
    });

    it('refuses a name too short for the field, or too long for 32 bytes', () => {
        expect(petNameProblem(' a ', 2)).toBe('A name needs at least 2 letters.');
        expect(petNameProblem('', 1)).toBe('Give it a name.');
        expect(petNameProblem('ルナルナルナルナルナルナ')).toMatch(/too long/);
        expect(petNameProblem('Luna')).toBeNull();
    });
});
