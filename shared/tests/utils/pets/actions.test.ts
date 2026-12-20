import { describe, expect, it } from 'vitest';

import {
    chainLevelOf,
    levelUpBlockReason,
    levelUpPrice,
    MAX_PET_LEVEL,
    nameByteLength,
    petNameProblem,
    renameBlockReason,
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

describe('levelUpPrice', () => {
    it('scales with the chain level on EVM, as PetCore.levelUp does', () => {
        // level 5: 1000 * (100 + 4²) / 100
        expect(levelUpPrice('evm', 1000n, 5)).toBe(1160n);
    });

    it('is the flat fee on Solana, whatever the level', () => {
        expect(levelUpPrice('solana', 1000n, 5)).toBe(1000n);
        expect(levelUpPrice('solana', 1000n, 40)).toBe(1000n);
    });
});

describe('levelUpBlockReason', () => {
    it('lets a pet whose levels agree level up', () => {
        expect(levelUpBlockReason(pet({ level: 3 }))).toBeNull();
    });

    it('stops a pet at the cap', () => {
        expect(levelUpBlockReason(pet({ level: MAX_PET_LEVEL }))).toMatch(/highest level/);
    });

    it('says why a pet above its chain level would gain nothing', () => {
        expect(levelUpBlockReason(pet({ level: 6, chainLevel: 1 }))).toBe(
            'Yasu is level 6 from battles. A paid level-up raises the level kept on chain, which is 1, so it would not change anything yet.',
        );
    });
});

describe('renameBlockReason', () => {
    it('checks the chain level, not the battle level', () => {
        expect(renameBlockReason(pet({ level: 6, chainLevel: 1 }), 2)).toMatch(/level 1 on chain/);
        expect(renameBlockReason(pet({ level: 2 }), 2)).toBeNull();
    });

    it('asks for a level-up when both levels are below the floor', () => {
        expect(renameBlockReason(pet({ level: 1 }), 2)).toBe('Renaming needs a level 2 pet. Level Yasu up first.');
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
