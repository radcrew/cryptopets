import React from 'react';
import StateCard from '@components/common/state-card';
import GateScene from '@components/game/gate-scene';

export type WalletGateProps = {
    /** The page's own title, so the gate reads as that page with its door shut. */
    title: React.ReactNode;
    /** What connecting a wallet opens here. */
    text: string;
    back?: () => void;
    /** Extra classes on the page's frame, as the page itself passes them to `StateCard`. */
    containerClassName?: string;
};

/**
 * The page a feature shows while no wallet is connected: its own title and back key, and the
 * wallet gate saying what connecting opens and where the key to do it is.
 */
const WalletGate: React.FC<WalletGateProps> = ({ title, text, back, containerClassName }) => (
    <StateCard containerClassName={containerClassName} title={title} back={back}>
        <GateScene
            kind="wallet"
            title="Connect your wallet"
            text={text}
            hint="Use the Connect Wallet key at the top of the screen."
        />
    </StateCard>
);

export default WalletGate;
