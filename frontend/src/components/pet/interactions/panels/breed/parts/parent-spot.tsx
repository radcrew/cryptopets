import React from 'react';
import { petKindName, type Pet } from '@shared/core';

import PetStage from '@components/game/pet-stage';
import StatChips from '@components/game/stat-chips';
import styles from '../nest.module.css';

type ParentSpotProps = {
    pet: Pet | null;
    /** Said on the pedestal's plaque while no pet stands on it. */
    emptyHint: string;
    /** What the cycle keys move through, in their names: "Next first parent". */
    cycleName: string;
    onPrev?: () => void;
    onNext?: () => void;
    /** Turns it to face right, toward the nest beside it: the parent on the left. */
    mirror?: boolean;
    /** Said under the pet's name on its plaque: how long it rests before it can breed again. */
    note?: string;
};

/**
 * One parent beside the nest, as the breeding lab's mockup stands it: the pet whole on its stone
 * pedestal, a stone plaque on the pedestal's front with keys either side of its name to cycle to
 * another of the player's pets, and its stats as chips under it.
 */
const ParentSpot: React.FC<ParentSpotProps> = ({ pet, emptyHint, cycleName, onPrev, onNext, mirror, note }) => (
    <div className={styles.parent}>
        <PetStage
            pet={pet}
            tone="amber"
            ground="lab"
            emptyHint={emptyHint}
            paired
            mirror={mirror}
            plate={false}
            className={styles.carouselStage}
        />
        <div className={styles.plaque}>
            {onPrev && (
                <button type="button" className={styles.cycleKey} onClick={onPrev} aria-label={`Previous ${cycleName}`}>
                    <span aria-hidden>◀</span>
                </button>
            )}
            <span className={styles.plaqueText}>
                {pet ? (
                    <>
                        <b>{pet.name}</b>
                        <small>
                            Lv {pet.level} · {petKindName(pet)}
                        </small>
                        {note && <small className={styles.resting}>{note}</small>}
                    </>
                ) : (
                    <small>{emptyHint}</small>
                )}
            </span>
            {onNext && (
                <button type="button" className={styles.cycleKey} onClick={onNext} aria-label={`Next ${cycleName}`}>
                    <span aria-hidden>▶</span>
                </button>
            )}
        </div>
        {pet && (
            <div className={styles.facts}>
                <StatChips pet={pet} />
                {pet.breedCount != null && <span className={styles.bred}>Bred {pet.breedCount}×</span>}
            </div>
        )}
    </div>
);

export default ParentSpot;
