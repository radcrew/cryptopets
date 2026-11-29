import React from 'react';
import { type OpponentPet, type Pet, type PetChain } from '@shared/core';
import MarriageCard from './marriage-card';
import styles from '../index.module.css';
import Icon, { HeartIcon } from '@components/ui/icon';

export type ActiveMarriagesProps = {
    chainPets: Pet[];
    chain: PetChain | null;
    petById: Map<string, OpponentPet>;
    busy: boolean;
    onDivorce: (petId: string) => void;
};

/** "Your marriages" section — one card per married pet (others render nothing). */
const ActiveMarriages: React.FC<ActiveMarriagesProps> = ({
    chainPets,
    chain,
    petById,
    busy,
    onDivorce,
}) => (
    <div className={styles.statusSection}>
        <span className={styles.statusLabel}>
            <Icon as={HeartIcon} glow="none" />
            Your marriages
        </span>
        <ul className={styles.list}>
            {chainPets.map((p) => (
                <MarriageCard
                    key={p.id}
                    pet={p}
                    chain={chain}
                    petById={petById}
                    busy={busy}
                    onDivorce={onDivorce}
                />
            ))}
        </ul>
    </div>
);

export default ActiveMarriages;
