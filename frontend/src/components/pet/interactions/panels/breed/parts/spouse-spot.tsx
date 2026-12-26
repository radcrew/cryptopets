import React, { useMemo } from 'react';
import { useSpousePet, type Pet, type PetChain } from '@shared/core';

import PetStage from '@components/game/pet-stage';
import styles from '../nest.module.css';

type SpouseSpotProps = {
    chain: PetChain | null;
    /** The spouse's pet, once the chosen pet's marriage names it. */
    spouseId?: string;
    /** Said on the plaque while there is no spouse to show. */
    hint: string;
};

/**
 * The partner on the spouse tab: the spouse's pet standing on the breeding lab's other pedestal,
 * facing the nest as the second parent does, with its name on the plaque. It belongs to another
 * player, so there are no keys to cycle it; it is whichever pet the chosen one is married to.
 */
const SpouseSpot: React.FC<SpouseSpotProps> = ({ chain, spouseId, hint }) => {
    const spouse = useSpousePet(chain, spouseId ?? '');
    const pet = useMemo<Pet | null>(() => {
        if (!spouseId || !spouse.dna) return null;
        try {
            return {
                id: spouseId,
                chain: chain ?? 'evm',
                name: spouse.name ?? `#${spouseId}`,
                level: spouse.level ?? 1,
                dna: BigInt(spouse.dna),
                rarity: spouse.rarity ?? 1,
                // A 3.0 EVM pet's animal is its species id, not its DNA.
                speciesId: spouse.speciesId,
            } as Pet;
        } catch {
            return null;
        }
    }, [chain, spouseId, spouse.dna, spouse.name, spouse.level, spouse.rarity, spouse.speciesId]);

    return (
        <div className={styles.parent}>
            <PetStage
                pet={pet}
                tone="magenta"
                ground="lab"
                emptyHint={hint}
                paired
                plate={false}
                className={styles.carouselStage}
            />
            <div className={styles.plaque}>
                <span className={styles.plaqueText}>
                    {spouseId ? (
                        <>
                            <b>{spouse.name ?? `#${spouseId}`}</b>
                            <small>Partner&apos;s pet{spouse.level ? ` · Lv ${spouse.level}` : ''}</small>
                        </>
                    ) : (
                        <small>{hint}</small>
                    )}
                </span>
            </div>
        </div>
    );
};

export default SpouseSpot;
