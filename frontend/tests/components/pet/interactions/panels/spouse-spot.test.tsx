import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const spouse = { name: 'Juniper', level: 4, dna: '9464978781602373', rarity: 2, speciesId: 72 as number | undefined };
vi.mock('@shared/core', () => ({ useSpousePet: () => spouse }));

/** The pet the lab's other pedestal was handed. */
const stood: unknown[] = [];
vi.mock('@components/game/pet-stage', () => ({
    default: ({ pet }: { pet: unknown }) => {
        stood.push(pet);
        return null;
    },
}));

import SpouseSpot from '@components/pet/interactions/panels/breed/parts/spouse-spot';

describe('SpouseSpot', () => {
    // A 3.0 EVM pet's animal is its species id: drawn from its DNA alone, the spouse on the
    // breeding lab's drum was another animal than the one its owner married.
    it('stands the spouse on its pedestal as its species, on its own chain', () => {
        render(<SpouseSpot chain="evm" spouseId="7" hint="Choose a married pet." />);

        expect(stood.at(-1)).toMatchObject({ id: '7', chain: 'evm', speciesId: 72, dna: 9464978781602373n });
    });
});
