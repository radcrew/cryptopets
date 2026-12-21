import React from 'react';
import { type OpponentPet, type Pet, type PetChain } from '@shared/core';
import NeonButton from '@components/ui/neon-button';
import MarriageCard from './marriage-card';
import styles from '../index.module.css';
import Icon, { HeartIcon } from '@components/ui/icon';

export type ActiveMarriagesProps = {
    /** The player's married pets, each with its spouse's pet id. */
    married: { pet: Pet; spouseId: string }[];
    chain: PetChain | null;
    petById: Map<string, OpponentPet>;
    busy: boolean;
    /** Divorcing is on chain alone, so it needs the wallet and nothing more. */
    isConnected: boolean;
    /** The marriage reads are still on their way. */
    isLoading: boolean;
    /** The marriage reads failed and found nobody, so "no marriages" would not be known. */
    failed: boolean;
    onRetry: () => void;
    onDivorce: (petId: string, spouseId: string) => void;
};

/**
 * "Your marriages": one card per married pet. Says it is still reading, or that the reads
 * failed, rather than that there are none, since either would look exactly like no marriages.
 */
const ActiveMarriages: React.FC<ActiveMarriagesProps> = ({
    married,
    chain,
    petById,
    busy,
    isConnected,
    isLoading,
    failed,
    onRetry,
    onDivorce,
}) => (
    <div className={styles.statusSection}>
        <span className={styles.statusLabel}>
            <Icon as={HeartIcon} glow="none" />
            Your marriages
        </span>
        {isLoading ? (
            <p className={styles.marriagesNote}>Reading your marriages…</p>
        ) : failed ? (
            <div className={styles.marriagesNote} role="alert">
                <p>Your marriages could not be read.</p>
                <NeonButton tone="ghost" size="xs" onClick={onRetry}>
                    Try again
                </NeonButton>
            </div>
        ) : married.length === 0 ? (
            <p className={styles.marriagesNote}>No married pets yet. Send a proposal to find a match.</p>
        ) : (
            <ul className={styles.list}>
                {married.map(({ pet, spouseId }) => (
                    <MarriageCard
                        key={pet.id}
                        pet={pet}
                        spouseId={spouseId}
                        chain={chain}
                        petById={petById}
                        busy={busy}
                        isConnected={isConnected}
                        onDivorce={onDivorce}
                    />
                ))}
            </ul>
        )}
    </div>
);

export default ActiveMarriages;
