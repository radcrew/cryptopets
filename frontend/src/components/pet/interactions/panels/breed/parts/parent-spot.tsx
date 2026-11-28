import React from 'react';
import { getPetProperties, type Pet } from '@shared/core';

import PetStage from '@components/game/pet-stage';
import styles from '../nest.module.css';

/** The four DNA stats, as chips under the pedestal. AGI has no backing in the data model,
 *  so the fourth is VIT (life), as on a pet's sheet. */
const STATS = [
    { label: 'STR', key: 'attack' },
    { label: 'INT', key: 'intelligence' },
    { label: 'DEF', key: 'defense' },
    { label: 'VIT', key: 'life' },
] as const;

type ParentSpotProps = {
    pet: Pet | null;
    /** Said on the empty pedestal. */
    emptyHint: string;
    /** What the cycle keys move through, in their names: "Next first parent". */
    cycleName: string;
    onPrev?: () => void;
    onNext?: () => void;
};

/** One parent on its pedestal beside the nest, with its stats, and keys either side of it to
 *  cycle to another, as a carousel does. */
const ParentSpot: React.FC<ParentSpotProps> = ({ pet, emptyHint, cycleName, onPrev, onNext }) => {
    const props = pet ? getPetProperties(pet) : null;
    return (
        <div className={styles.parent}>
            <div className={styles.carousel}>
                {onPrev && (
                    <button type="button" className={styles.cycleKey} onClick={onPrev} aria-label={`Previous ${cycleName}`}>
                        ◀
                    </button>
                )}
                <PetStage pet={pet} tone="amber" emptyHint={emptyHint} paired className={styles.carouselStage} />
                {onNext && (
                    <button type="button" className={styles.cycleKey} onClick={onNext} aria-label={`Next ${cycleName}`}>
                        ▶
                    </button>
                )}
            </div>
            {props && (
                <div className={styles.facts}>
                    <ul className={styles.stats} aria-label="Stats">
                        {STATS.map((s) => (
                            <li key={s.label}>
                                <small>{s.label}</small>
                                <b>{props[s.key]}</b>
                            </li>
                        ))}
                    </ul>
                    {pet?.breedCount != null && <span className={styles.bred}>Bred {pet.breedCount}×</span>}
                </div>
            )}
        </div>
    );
};

export default ParentSpot;
