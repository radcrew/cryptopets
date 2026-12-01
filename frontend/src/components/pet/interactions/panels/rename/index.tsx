import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import TransactionStatus from '@components/common/transaction-status';
import NeonButton from '@components/ui/neon-button';
import {
    getReadyPetsUnified,
    useChainCapabilities,
    usePetList,
    useRenamePet,
} from '@shared/core';
import { useNotifyError } from '@hooks/useNotifyError';
import { usePetChoice } from '@hooks/usePetChoice';
import { useTxErrorToast } from '@hooks/useTxErrorToast';
import Icon, { CheckIcon, QuillIcon } from '@components/ui/icon';
import { Tones } from '@constants/tones';
import PetStage, { StageKicker } from '@components/game/pet-stage';
import styles from './index.module.css';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';

const MAX_NAME_LEN = 20;

export type RenamePanelProps = {
    isStandaloneView?: boolean;
};

const RenamePanel: React.FC<RenamePanelProps> = ({ isStandaloneView = true }) => {
    const { renameMinLevel, isConnected } = useChainCapabilities();
    const { pets, refetch } = usePetList();
    const notifyError = useNotifyError();

    const readyPets = useMemo(() => getReadyPetsUnified(pets), [pets]);
    const selectablePets = useMemo(
        () =>
            renameMinLevel > 1
                ? readyPets.filter(({ pet }) => pet.level >= renameMinLevel)
                : readyPets,
        [readyPets, renameMinLevel],
    );
    const [selectedPet, setSelectedPet] = usePetChoice(
        useMemo(() => selectablePets.map(({ id }) => id), [selectablePets]),
    );
    const [newName, setNewName] = useState('');
    const [success, setSuccess] = useState<string | null>(null);

    // Settlement is lifecycle-driven (EVM: receipt confirmed; Solana: resolve).
    const handleRenameComplete = () => {
        setSuccess(`Pet name changed to "${newName}"!`);
        setSelectedPet('');
        setNewName('');
        refetch();
    };

    const {
        mutate,
        isPending,
        error: hookError,
        reset,
        lifecycle,
    } = useRenamePet({
        onSuccess: handleRenameComplete,
    });

    useTxErrorToast(hookError);

    /**
     * Why the pet list is empty, said out loud.
     *
     * The standalone page renders no subtitle, so the level floor (2 on EVM, 1 on
     * Solana) was never stated anywhere: a player whose only pet is a level-1 starter
     * met an empty control and nothing explaining it. Each cause reads differently
     * because each has a different fix.
     */
    const emptyReason =
        pets.length === 0
            ? 'You have no pets yet.'
            : readyPets.length === 0
            ? 'Every pet is still on cooldown.'
            : `Renaming needs a level ${renameMinLevel} pet. Level one up first.`;

    const selectedPetObj = selectablePets.find(({ id }) => id === selectedPet)?.pet ?? null;
    const meetsMin = newName.trim().length >= 2;

    const handleChangeName = async () => {
        if (!isConnected) {
            notifyError('Please connect your wallet first', undefined, 'rename-validation');
            return;
        }
        if (!selectedPet || !newName.trim()) {
            notifyError('Please select a pet and enter a new name', undefined, 'rename-validation');
            return;
        }

        reset();
        setSuccess(null);

        try {
            await mutate({ petId: selectedPet, name: newName.trim() });
        } catch (err) {
            console.error('[rename]', err);
        }
    };

    return (
        <>
            <div className="interface">
                {!isStandaloneView && (
                    <>
                        <h4>
                            <Icon as={QuillIcon} tone={Tones.Cyan} />
                            Change Pet Name
                        </h4>
                        <p>
                            {renameMinLevel > 1
                                ? `Change your pet's name (requires level ${renameMinLevel}+)`
                                : "Change your pet's name"}
                        </p>
                    </>
                )}

                {/* The pet on its stage, and the plaque its new name is carved on. Always drawn,
                    with a "?" on the pedestal before a pet is chosen, so nothing moves. */}
                <PetStage
                    className="interaction-visual"
                    pet={selectedPetObj}
                    tone="cyan"
                    emptyHint="Pick a pet from your roster below."
                >
                    <StageKicker>Carve a new name</StageKicker>
                    {/* The plaque is the field: the name is typed straight into the wood, so what
                        the player sees is exactly what will be carved. */}
                    <label className={styles.plaque}>
                        <span className={styles.srOnly}>New name</span>
                        <input
                            id="rename-new-name"
                            className={styles.carve}
                            type="text"
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            placeholder="Type a new name"
                            maxLength={MAX_NAME_LEN}
                        />
                    </label>
                    <p className={styles.reqs}>
                        <span className={meetsMin ? styles.isOk : styles.isPending}>
                            {meetsMin ? '✓' : '○'} At least 2 letters
                        </span>
                        <span className={styles.count}>
                            {newName.length} / {MAX_NAME_LEN}
                        </span>
                    </p>
                    <div className={clsx('action-controls', styles.actionControls)}>
                        <NeonButton
                            tone="emerald"
                            onClick={handleChangeName}
                            disabled={isPending || !selectedPet || !newName.trim() || !isConnected}
                        >
                            {isPending ? 'Changing Name...' : 'Change Name'}
                        </NeonButton>
                    </div>
                </PetStage>

                {/* In the pets tray, above the dock: the same place on every screen. */}
                <PetTray label="Your roster">
                    <TrayList title="Your roster">
                        <PetPicker
                            pets={selectablePets}
                            value={selectedPet}
                            onChange={setSelectedPet}
                            label="Pet to rename"
                            emptyHint={emptyReason}
                            layout="strip"
                        />
                    </TrayList>
                </PetTray>
            </div>

            {success && (
                <div className="success-message">
                    <Icon as={CheckIcon} tone={Tones.Emerald} />
                    {success}
                </div>
            )}

            <TransactionStatus lifecycle={lifecycle} />
        </>
    );
};

export default RenamePanel;
