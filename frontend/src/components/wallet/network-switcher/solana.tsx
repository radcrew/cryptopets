import React from 'react';
import clsx from 'clsx';
import { useSolanaPublicKey } from '@chains/solana/useSolanaPublicKey';
import { solanaNetworkNameFromCluster } from '@constants/chains/solana';
import styles from './index.module.css';

interface SolanaNetworkSwitcherProps {
    className?: string;
}

/** The cluster this build talks to, set at build time (`VITE_SOLANA_CLUSTER`). */
const NETWORK_NAME = solanaNetworkNameFromCluster(import.meta.env.VITE_SOLANA_CLUSTER);

/**
 * The Solana network the game runs on, shown beside the wallet.
 *
 * A label, not a picker. The connection's RPC is fixed when the app starts, so a list of
 * clusters to choose from only ever changed its own label, and always opened on "Solana Local"
 * whatever the build used.
 */
const SolanaNetworkSwitcher: React.FC<SolanaNetworkSwitcherProps> = ({ className }) => {
    // Shown for a wallet from wallet-adapter or from Dynamic alike.
    const connected = useSolanaPublicKey() !== null;

    if (!connected) return null;

    return (
        <div className={clsx(styles.networkSwitcher, className)}>
            <span className={styles.trigger} title="The Solana network this game runs on">
                <span className={styles.info}>
                    <span className={styles.name}>{NETWORK_NAME}</span>
                </span>
            </span>
        </div>
    );
};

export default SolanaNetworkSwitcher;
