import { describe, it, expect } from 'vitest';
import { mapEvmPet, type EvmRawPet } from '../../../src/utils/pets/mapEvmPet';

const raw: EvmRawPet = {
    name: 'Sparky',
    dna: 1234567890123456789n,
    level: 3,
    readyTime: 1_700_000_000n,
    rarity: 4,
};

describe('mapEvmPet', () => {
    it('maps a raw EVM pet into the normalized Pet shape', () => {
        const pet = mapEvmPet(raw, 7n);
        expect(pet).toEqual({
            id: '7',
            chain: 'evm',
            name: 'Sparky',
            dna: 1234567890123456789n,
            level: 3,
            rarity: 4,
            // PetCore has no battle record; the backend's is merged on later.
            winCount: 0,
            lossCount: 0,
            readyAt: 1_700_000_000,
        });
    });

    it('stringifies the tokenId and keeps dna as a bigint', () => {
        const pet = mapEvmPet(raw, 42n);
        expect(pet.id).toBe('42');
        expect(typeof pet.id).toBe('string');
        expect(typeof pet.dna).toBe('bigint');
    });

    it('coerces bigint-valued numeric fields to numbers', () => {
        const pet = mapEvmPet({ ...raw, level: 9n, rarity: 5n }, 1n);
        expect(pet.level).toBe(9);
        expect(pet.rarity).toBe(5);
        expect(typeof pet.level).toBe('number');
    });

    it('zeroes the battle record rather than reading one off the chain', () => {
        // PetCore stopped carrying win/loss when battles moved off chain, so there is
        // nothing to read. useBattleProgress merges the backend's record over this.
        const pet = mapEvmPet(raw, 1n);
        expect(pet.winCount).toBe(0);
        expect(pet.lossCount).toBe(0);
    });

    it('maps v2 fields when present and coerces them to numbers', () => {
        const pet = mapEvmPet(
            { ...raw, xp: 40n, generation: 2n, breedCount: 1n, speciesId: 17n, breedReadyAt: 1_700_000_500n, trainReadyAt: 1_700_000_900n },
            1n,
        );
        expect(pet.xp).toBe(40);
        expect(pet.generation).toBe(2);
        expect(pet.breedCount).toBe(1);
        expect(pet.speciesId).toBe(17);
        expect(pet.breedReadyAt).toBe(1_700_000_500);
        expect(pet.trainReadyAt).toBe(1_700_000_900);
    });

    it("keeps a bred pet's parents, and none for a starter, whose parents PetCore writes as 0", () => {
        expect(mapEvmPet({ ...raw, parent1Id: 183n, parent2Id: 169n }, 248n)).toMatchObject({ parent1Id: '183', parent2Id: '169' });
        const starter = mapEvmPet({ ...raw, parent1Id: 0n, parent2Id: 0n }, 1n);
        expect(starter.parent1Id).toBeUndefined();
        expect(starter.parent2Id).toBeUndefined();
    });

    it('leaves v2 fields undefined for v1 reads', () => {
        const pet = mapEvmPet(raw, 1n);
        expect(pet.xp).toBeUndefined();
        expect(pet.generation).toBeUndefined();
    });
});
