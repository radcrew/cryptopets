import React from 'react';
import { useSpousePet, type OpponentPet, type Pet, type PetChain } from '@shared/core';
import NeonButton from '@components/ui/neon-button';
import PetArt from '@components/pet/pet-art';
import styles from '../index.module.css';
import Icon, { HeartIcon } from '@components/ui/icon';

type MarriageCardProps = {
    pet: Pet;
    /** The spouse's pet id, from the marriage reads for the whole list. */
    spouseId: string;
    chain: PetChain | null;
    petById: Map<string, OpponentPet>;
    onDivorce: (petId: string, spouseId: string) => void;
    busy: boolean;
    isConnected: boolean;
};

/** Romantic marriage card — shows both pets connected by a heart. */
const MarriageCard: React.FC<MarriageCardProps> = ({ pet, spouseId, chain, petById, onDivorce, busy, isConnected }) => {
    const fromMap = petById.get(spouseId);

    // Direct no-debounce fallback: single pet(chain, id) query fires immediately
    // when the bulk allPets map doesn't have this pet yet.
    const fetched = useSpousePet(chain, spouseId, { skip: Boolean(fromMap) });

    const spouseName = fromMap?.name ?? fetched.name ?? `#${spouseId}`;
    const spouseLevel = fromMap?.level ?? fetched.level;

    return (
        <li className={styles.card}>
            <div className={styles.pair}>
                <div className={styles.partnerSide}>
                    <span className={styles.partnerArt} aria-hidden>
                        <PetArt pet={pet} pose="love" />
                    </span>
                    <div className={styles.partner}>
                        <span className={styles.partnerName}>{pet.name}</span>
                        <span className={styles.partnerMeta}>
                            #{pet.id} · Lv {pet.level}
                        </span>
                    </div>
                </div>
                <span className={styles.heart} aria-hidden>
                    <Icon as={HeartIcon} glow="none" noGap />
                </span>
                <div className={styles.partnerSide}>
                    {/* Only the roster carries the spouse's dna, and so its art. The
                        single-pet fallback below returns a name and a level, which is
                        enough to identify the marriage but not to draw the pet. */}
                    {fromMap && (
                        <span className={styles.partnerArt} aria-hidden>
                            <PetArt pet={fromMap} pose="love" />
                        </span>
                    )}
                    <div className={styles.partner}>
                        <span className={styles.partnerName}>{spouseName}</span>
                        <span className={styles.partnerMeta}>
                            #{spouseId}
                            {spouseLevel != null ? ` · Lv ${spouseLevel}` : ''}
                        </span>
                    </div>
                </div>
            </div>
            <NeonButton tone="magenta" size="xs" onClick={() => onDivorce(pet.id, spouseId)} disabled={busy || !isConnected}>
                Divorce
            </NeonButton>
        </li>
    );
};

export default MarriageCard;
