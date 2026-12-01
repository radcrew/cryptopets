import { useCallback, useEffect, useState } from 'react';
import type { Pet } from '@shared/core';

/** Each pet's level when this browser last showed it, keyed `chain:id`. */
const SEEN_KEY = 'cp.levels.seen';

type Seen = Record<string, number>;

const keyOf = (pet: Pet) => `${pet.chain}:${pet.id}`;

const readSeen = (): Seen => {
    try {
        const raw = localStorage.getItem(SEEN_KEY);
        const seen: unknown = raw ? JSON.parse(raw) : {};
        return seen && typeof seen === 'object' && !Array.isArray(seen) ? (seen as Seen) : {};
    } catch {
        return {};
    }
};

const writeSeen = (seen: Seen) => {
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch {
        // A private window or blocked storage: a level-up simply goes unmarked, nothing worse.
    }
};

/**
 * Which pets have levelled up since this browser last showed them, so the Shore can make
 * them glow until the player taps them.
 *
 * A pet seen for the first time is recorded at its level without glowing, so only a rise from
 * here counts. Levels are recorded only once `settled` (the pet list's `progressSettled`):
 * before that they are the chain's frozen levels, and recording one would make the real
 * level, arriving a moment later, look like a level-up.
 */
export const useLevelGlow = (pets: readonly Pet[], settled: boolean) => {
    const [seen, setSeen] = useState<Seen>(readSeen);

    useEffect(() => {
        if (!settled) return;
        // New pets, and any whose level fell (a stale record), are recorded as they are now.
        const stale = pets.filter((pet) => !(keyOf(pet) in seen) || pet.level < seen[keyOf(pet)]);
        if (stale.length === 0) return;
        const next = { ...seen };
        for (const pet of stale) next[keyOf(pet)] = pet.level;
        setSeen(next);
        writeSeen(next);
    }, [pets, settled, seen]);

    const hasRisen = useCallback(
        (pet: Pet) => settled && keyOf(pet) in seen && pet.level > seen[keyOf(pet)],
        [settled, seen],
    );

    /** The player has seen this pet's new level. */
    const acknowledge = useCallback(
        (pet: Pet) => {
            if (!settled || seen[keyOf(pet)] === pet.level) return;
            const next = { ...seen, [keyOf(pet)]: pet.level };
            setSeen(next);
            writeSeen(next);
        },
        [settled, seen],
    );

    return { hasRisen, acknowledge };
};
