import { useMemo } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { useDynamicSolanaWallet } from '@chains/solana/useDynamicSolanaWallet';

/**
 * The player's Solana address, from whichever way the wallet came in: wallet-adapter first, then
 * a wallet opened through Dynamic's modal, which never reaches wallet-adapter (see
 * `anchor-wallet.tsx`). Reading the adapter alone left a Dynamic player's wallet menu with no
 * network and no balance.
 */
export const useSolanaPublicKey = (): PublicKey | null => {
    const { publicKey, connected } = useWallet();
    const dynamicWallet = useDynamicSolanaWallet();
    const dynamicAddress = dynamicWallet?.address;

    return useMemo(() => {
        if (connected && publicKey) return publicKey;
        if (!dynamicAddress) return null;
        try {
            return new PublicKey(dynamicAddress);
        } catch {
            return null;
        }
    }, [connected, publicKey, dynamicAddress]);
};
