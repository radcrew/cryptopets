import React from 'react';
import { formatExpiry, type IncomingProposal, type OpponentPet } from '@shared/core';
import NeonButton from '@components/ui/neon-button';
import Icon, { HeartIcon } from '@components/ui/icon';
import ProposalPet from './proposal-pet';
import styles from '../index.module.css';

type IncomingProposalRowProps = {
    proposal: IncomingProposal;
    petById: Map<string, OpponentPet>;
    targetPetName: (id: string) => string;
    busy: boolean;
    /** Accepting is on chain alone, so it needs the wallet and nothing more. */
    isConnected: boolean;
    /** Why accepting would fail now (the pet has married since), or null when it can go ahead. */
    blockReason: string | null;
    onAccept: (proposal: IncomingProposal) => void;
};

/** A single incoming proposal row in the Accept tab. */
const IncomingProposalRow: React.FC<IncomingProposalRowProps> = ({
    proposal,
    petById,
    targetPetName,
    busy,
    isConnected,
    blockReason,
    onAccept,
}) => (
    <li className={styles.proposalCard}>
        <div className={styles.proposalPets}>
            <ProposalPet
                className={styles.proposalProposer}
                id={proposal.proposerPetId}
                pet={petById.get(proposal.proposerPetId)}
                name={proposal.proposerPetName}
            />
            <span className={styles.proposalArrow} aria-label="wants to marry">
                <Icon as={HeartIcon} glow="none" noGap />
            </span>
            <ProposalPet
                className={styles.proposalTarget}
                id={proposal.targetPetId}
                pet={petById.get(proposal.targetPetId)}
                name={targetPetName(proposal.targetPetId)}
                prefix="your "
            />
        </div>
        <div className={styles.proposalMeta}>
            <span className={styles.proposalExpiry}>
                {blockReason ?? `Expires ${formatExpiry(proposal.expiry)}`}
            </span>
            <NeonButton
                tone="emerald"
                size="xs"
                disabled={busy || !isConnected || Boolean(blockReason)}
                onClick={() => onAccept(proposal)}
            >
                Accept
            </NeonButton>
        </div>
    </li>
);

export default IncomingProposalRow;
