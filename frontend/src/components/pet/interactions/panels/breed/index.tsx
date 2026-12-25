import React from 'react';
import { getRarityColor, getRarityName } from '@shared/core';
import TransactionStatus from '@components/common/transaction-status';
import NeonButton from '@components/ui/neon-button';
import BreedTabBar from './parts/breed-tab-bar';
import OwnPetsTab from './parts/own-pets-tab';
import WithSpouseTab from './parts/with-spouse-tab';
import StudFeeBalance from './parts/stud-fee-balance';
import StudFeeSetter from './parts/stud-fee-setter';
import { useBreedPanel } from '@hooks/breed/useBreedPanel';
import Celebration from '@components/game/celebration';
import PetArt from '@components/pet/pet-art';

const AWAITING_HINT = 'Hang tight—your new pet will show up in a moment.';

const BreedPanel: React.FC = () => {
    const {
        tab,
        onTabChange,
        ownPetsTab,
        withSpouseTab,
        breedButtonLabel,
        breedDisabled,
        onBreed,
        isAwaitingFulfillment,
        hatchling,
        onHatchlingSeen,
        hashHint,
        receipt,
    } = useBreedPanel();
    const child = hatchling?.pet ?? null;

    // Breeding is wholly on chain, so it asks for a connected wallet (which the controller
    // checks) and never for a game-server session.
    const breedButton = (
        <NeonButton tone="amber" onClick={onBreed} disabled={breedDisabled}>
            {breedButtonLabel}
        </NeonButton>
    );

    return (
        <>

            <BreedTabBar tab={tab} onChange={onTabChange} />

            {tab === 'own' && <OwnPetsTab {...ownPetsTab} breedAction={breedButton} />}

            {tab === 'spouse' && <WithSpouseTab {...withSpouseTab} breedAction={breedButton} />}

            <StudFeeBalance />
            <StudFeeSetter />

            {isAwaitingFulfillment && <p className="pending-hint">{AWAITING_HINT}</p>}

            {hatchling && (
                <Celebration
                    intro="egg"
                    title="It hatched!"
                    sub={child ? `Meet ${child.name}, a ${getRarityName(child.rarity, child.chain)} pet` : `Meet ${hatchling.name}`}
                    art={child ? <PetArt pet={child} whole pose="happy" /> : undefined}
                    tone={child ? getRarityColor(child.rarity, child.chain) : undefined}
                    sound="hatch"
                    onClose={onHatchlingSeen}
                />
            )}

            {hashHint && <p className="pending-hint">Transaction: {hashHint}</p>}

            <TransactionStatus lifecycle={receipt} />
        </>
    );
};

export default BreedPanel;
