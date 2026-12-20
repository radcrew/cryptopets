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
    levelUpBlockReason,
    levelUpPrice,
    useChainCapabilities,
    useFees,
    useLevelUpPet,
    usePetList,
    type Pet,
} from '@shared/core';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { usePetChoice } from '@hooks/usePetChoice';
import SyncMetadataButton from './sync-metadata-button';
import Potion from './potion';
import FeeCoins from '@components/game/fee-coins';
import PetStage, { StageBar, StageKicker } from '@components/game/pet-stage';
import styles from './index.module.css';
import PetArt from '@components/pet/pet-art';
import Celebration from '@components/game/celebration';

/** A level-up as it was sent: the pet as it stood, and the level the chain held for it then. */
type Sent = { pet: Pet; fromLevel: number };

const LevelUpPanel: React.FC = () => {
    const { isConnected } = useChainCapabilities();
    const { pets, refetch } = usePetList();
    const fees = useFees();

    // Every pet is listed, resting or not: a level-up has no cooldown, and a pet that cannot
    // level up now says why on the stage rather than going missing from the roster.
    const roster = useMemo(() => pets.map((pet) => ({ id: pet.id, pet })), [pets]);
    const [selectedPet, setSelectedPet] = usePetChoice(useMemo(() => roster.map(({ id }) => id), [roster]));
    /** Recorded when the transaction is sent, so a pet chosen while it confirms is not the one celebrated. */
    const sent = useRef<Sent | null>(null);
    /** The level-up being celebrated, until the card is closed. */
    const [celebrated, setCelebrated] = useState<Sent | null>(null);

    // Settlement is lifecycle-driven (EVM: receipt confirmed; Solana: resolve).
    const handleLevelUpComplete = () => {
        if (sent.current) setCelebrated(sent.current);
        sent.current = null;
        refetch();
    };

    const {
        mutate,
        isPending,
        error: hookError,
        reset,
        lifecycle,
    } = useLevelUpPet({
        onSuccess: handleLevelUpComplete,
    });
    useErrorAlert(hookError, 'level-up', 'The level-up did not go through. Please try again.');

    const selectedPetObj = roster.find(({ id }) => id === selectedPet)?.pet ?? null;
    const selectedXp = selectedPetObj ? getXpNumbers(selectedPetObj) : null;
    const chainLevel = selectedPetObj ? chainLevelOf(selectedPetObj) : null;
    const blocked = selectedPetObj ? levelUpBlockReason(selectedPetObj) : null;

    // The fee the transaction will send: priced from the level the chain holds, and flat on
    // Solana, whose program charges one fee at every level.
    const price = useMemo(() => {
        if (!selectedPetObj || chainLevel == null || fees.levelUpFee == null) return null;
        return fees.formatAmount(levelUpPrice(selectedPetObj.chain, fees.levelUpFee, chainLevel));
    }, [fees, selectedPetObj, chainLevel]);

    const handleLevelUp = async () => {
        // The key is disabled for each of these; this only stops a double tap racing a re-render.
        if (!selectedPetObj || chainLevel == null || blocked) return;

        reset();
        sent.current = { pet: selectedPetObj, fromLevel: chainLevel };

        try {
            await mutate({ petId: selectedPetObj.id });
        } catch (err) {
            sent.current = null;
            console.error('[level-up]', err);
        }
    };

    // The celebrated pet as the refreshed list has it (or as it was sent, while the list is
    // between reads). Its new level is shown once the chain reports it, never assumed: until
    // then the card says it is being counted.
    const celebratedPet = celebrated ? (pets.find((p) => p.id === celebrated.pet.id) ?? celebrated.pet) : null;
    const reached =
        celebrated && celebratedPet && chainLevelOf(celebratedPet) > celebrated.fromLevel ? chainLevelOf(celebratedPet) : null;

    return (
        <>
            <div className="interface">

                {/* The pet on its stage. Always drawn, with a "?" on the pedestal before a pet is
                    chosen, so choosing one moves nothing below it. */}
                <PetStage
                    className="interaction-visual"
                    pet={selectedPetObj}
                    tone="violet"
                    ground="lab"
                    emptyHint="Pick a pet from your roster below."
                    pose={celebrated && celebrated.pet.id === selectedPet ? 'victory' : 'idle'}
                >
                    <StageKicker>Level up</StageKicker>
                    {selectedPetObj && selectedXp && chainLevel != null ? (
                        <>
                            {blocked ? (
                                <p className={clsx(styles.note, styles.blocked)} role="status">
                                    {blocked}
                                </p>
                            ) : (
                                <>
                                    {/* The jump on two wooden plaques with the elixir between them, as
                                        the Level Up mockup carves them: the level the chain holds,
                                        which is the one the elixir raises. */}
                                    <div className={styles.transition}>
                                        <span className={clsx(styles.badge, styles.badgeCur)}>
                                            <small>Lv</small> {chainLevel}
                                        </span>
                                        <Potion brewing={isPending} />
                                        <span className={clsx(styles.badge, styles.badgeNext)}>
                                            <small>Lv</small> {chainLevel + 1}
                                        </span>
                                    </div>
                                    <StageBar
                                        label="XP"
                                        value={`${selectedXp.xpCurrent} / ${selectedXp.xpMax}`}
                                        percent={getXpPercent(selectedPetObj)}
                                    />
                                    <p className={styles.note}>
                                        Always exactly one level.
                                        {selectedPetObj.chain === 'solana' ? ' The fee is the same at every level.' : ' The fee rises with level.'}
                                    </p>
                                    {price && <FeeCoins amount={price} spending={isPending} />}
                                </>
                            )}
                        </>
                    ) : (
                        <p className={styles.note}>Choose a pet from your roster to see its next level and the fee.</p>
                    )}
                    <div className="action-controls">
                        <NeonButton
                            tone="violet"
                            onClick={handleLevelUp}
                            disabled={isPending || !selectedPetObj || Boolean(blocked) || !isConnected}
                        >
                            {isPending ? 'Leveling up…' : 'Level up'}
                        </NeonButton>
                    </div>
                </PetStage>

                {/* In the pets tray, above the dock: the same place on every screen. Held while a
                    level-up confirms, so the pet it is for stays the one on the stage. */}
                <PetTray label="Your roster">
                    <TrayList title="Your roster">
                        <PetPicker
                            pets={roster}
                            value={selectedPet}
                            onChange={setSelectedPet}
                            disabled={isPending}
                            label="Pet to level up"
                            emptyHint="You have no pets yet."
                            layout="strip"
                        />
                    </TrayList>
                </PetTray>
            </div>

            {celebrated && celebratedPet && (
                <Celebration
                    title="Level up!"
                    sub={
                        reached
                            ? `${celebratedPet.name} reached level ${reached}`
                            : `${celebratedPet.name} drank the elixir. Counting its new level…`
                    }
                    art={<PetArt pet={celebratedPet} whole pose="victory" />}
                    tone={getRarityColor(celebratedPet.rarity)}
                    sound="levelUp"
                    onClose={() => setCelebrated(null)}
                >
                    {/* Solana only: the NFT's attributes keep the old level until synced. */}
                    <SyncMetadataButton petId={celebrated.pet.id} />
                </Celebration>
            )}

            <TransactionStatus lifecycle={lifecycle} />
        </>
    );
};

export default LevelUpPanel;
