import React from 'react';
import { PET_NAME_MAX_CHARS, type Pet, type PetChain } from '@shared/core';
import { MARRIAGE_PATH } from '@constants/routes';
import type { BreedFee } from '@hooks/breed/useBreedPanel';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import NeonButton from '@components/ui/neon-button';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import Nest from './nest';
import ParentSpot from './parent-spot';
import PendingBreedNotice from './pending-breed-notice';
import SpouseSpot from './spouse-spot';
import styles from '../index.module.css';
import nest from '../nest.module.css';

export type WithSpouseTabProps = {
    /** The player's married pets: the only ones this tab can breed. */
    marriedPets: { id: string; pet: Pet }[];
    chain: PetChain | null;
    spousePetId: string;
    onSpousePetChange: (id: string) => void;
    childName: string;
    onChildNameChange: (name: string) => void;
    /** The marriage reads are still on their way, so "not married" is not known yet. */
    marriageLoading: boolean;
    /** The marriage reads failed and found nobody, so the list says nothing either way. */
    marriageError: boolean;
    onRetryMarriages: () => void;
    spouseId?: string;
    /** Each pet still resting from its last breed, with its countdown. */
    resting: Record<string, string>;
    /** Why the egg cannot be laid now (the pet resting, a name too long), or null. */
    blockReason: string | null;
    /** What the wallet will be asked for, stud fee included, once every part has loaded. */
    fee: BreedFee | null;
    /** A breed is on its way: the pet and the name hold still until it lands. */
    busy: boolean;
    areRelated: boolean;
    /** The egg is laid and waiting on its randomness, so it hatches in the nest. */
    hatching: boolean;
    /** Hide the pending-breed recovery notice while a breed is settling. */
    showPendingNotices: boolean;
    /** A recovery notice settled an interrupted breed, so its egg hatches too. */
    onPendingSettled: (petId: string) => void;
    /** Breed action button, rendered in the nest once the pet is married. */
    breedAction?: React.ReactNode;
};

/** Breed one of the user's pets with its married partner (cross-owner). */
const WithSpouseTab: React.FC<WithSpouseTabProps> = ({
    marriedPets,
    chain,
    spousePetId,
    onSpousePetChange,
    childName,
    onChildNameChange,
    marriageLoading,
    marriageError,
    onRetryMarriages,
    spouseId,
    resting,
    blockReason,
    fee,
    busy,
    areRelated,
    hatching,
    showPendingNotices,
    onPendingSettled,
    breedAction,
}) => {
    const navigate = useIsleNavigate();
    const selected = marriedPets.find(({ id }) => id === spousePetId)?.pet ?? null;
    const canCycle = marriedPets.length > 1 && !busy;

    const cycle = (dir: 1 | -1) => {
        const idx = marriedPets.findIndex(({ id }) => id === spousePetId);
        const base = idx < 0 ? 0 : idx;
        const next = marriedPets[(base + dir + marriedPets.length) % marriedPets.length];
        onSpousePetChange(next.id);
    };

    // What the nest says when there is no pair to breed: still reading, could not read, or no
    // married pet at all, which only the Marriage page can change.
    const unpaired = marriageLoading ? (
        <div className={styles.noMarried}>
            <p>Checking your marriages…</p>
        </div>
    ) : marriageError ? (
        <div className={styles.noMarried} role="alert">
            <p>Your marriages could not be read.</p>
            <NeonButton tone="ghost" size="sm" onClick={onRetryMarriages}>
                Try again
            </NeonButton>
        </div>
    ) : marriedPets.length === 0 ? (
        <div className={styles.noMarried}>
            <p>None of your pets is married yet.</p>
            <p>Propose to another player&apos;s pet first, then breed the pair here.</p>
            <NeonButton tone="magenta" size="sm" onClick={() => navigate(MARRIAGE_PATH)}>
                Go to Marriage
            </NeonButton>
        </div>
    ) : null;

    return (
        <div className={styles.tabPanel}>
            <p className={styles.tabHint}>Choose a married pet to breed with its spouse.</p>
            {/* Your pet and its partner on their pedestals, the nest between them. */}
            <div className={nest.scene}>
                <ParentSpot
                    pet={selected}
                    emptyHint={marriedPets.length > 0 ? 'Choose a married pet below.' : 'No married pet yet.'}
                    cycleName="married pet"
                    mirror
                    note={selected ? resting[selected.id] : undefined}
                    onPrev={canCycle ? () => cycle(-1) : undefined}
                    onNext={canCycle ? () => cycle(1) : undefined}
                />
                <Nest
                    petA={selected}
                    petB={null}
                    waiting="With its spouse"
                    ready={Boolean(spouseId)}
                    fee={fee}
                    spending={busy}
                    hatching={hatching}
                    warning={
                        !unpaired && spouseId && (areRelated || blockReason) ? (
                            <>
                                {areRelated && (
                                    <p className={nest.warning}>Your pet and their spouse are relatives and cannot breed together.</p>
                                )}
                                {blockReason && (
                                    <p className={nest.warning} role="status">
                                        {blockReason}
                                    </p>
                                )}
                            </>
                        ) : undefined
                    }
                >
                    {unpaired ??
                        (spouseId && (
                            <div className={nest.make}>
                                <label className={nest.nameField}>
                                    <span>Name the egg</span>
                                    <input
                                        id="breed-spouse-offspring-name"
                                        type="text"
                                        value={childName}
                                        onChange={(e) => onChildNameChange(e.target.value)}
                                        placeholder="Name the egg"
                                        maxLength={PET_NAME_MAX_CHARS}
                                        disabled={busy}
                                    />
                                </label>
                                {breedAction && <div className={nest.action}>{breedAction}</div>}
                            </div>
                        ))}
                </Nest>
                <SpouseSpot
                    chain={chain}
                    spouseId={spouseId}
                    hint={marriageLoading ? 'Checking…' : !spousePetId ? 'Choose your pet first' : 'Not married'}
                />
            </div>

            {/* Only the user's own pet gets a recovery notice. The spouse's pet also has a pending
                flag while the breed is in flight, but the user can't settle or cancel it, and
                showing those keys there is confusing. */}
            {spouseId && showPendingNotices && (
                <PendingBreedNotice
                    petId={spousePetId || undefined}
                    label={selected?.name ?? `#${spousePetId}`}
                    onSettled={onPendingSettled}
                />
            )}

            {/* The married pets, in the pets tray above the dock, where every page keeps its pets. */}
            {marriedPets.length > 0 && (
                <PetTray label="Married pets">
                    <TrayList title="Married pets">
                        <PetPicker
                            layout="strip"
                            label="Choose a married pet"
                            pets={marriedPets}
                            value={spousePetId}
                            onChange={onSpousePetChange}
                            disabled={busy}
                        />
                    </TrayList>
                </PetTray>
            )}
        </div>
    );
};

export default WithSpouseTab;
