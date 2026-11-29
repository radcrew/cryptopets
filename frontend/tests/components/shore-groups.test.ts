import { describe, expect, it } from 'vitest';
import type { Pet } from '@shared/core';

import { shoreGroups } from '@components/shore/groups';

const pet = (id: string) => ({ id }) as Pet;
const ids = (groups: Pet[][]) => groups.map((group) => group.map((p) => p.id).join('+'));

describe('shoreGroups', () => {
    it('walks everyone alone until their marriages are read', () => {
        expect(ids(shoreGroups([pet('1'), pet('2')], {}, 8))).toEqual(['1', '2']);
    });

    it('brings a spouse from further down the list to walk beside its partner', () => {
        expect(ids(shoreGroups([pet('1'), pet('2'), pet('3')], { '1': '3', '2': null }, 8))).toEqual(['1+3', '2']);
    });

    it('keeps to the cap, letting a pair that would go over it walk as the one pet', () => {
        expect(ids(shoreGroups([pet('1'), pet('2'), pet('3')], { '2': '3', '3': '2' }, 2))).toEqual(['1', '2']);
    });

    it('lets a pet whose spouse belongs to someone else walk alone', () => {
        expect(ids(shoreGroups([pet('1')], { '1': '99' }, 8))).toEqual(['1']);
    });
});
