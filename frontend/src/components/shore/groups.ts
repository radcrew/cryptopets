import type { Pet } from '@shared/core';

/**
 * The pets on the beach, in order, as groups that walk together: one pet, or a married pair.
 *
 * Goes through the pets in list order. A pet whose spouse is also one of the player's pets
 * brings the spouse to walk beside it, even from further down the list. At most `cap` pets
 * in all: a pair that would go over it walks as the one pet instead, and its spouse takes
 * its own turn later if there is still room.
 *
 * `spouses` maps a pet's id to its spouse's id, or null when single; a pet not in it has not
 * been read yet and walks alone until it is.
 */
export const shoreGroups = (
    pets: readonly Pet[],
    spouses: Readonly<Record<string, string | null>>,
    cap: number,
): Pet[][] => {
    const byId = new Map(pets.map((pet) => [pet.id, pet]));
    const placed = new Set<string>();
    const groups: Pet[][] = [];
    let count = 0;
    for (const pet of pets) {
        if (count >= cap) break;
        if (placed.has(pet.id)) continue;
        const spouseId = spouses[pet.id];
        const spouse = spouseId ? byId.get(spouseId) : undefined;
        const group = spouse && !placed.has(spouse.id) && count + 2 <= cap ? [pet, spouse] : [pet];
        for (const member of group) placed.add(member.id);
        groups.push(group);
        count += group.length;
    }
    return groups;
};
