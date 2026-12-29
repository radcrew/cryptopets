import React, { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import TransactionStatus from '@components/common/transaction-status';
import NeonButton from '@components/ui/neon-button';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import {
    chainLevelOf,
    getRarityColor,
    getXpNumbers,
    getXpPercent,
    MAX_PET_LEVEL,
    trainPrice,
    useChainCapabilities,
    useFees,
    usePetCooldowns,
    usePetGrowth,
    useTrainPet,
    usePetList,
    type Pet,
} from '@shared/core';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { usePetChoice } from '@hooks/usePetChoice';
import styles from './index.module.css';
import PetArt from '@components/pet/pet-art';
import Celebration from '@components/game/celebration';
import FeeCoins from '@components/game/fee-coins';
import PetStage, { StageBar, StageKicker } from '@components/game/pet-stage';
import Dummy from './dummy';
import GenePoints from './gene-points';
import XpGain from './xp-gain';

const TrainPanel: React.FC = () => {
    const { isConnected } = useChainCapabilities();
    const { pets, refetch } = usePetList();
    const { statusFor } = usePetCooldowns(pets);

    // Every pet is listed. Training has its own cooldown (`trainReadyAt`), separate from the
    // battle one, and a pet still resting from its last session says so on the stage with
    // when it can train again, rather than going missing from the roster.
    const roster = useMemo(() => pets.map((pet) => ({ id: pet.id, pet })), [pets]);
    const [selectedPet, setSelectedPet] = usePetChoice(useMemo(() => roster.map(({ id }) => id), [roster]));
    /** The pet as it was when the session was paid for, so a pet chosen while it confirms is not the one celebrated. */
    const sent = useRef<Pet | null>(null);
    /** The pet to celebrate, as it was before training, so its XP bar can fill from there. */
    const [trained, setTrained] = useState<Pet | null>(null);

    const handleTrainComplete = () => {
        if (sent.current) setTrained(sent.current);
        sent.current = null;
        refetch();
    };

    const {
        mutate,
        isPending,
        error: hookError,
        reset,
        lifecycle,
    } = useTrainPet({
        onSuccess: handleTrainComplete,
    });
    useErrorAlert(hookError, 'train', 'The training did not go through. Please try again.');

    const fees = useFees();
    const selectedPetObj = roster.find(({ id }) => id === selectedPet)?.pet ?? null;
    const selectedXp = selectedPetObj ? getXpNumbers(selectedPetObj) : null;
    const cooldown = selectedPetObj ? statusFor(selectedPetObj) : null;
    const resting = cooldown?.trainOnCooldown ? `Can train again in ${cooldown.trainLabel}.` : null;
    // At the level cap the chain still takes the fee but adds no XP (PetCore.addXp returns 0), so
    // the session is not offered at all.
    const capped =
        selectedPetObj && chainLevelOf(selectedPetObj) >= MAX_PET_LEVEL
            ? `${selectedPetObj.name} is level ${MAX_PET_LEVEL} on chain, the most training reaches, so a session would add no XP.`
            : null;
    // A 3.0 pet's gene points: every level earns 3 to spend on its six stat genes.
    const { growth } = usePetGrowth(selectedPetObj);
    const [genesOpen, setGenesOpen] = useState(false);

    // The fee as the transaction will send it: one flat price on EVM, and on Solana scaled by the
    // level the chain holds, which its `train` reads.
    const trainCost = useMemo(() => {
        if (!selectedPetObj || fees.trainFee == null) return null;
        return fees.formatAmount(trainPrice(selectedPetObj.chain, fees.trainFee, chainLevelOf(selectedPetObj)));
    }, [fees, selectedPetObj]);
    const feeNote =
        selectedPetObj?.chain === 'solana' ? 'The fee rises with level.' : 'The fee is the same at every level.';

    const handleTrain = async () => {
        // The key is disabled for each of these; this only stops a double tap racing a re-render.
        if (!selectedPetObj || resting || capped) return;

        reset();
        sent.current = selectedPetObj;

        try {
            await mutate({ petId: selectedPetObj.id });
        } catch (err) {
            sent.current = null;
            console.error('[train]', err);
        }
    };

    return (
        <>
            <div className="interface">

                {/* The pet on its stage. Always drawn, with a "?" on the pedestal before a pet is
                    chosen, so choosing one moves nothing below it. */}
                <PetStage
                    className="interaction-visual"
                    pet={selectedPetObj}
                    tone="cyan"
                    emptyHint="Pick a pet from your roster below."
                    pose={trained && trained.id === selectedPet ? 'victory' : resting ? 'sleep' : 'idle'}
                >
                    <StageKicker>Training session</StageKicker>
                    {/* The dummy stands in both states, so choosing a pet only fills in its XP. */}
                    <div className={styles.session}>
                        <Dummy training={isPending} />
                        {selectedPetObj && selectedXp ? (
                            <div className={styles.sessionBody}>
                                <StageBar
                                    label="XP"
                                    value={`${selectedXp.xpCurrent} / ${selectedXp.xpMax}`}
                                    percent={getXpPercent(selectedPetObj)}
                                />
                                {capped ? (
                                    <p className={clsx(styles.note, styles.resting)} role="status">
                                        {capped}
                                    </p>
                                ) : resting ? (
                                    <p className={clsx(styles.note, styles.resting)} role="status">
                                        {selectedPetObj.name} is resting from its last session. {resting}
                                    </p>
                                ) : (
                                    <p className={styles.note}>One session adds XP at once. {feeNote}</p>
                                )}
                            </div>
                        ) : (
                            <p className={styles.note}>Choose a pet from your roster to see its XP and the fee.</p>
                        )}
                    </div>
                    {selectedPetObj && !resting && !capped && trainCost && <FeeCoins amount={trainCost} spending={isPending} />}
                    <div className={clsx('action-controls', styles.keys)}>
                        <NeonButton
                            tone="azure"
                            onClick={handleTrain}
                            disabled={isPending || !selectedPetObj || Boolean(resting) || Boolean(capped) || !isConnected}
                        >
                            {isPending ? 'Training…' : 'Train'}
                        </NeonButton>
                        {growth && (
                            <NeonButton tone="violet" size="sm" onClick={() => setGenesOpen(true)} disabled={isPending}>
                                {growth.unspent > 0 ? `Genes · ${growth.unspent} to spend` : 'Genes'}
                            </NeonButton>
                        )}
                    </div>
                </PetStage>

                {/* In the pets tray, above the dock: the same place on every screen. Held while a
                    session confirms, so the pet it is for stays the one on the stage. */}
                <PetTray label="Your roster">
                    <TrayList title="Your roster">
                        <PetPicker
                            pets={roster}
                            value={selectedPet}
                            onChange={setSelectedPet}
                            disabled={isPending}
                            label="Pet to train"
                            emptyHint="You have no pets yet."
                            layout="strip"
                        />
                    </TrayList>
                </PetTray>
            </div>

            {trained && (
                <Celebration
                    title="Trained!"
                    sub={`${trained.name} worked hard and earned XP`}
                    art={<PetArt pet={trained} whole pose="happy" />}
                    tone={getRarityColor(trained.rarity, trained.chain)}
                    sound="levelUp"
                    onClose={() => setTrained(null)}
                >
                    <XpGain before={trained} />
                </Celebration>
            )}

            {selectedPetObj && growth && (
                <GenePoints pet={selectedPetObj} growth={growth} isOpen={genesOpen} onClose={() => setGenesOpen(false)} />
            )}

            <TransactionStatus lifecycle={lifecycle} />
        </>
    );
};

export default TrainPanel;
