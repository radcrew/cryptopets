import { useCallback, useEffect, useState } from 'react';
import { useMarriageInfo, type Pet } from '@shared/core';

type MarriageWitnessProps = {
    pet: Pet;
    /** Called once its marriage is read: the spouse's pet id, or null when single. */
    onRead: (petId: string, spouseId: string | null) => void;
};

/**
 * Reports one pet's marriage. On EVM a marriage is its own contract read per pet, so a list
 * that needs every pet's marriage gives each pet a witness, as the Marriage page's cards do.
 * Renders nothing.
 */
const MarriageWitness = ({ pet, onRead }: MarriageWitnessProps) => {
    const { isMarried, spouseId, isLoading } = useMarriageInfo(pet);
    const spouse = isMarried && spouseId !== undefined ? spouseId.toString() : null;
    useEffect(() => {
        if (!isLoading) onRead(pet.id, spouse);
    }, [pet.id, spouse, isLoading, onRead]);
    return null;
};

/**
 * Each pet's spouse as its witness reports it: absent until read, then a spouse's id or null.
 * Pair with one `MarriageWitness` per pet, given `onRead`.
 */
export const useSpouses = () => {
    const [spouses, setSpouses] = useState<Record<string, string | null>>({});
    const onRead = useCallback((petId: string, spouseId: string | null) => {
        setSpouses((prev) => (prev[petId] === spouseId && petId in prev ? prev : { ...prev, [petId]: spouseId }));
    }, []);
    return { spouses, onRead };
};

export default MarriageWitness;
