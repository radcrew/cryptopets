import React, { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import TransactionStatus from '@components/common/transaction-status';
import NeonButton from '@components/ui/neon-button';
import {
    nameByteLength,
    PET_NAME_MAX_BYTES,
    PET_NAME_MAX_CHARS,
    renameBlockReason,
    useChainCapabilities,
    usePetList,
    useRenamePet,
} from '@shared/core';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { usePetChoice } from '@hooks/usePetChoice';
import Icon, { CheckIcon } from '@components/ui/icon';
import { Tones } from '@constants/tones';
import PetStage, { StageKicker } from '@components/game/pet-stage';
import styles from './index.module.css';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';

/** The page's own floor for a new name; the chains only ask for one byte. */
const MIN_NAME_LETTERS = 2;

const RenamePanel: React.FC = () => {
    const { renameMinLevel, isConnected } = useChainCapabilities();
    const { pets, refetch } = usePetList();

    // Every pet is listed, whatever its level or cooldown: renaming has no cooldown, and a pet
    // below the level the chain asks for says so on the stage rather than going missing.
    const roster = useMemo(() => pets.map((pet) => ({ id: pet.id, pet })), [pets]);
    const [selectedPet, choosePet] = usePetChoice(useMemo(() => roster.map(({ id }) => id), [roster]));
    const [newName, setNewName] = useState('');
    /** What was sent, so the line after it names the pet and the name that were, whatever is on screen by then. */
    const sent = useRef<{ oldName: string; newName: string } | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    // Settlement is lifecycle-driven (EVM: receipt confirmed; Solana: resolve).
    const handleRenameComplete = () => {
        if (sent.current) setSuccess(`${sent.current.oldName} is now called "${sent.current.newName}".`);
        sent.current = null;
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
    useErrorAlert(hookError, 'rename', 'The new name did not take. Please try again.');

    const selectedPetObj = roster.find(({ id }) => id === selectedPet)?.pet ?? null;
    const blocked = selectedPetObj ? renameBlockReason(selectedPetObj, renameMinLevel) : null;
    const trimmed = newName.trim();
    const meetsMin = trimmed.length >= MIN_NAME_LETTERS;
    // Both chains keep a name in 32 bytes, which a name in a script outside Latin reaches well
    // before the 20 characters the field allows.
    const fitsOnChain = nameByteLength(trimmed) <= PET_NAME_MAX_BYTES;
    const anyEligible = roster.some(({ pet }) => !renameBlockReason(pet, renameMinLevel));

    // A line about the last rename belongs to it: choosing another pet or typing a new name
    // moves on from it.
    const select = (petId: string) => {
        setSuccess(null);
        choosePet(petId);
    };
    const type = (value: string) => {
        setSuccess(null);
        setNewName(value);
    };

    const handleChangeName = async () => {
        // The key is disabled for each of these; this only stops a double tap racing a re-render.
        if (!selectedPetObj || blocked || !meetsMin || !fitsOnChain) return;

        reset();
        setSuccess(null);
        sent.current = { oldName: selectedPetObj.name, newName: trimmed };

        try {
            await mutate({ petId: selectedPetObj.id, name: trimmed });
        } catch (err) {
            sent.current = null;
            console.error('[rename]', err);
        }
    };

    return (
        <>
            <div className="interface">

                {/* The pet on its stage, and the plaque its new name is carved on. Always drawn,
                    with a "?" on the pedestal before a pet is chosen, so nothing moves. */}
                <PetStage
                    className="interaction-visual"
                    pet={selectedPetObj}
                    tone="cyan"
                    emptyHint={
                        anyEligible
                            ? 'Pick a pet from your roster below.'
                            : `Renaming needs a pet at level ${renameMinLevel} on chain. Train one up first.`
                    }
                >
                    <StageKicker>Carve a new name</StageKicker>
                    {blocked ? (
                        <p className={styles.blocked} role="status">
                            {blocked}
                        </p>
                    ) : (
                        <>
                            {/* The plaque is the field: the name is typed straight into the wood, so
                                what the player sees is exactly what will be carved. */}
                            <label className={styles.plaque}>
                                <span className={styles.srOnly}>New name</span>
                                <input
                                    id="rename-new-name"
                                    className={styles.carve}
                                    type="text"
                                    value={newName}
                                    onChange={(e) => type(e.target.value)}
                                    placeholder="Type a new name"
                                    maxLength={PET_NAME_MAX_CHARS}
                                    disabled={isPending}
                                    aria-invalid={!fitsOnChain}
                                />
                            </label>
                            <p className={styles.reqs}>
                                <span className={meetsMin ? styles.isOk : styles.isPending}>
                                    {meetsMin ? '✓' : '○'} At least {MIN_NAME_LETTERS} letters
                                </span>
                                {!fitsOnChain && <span className={styles.isOver}>Too long to keep on chain</span>}
                                <span className={styles.count}>
                                    {newName.length} / {PET_NAME_MAX_CHARS}
                                </span>
                            </p>
                        </>
                    )}
                    <div className={clsx('action-controls', styles.actionControls)}>
                        <NeonButton
                            tone="amber"
                            onClick={handleChangeName}
                            disabled={isPending || !selectedPetObj || Boolean(blocked) || !meetsMin || !fitsOnChain || !isConnected}
                        >
                            {isPending ? 'Changing Name...' : 'Change Name'}
                        </NeonButton>
                    </div>
                </PetStage>

                {/* In the pets tray, above the dock: the same place on every screen. Held while a
                    rename confirms, so the pet it is for stays the one on the stage. */}
                <PetTray label="Your roster">
                    <TrayList title="Your roster">
                        <PetPicker
                            pets={roster}
                            value={selectedPet}
                            onChange={select}
                            disabled={isPending}
                            label="Pet to rename"
                            emptyHint="You have no pets yet."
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
