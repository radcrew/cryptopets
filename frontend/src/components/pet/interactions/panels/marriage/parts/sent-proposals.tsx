import React from 'react';
import { type OpponentPet, type Pet } from '@shared/core';
import OutgoingProposalRow from './outgoing-proposal-row';
import styles from '../index.module.css';

export type SentProposalsProps = {
    chainPets: Pet[];
    walletAddress: string | null;
    busy: boolean;
    isConnected: boolean;
    petById: Map<string, OpponentPet>;
    onCancel: (petId: string) => void;
};

/** Proposals this player has sent and can still take back. Each row draws itself only for a
 *  pet with a proposal out, and says so when there are none. */
const SentProposals: React.FC<SentProposalsProps> = ({ chainPets, walletAddress, busy, isConnected, petById, onCancel }) =>
    chainPets.length > 0 ? (
        <div className={styles.sentSection}>
            <span className={styles.sentLabel}>Sent proposals</span>
            <ul className={styles.proposalsList}>
                {chainPets.map((p) => (
                    <OutgoingProposalRow
                        key={p.id}
                        pet={p}
                        walletAddress={walletAddress}
                        petById={petById}
                        busy={busy}
                        isConnected={isConnected}
                        onCancel={onCancel}
                    />
                ))}
            </ul>
        </div>
    ) : null;

export default SentProposals;
