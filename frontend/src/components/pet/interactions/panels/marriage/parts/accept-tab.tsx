import React from 'react';
import { type IncomingProposal, type OpponentPet } from '@shared/core';
import IncomingProposalRow from './incoming-proposal-row';
import styles from '../index.module.css';

export type AcceptTabProps = {
    proposals: IncomingProposal[];
    isLoading: boolean;
    busy: boolean;
    isConnected: boolean;
    /** Every pet on this chain, for resolving a proposal's counterpart to its art. */
    petById: Map<string, OpponentPet>;
    targetPetName: (id: string) => string;
    /** Why accepting a proposal would fail now, or null when it can go ahead. */
    acceptBlock: (proposal: IncomingProposal) => string | null;
    onAccept: (proposal: IncomingProposal) => void;
};

/** Pending proposals from other players to marry one of the user's pets. */
const AcceptTab: React.FC<AcceptTabProps> = ({
    proposals,
    isLoading,
    busy,
    isConnected,
    petById,
    targetPetName,
    acceptBlock,
    onAccept,
}) => (
    <div className={styles.tabPanel}>
        <p className={styles.tabHint}>
            Pending proposals from other players to marry one of your pets.
        </p>

        {isLoading ? (
            <div className={styles.proposalsEmpty}>Checking for proposals…</div>
        ) : proposals.length === 0 ? (
            <div className={styles.proposalsEmpty}>No pending proposals for your pets.</div>
        ) : (
            <ul className={styles.proposalsList}>
                {proposals.map((p) => (
                    <IncomingProposalRow
                        key={`${p.proposerPetId}-${p.targetPetId}`}
                        proposal={p}
                        petById={petById}
                        targetPetName={targetPetName}
                        busy={busy}
                        isConnected={isConnected}
                        blockReason={acceptBlock(p)}
                        onAccept={onAccept}
                    />
                ))}
            </ul>
        )}
    </div>
);

export default AcceptTab;
