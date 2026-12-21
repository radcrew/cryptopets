import React, { useState } from 'react';
import { useChainCapabilities, useSyncMetadata } from '@shared/core';
import NeonButton from '@components/ui/neon-button';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './sync-metadata-button.module.css';

type SyncMetadataButtonProps = {
    /** Pet to sync; nothing renders on EVM or when petId is absent. */
    petId?: string;
};

/**
 * Re-syncs a Solana pet's Metaplex Core NFT attributes from on-chain state.
 * Most useful after level-up or battle wins where level/XP changed.
 * Permissionless — the connected wallet just pays the tx fee.
 */
const SyncMetadataButton: React.FC<SyncMetadataButtonProps> = ({ petId }) => {
    const { activeKind } = useChainCapabilities();
    const { sync, isPending, error } = useSyncMetadata();
    // A failure before the transaction is sent (the pet's asset key not read yet) never reaches
    // the mutation's own error, so it is kept here to be said all the same.
    const [failed, setFailed] = useState<unknown>(null);
    useErrorAlert(error ?? failed, 'sync-metadata', 'The NFT could not be synced. Please try again.');

    if (activeKind !== 'solana' || !petId) return null;

    return (
        <div className={styles.sync}>
            <p className={styles.note}>Your pet&apos;s NFT still shows its old level until it is synced.</p>
            <NeonButton
                tone="ghost"
                size="sm"
                disabled={isPending}
                onClick={() => {
                    setFailed(null);
                    sync(petId).catch(setFailed);
                }}
            >
                {isPending ? 'Syncing NFT…' : 'Sync NFT metadata'}
            </NeonButton>
        </div>
    );
};

export default SyncMetadataButton;
