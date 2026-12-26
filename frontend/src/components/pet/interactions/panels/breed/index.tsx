import React from 'react';
import { getGeneration, getRarityColor, getRarityName, petKindName } from '@shared/core';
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
import StatChips from '@components/game/stat-chips';
import { useInfoAlert } from '@hooks/useNoticeAlert';
import styles from './index.module.css';

const AWAITING_HINT = 'Your egg is warming in the nest. It hatches in a moment.';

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
    // What the breed is waiting on floats over the nest as an alert: a line under the nest pushed
    // its parents' plaques out of a panel sized to the window.
    useInfoAlert(isAwaitingFulfillment ? AWAITING_HINT : null, 'Hatching');
    useInfoAlert(hashHint ? `Transaction: ${hashHint}` : null, 'Sent');

    // Breeding is wholly on chain, so it asks for a connected wallet (which the controller
    // checks) and never for a game-server session.
    const breedButton = (
        <NeonButton tone="amber" onClick={onBreed} disabled={breedDisabled}>
            {breedButtonLabel}
        </NeonButton>
    );

    return (
        <>

            {/* The tab keys in the middle of the row and the stud fee keys at its end, so the fees
                take no row under the nest, which is sized to the window's height. */}
            <div className={styles.topRow}>
                <BreedTabBar tab={tab} onChange={onTabChange} />
                <div className={styles.topKeys}>
                    <StudFeeBalance />
                    <StudFeeSetter />
                </div>
            </div>

            {tab === 'own' && <OwnPetsTab {...ownPetsTab} breedAction={breedButton} />}

            {tab === 'spouse' && <WithSpouseTab {...withSpouseTab} breedAction={breedButton} />}

            {/* The egg cracks open on the pet that hatched: its kind and generation, its four stats
                and its parents. A cracked egg stays shut, rocking, until the pet has loaded. */}
            {hatchling && (
                <Celebration
                    intro="egg"
                    ready={hatchling.ready}
                    title="It hatched!"
                    sub={
                        child
                            ? `Meet ${child.name}, a ${getRarityName(child.rarity, child.chain)} pet`
                            : hatchling.name
                              ? `Meet ${hatchling.name}`
                              : 'Meet your new pet'
                    }
                    art={child ? <PetArt pet={child} whole pose="happy" /> : undefined}
                    tone={child ? getRarityColor(child.rarity, child.chain) : undefined}
                    sound="hatch"
                    onClose={onHatchlingSeen}
                >
                    {child && (
                        <div className={styles.hatchling}>
                            <p className={styles.hatchKind}>
                                {petKindName(child)} · Gen {child.generation ?? getGeneration(child.dna)}
                            </p>
                            <StatChips pet={child} />
                            {hatchling.parentNames.length === 2 && (
                                <p className={styles.hatchParents}>
                                    Child of {hatchling.parentNames[0]} and {hatchling.parentNames[1]}
                                </p>
                            )}
                        </div>
                    )}
                </Celebration>
            )}

            <TransactionStatus lifecycle={receipt} />
        </>
    );
};

export default BreedPanel;
