import { describe, it, expect } from 'vitest';
import { buildPersona, renderPersona } from '../../../../src/features/dialogue/llm/persona';
import type { PetPersonaInput } from '../../../../src/features/dialogue/dialogue.types';

const pet = (overrides: Partial<PetPersonaInput> = {}): PetPersonaInput => ({
    petId: 'pet-1',
    name: 'Whatever',
    level: 1,
    rarity: 1,
    dna: '0',
    winCount: 0,
    lossCount: 0,
    ...overrides,
});

describe('buildPersona', () => {
    it('reads the element from DNA pair 0, not the whole DNA', () => {
        // 700 % 6 is 4 (shadow), but pair 0 is 00, which is fire, as combat and the art read it.
        expect(buildPersona(pet({ dna: '700' }), 'evm')).toMatchObject({ element: 'fire', petClass: 'Fire Fox' });
        expect(buildPersona(pet({ dna: '123407' }), 'evm')).toMatchObject({ element: 'water', petClass: 'Water Dragon' });
    });

    it('maps pair 0 % 6 to element and class in lockstep', () => {
        expect(buildPersona(pet({ dna: '0' }), 'evm')).toMatchObject({ element: 'fire', petClass: 'Fire Fox' });
        expect(buildPersona(pet({ dna: '1' }), 'evm')).toMatchObject({ element: 'water', petClass: 'Water Dragon' });
        expect(buildPersona(pet({ dna: '2' }), 'evm')).toMatchObject({ element: 'electric', petClass: 'Electric Cat' });
        expect(buildPersona(pet({ dna: '3' }), 'evm')).toMatchObject({ element: 'nature', petClass: 'Nature Beast' });
        expect(buildPersona(pet({ dna: '4' }), 'evm')).toMatchObject({ element: 'shadow', petClass: 'Shadow Hound' });
        expect(buildPersona(pet({ dna: '5' }), 'evm')).toMatchObject({ element: 'cosmic', petClass: 'Cosmic Owl' });
        // wraps around
        expect(buildPersona(pet({ dna: '6' }), 'evm')).toMatchObject({ element: 'fire', petClass: 'Fire Fox' });
    });

    it('falls back to fire/index 0 when dna is not a valid bigint', () => {
        expect(buildPersona(pet({ dna: 'not-a-number' }), 'evm')).toMatchObject({
            element: 'fire',
            petClass: 'Fire Fox',
        });
    });

    it('names all seven EVM tiers, defaulting to Unknown', () => {
        const names = [1, 2, 3, 4, 5, 6, 7].map((rarity) => buildPersona(pet({ rarity }), 'evm').rarity);
        expect(names).toEqual(['Common', 'Uncommon', 'Rare', 'Epic', 'Mythic', 'Legendary', 'Fable']);
        expect(buildPersona(pet({ rarity: 8 }), 'evm').rarity).toBe('Unknown');
    });

    it('keeps the five-tier scale for Solana pets, where 5 is Legendary', () => {
        expect(buildPersona(pet({ rarity: 5 }), 'solana').rarity).toBe('Legendary');
        expect(buildPersona(pet({ rarity: 1 }), 'solana').rarity).toBe('Common');
        expect(buildPersona(pet({ rarity: 6 }), 'solana').rarity).toBe('Unknown');
    });

    it('formats the win/loss record and carries petId + level', () => {
        const p = buildPersona(pet({ petId: 'xyz', level: 4, winCount: 3, lossCount: 1 }), 'evm');
        expect(p.petId).toBe('xyz');
        expect(p.level).toBe(4);
        expect(p.record).toBe('3W/1L');
    });

    describe('temperament', () => {
        it('describes an untested rookie', () => {
            const t = buildPersona(pet({ level: 1, winCount: 0, lossCount: 0 }), 'evm').temperament;
            expect(t).toContain('untested but eager to prove itself');
            expect(t).toContain('rookie');
        });

        it('describes a supremely confident veteran', () => {
            const t = buildPersona(pet({ level: 9, winCount: 10, lossCount: 1 }), 'evm').temperament;
            expect(t).toContain('supremely confident');
            expect(t).toContain('veteran');
        });

        it('describes an underdog seasoned fighter', () => {
            const t = buildPersona(pet({ level: 5, winCount: 1, lossCount: 5 }), 'evm').temperament;
            expect(t).toContain('an underdog with a chip on its shoulder');
            expect(t).toContain('seasoned fighter');
        });

        it('describes a self-assured fighter when wins slightly outnumber losses', () => {
            const t = buildPersona(pet({ level: 3, winCount: 3, lossCount: 2 }), 'evm').temperament;
            expect(t).toContain('self-assured');
        });

        it('describes even-tempered when wins equal losses', () => {
            const t = buildPersona(pet({ level: 3, winCount: 3, lossCount: 3 }), 'evm').temperament;
            expect(t).toContain('even-tempered with something to prove');
        });

        it('uses the element tone prefix', () => {
            const t = buildPersona(pet({ dna: '0' }), 'evm').temperament; // fire
            expect(t.startsWith('hot-headed and aggressive')).toBe(true);
        });
    });
});

describe('renderPersona', () => {
    it('renders a compact fragment and never includes the pet name', () => {
        const p = buildPersona(pet({ name: 'SECRET_NAME', dna: '1', rarity: 3, level: 2, winCount: 5, lossCount: 2 }), 'evm');
        const rendered = renderPersona(p);
        expect(rendered).toBe(
            'water Water Dragon, Rare, level 2, record 5W/2L. cool, flowing, and sly; supremely confident rookie.',
        );
        expect(rendered).not.toContain('SECRET_NAME');
    });
});
