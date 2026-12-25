import React from 'react';
import { useChainCapabilities, usePetList, useStarterPack } from '@shared/core';
import type { InteractionAction } from '@constants/routes';
import { HOME_PATH, STANDALONE_INTERACTION_HEADERS } from '@constants/routes';
import { Tones } from '@constants/tones';
import Icon from '@components/ui/icon';
import NeonButton from '@components/ui/neon-button';
import GateScene from '@components/game/gate-scene';
import { useParty } from '@contexts/party';
import DashboardPanel from '@components/common/dashboard-panel';
import StateCard from '@components/common/state-card';
import WalletGate from '@components/common/wallet-gate';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import '@components/pet/interactions/interactions.css';

export type InteractionStandaloneProps = {
    action: InteractionAction;
    /**
     * Draw the page while the pet list is still loading, instead of a full-page spinner. The
     * list is read from the chain through a public RPC and can take seconds, so a page whose
     * panels show their own loading state opens at once and fills in its pickers when it lands.
     */
    showWhileLoading?: boolean;
    children: React.ReactNode;
};

const InteractionStandalone: React.FC<InteractionStandaloneProps> = ({
    action,
    showWhileLoading = false,
    children,
}) => {
    const navigate = useIsleNavigate();
    const { isConnected } = useChainCapabilities();
    const { pets, isLoading, error, refetch } = usePetList();
    const { openSummon } = useParty();
    // A new wallet may still take the starter pack, or has one hatching.
    const packStatus = useStarterPack().status;
    const packOpen = packStatus === 'eligible' || packStatus === 'pending';
    const header = STANDALONE_INTERACTION_HEADERS[action];
    const goBack = () => navigate(HOME_PATH);

    // Per-view class drives the background wash + accent color (see interactions.css).
    const viewClass = `interaction-standalone interaction-standalone--${action}`;

    const title = (
        <>
            <Icon as={header.Icon} tone={Tones.Amber} />
            {header.label}
        </>
    );

    if (!isConnected) {
        return (
            <WalletGate containerClassName={viewClass} title={title} back={goBack} text="Connect your wallet to interact with your pets." />
        );
    }

    const loading = isLoading && pets.length === 0;

    if (loading && !showWhileLoading) {
        return (
            <DashboardPanel
                className={`pet-interactions ${viewClass}`}
                title={title}
                back={goBack}
            >
                <div className="loading-container">
                    <div className="loading-spinner"></div>
                    <p>Loading your pets...</p>
                </div>
            </DashboardPanel>
        );
    }

    // A read that failed is not an empty party: saying "no pets yet" and offering to summon one
    // would send a player who has pets to pay for another. Checked before the empty list for
    // that reason.
    if (!loading && pets.length === 0 && error) {
        return (
            <StateCard containerClassName={viewClass} title={title} back={goBack}>
                <GateScene
                    kind="egg"
                    title="Your pets could not be found"
                    text="The chain did not answer when your pets were asked for. This is usually brief."
                >
                    <NeonButton tone="amber" onClick={() => refetch()}>
                        Try again
                    </NeonButton>
                </GateScene>
            </StateCard>
        );
    }

    // Only once loading is over: an empty list mid-load is not "no pets".
    if (!loading && pets.length === 0) {
        return (
            <StateCard containerClassName={viewClass} title={title} back={goBack}>
                <GateScene kind="egg" title="No pets yet" text="You don't have any pets yet. Summon one to begin.">
                    {packOpen && (
                        <NeonButton tone="amber" onClick={() => openSummon('pack')}>
                            Starter pack: 3 pets
                        </NeonButton>
                    )}
                    <NeonButton tone={packOpen ? 'ghost' : 'amber'} onClick={() => openSummon('one')}>
                        Summon a pet
                    </NeonButton>
                </GateScene>
            </StateCard>
        );
    }

    return (
        <StateCard containerClassName={viewClass} title={title} sub={header.sub} back={goBack}>
            {children}
        </StateCard>
    );
};

export default InteractionStandalone;
