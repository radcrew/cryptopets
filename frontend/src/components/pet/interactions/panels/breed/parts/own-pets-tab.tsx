import React, { useState } from 'react';
import { PET_NAME_MAX_CHARS, type Pet } from '@shared/core';
import type { BreedFee } from '@hooks/breed/useBreedPanel';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import TabSwitch from '@components/ui/tab-switch';
import PendingBreedNotice from './pending-breed-notice';
import Nest from './nest';
import ParentSpot from './parent-spot';
import styles from '../index.module.css';
import nest from '../nest.module.css';

export type OwnPetsTabProps = {
    petCount: number;
    allPets: { id: string; pet: Pet }[];
    pet1: string;
    pet2: string;
    childName: string;
    onPet1Change: (id: string) => void;
    onPet2Change: (id: string) => void;
    onChildNameChange: (name: string) => void;
    areRelated: boolean;
    /** Each pet still resting from its last breed, with its countdown. */
    resting: Record<string, string>;
    /** Why the egg cannot be laid now (a parent resting, a name too long), or null. */
    blockReason: string | null;
    /** What the wallet will be asked for, once every part of it has loaded. */
    fee: BreedFee | null;
    /** A breed is on its way: the parents and the name hold still until it lands. */
    busy: boolean;
    /** The egg is laid and waiting on its randomness, so it hatches in the nest. */
    hatching: boolean;
    /** Hide the pending-breed recovery notices while a breed is settling. */
    showPendingNotices: boolean;
    /** A recovery notice settled an interrupted breed, so its egg hatches too. */
    onPendingSettled: (petId: string) => void;
    /** Breed action button, rendered in the nest between the two pets. */
    breedAction?: React.ReactNode;
};

const PHONE_ROSTERS = [
    { id: 'first', label: 'First parent' },
    { id: 'second', label: 'Second parent' },
] as const;

/** Breed two of the user's own pets together. */
const OwnPetsTab: React.FC<OwnPetsTabProps> = ({
    petCount,
    allPets,
    pet1,
    pet2,
    childName,
    onPet1Change,
    onPet2Change,
    onChildNameChange,
    areRelated,
    resting,
    blockReason,
    fee,
    busy,
    hatching,
    showPendingNotices,
    onPendingSettled,
    breedAction,
}) => {
    // Which parent's roster a phone shows; on a wider screen both show and this is moot.
    const [phoneRoster, setPhoneRoster] = useState<'first' | 'second'>('first');

    if (petCount < 2) {
        return (
            <div className={styles.tabPanel}>
                <div className={styles.noMarried}>
                    <p>You need at least 2 pets to breed here.</p>
                    <p>
                        Use the <strong>With Spouse</strong> tab if your pet is married.
                    </p>
                </div>
            </div>
        );
    }

    const parentA = allPets.find(({ id }) => id === pet1)?.pet ?? null;
    const parentB = allPets.find(({ id }) => id === pet2)?.pet ?? null;

    /** Cycle `current` through the pets not held by the other parent. */
    const cycle = (
        current: string,
        other: string,
        dir: 1 | -1,
        setter: (id: string) => void,
    ) => {
        const pool = allPets.filter(({ id }) => id !== other);
        if (pool.length === 0) return;
        const idx = pool.findIndex(({ id }) => id === current);
        const base = idx < 0 ? 0 : idx;
        const next = pool[(base + dir + pool.length) % pool.length];
        setter(next.id);
    };

    return (
        <div className={styles.tabPanel}>
            <p className={styles.tabHint}>Pick two parents from your pets, or cycle each side.</p>
            {/* The two parents on their pedestals, facing each other across the nest. */}
            <div className={nest.scene}>
                <ParentSpot
                    pet={parentA}
                    emptyHint="Choose the first parent below."
                    cycleName="first parent"
                    mirror
                    note={parentA ? resting[parentA.id] : undefined}
                    onPrev={busy ? undefined : () => cycle(pet1, pet2, -1, onPet1Change)}
                    onNext={busy ? undefined : () => cycle(pet1, pet2, 1, onPet1Change)}
                />
                <Nest
                    petA={parentA}
                    petB={parentB}
                    fee={fee}
                    spending={busy}
                    hatching={hatching}
                    warning={
                        areRelated || blockReason ? (
                            <>
                                {areRelated && <p className={nest.warning}>These pets are relatives and cannot breed together.</p>}
                                {blockReason && (
                                    <p className={nest.warning} role="status">
                                        {blockReason}
                                    </p>
                                )}
                            </>
                        ) : undefined
                    }
                >
                    <div className={nest.make}>
                        <label className={nest.nameField}>
                            <span>Name the egg</span>
                            <input
                                id="breed-offspring-name"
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
                </Nest>
                <ParentSpot
                    pet={parentB}
                    emptyHint="Choose the second parent below."
                    cycleName="second parent"
                    note={parentB ? resting[parentB.id] : undefined}
                    onPrev={busy ? undefined : () => cycle(pet2, pet1, -1, onPet2Change)}
                    onNext={busy ? undefined : () => cycle(pet2, pet1, 1, onPet2Change)}
                />
            </div>
            {/* The nest's rosters, in the pets tray above the dock: each parent picked from the pets
                the other is not, side by side, or taking turns behind a switch on a phone. */}
            <PetTray
                label="Parents"
                phoneSwitch={
                    <TabSwitch
                        options={PHONE_ROSTERS}
                        value={phoneRoster}
                        onChange={setPhoneRoster}
                        label="Parent roster"
                        tone="amber"
                    />
                }
            >
                <TrayList title="First parent" phoneHidden={phoneRoster !== 'first'}>
                    <PetPicker
                        layout="strip"
                        label="Choose the first parent"
                        pets={allPets.filter(({ id }) => id !== pet2)}
                        value={pet1}
                        onChange={onPet1Change}
                        disabled={busy}
                    />
                </TrayList>
                <TrayList title="Second parent" phoneHidden={phoneRoster !== 'second'}>
                    <PetPicker
                        layout="strip"
                        label="Choose the second parent"
                        pets={allPets.filter(({ id }) => id !== pet1)}
                        value={pet2}
                        onChange={onPet2Change}
                        disabled={busy}
                    />
                </TrayList>
            </PetTray>

            {showPendingNotices && (
                <>
                    <PendingBreedNotice petId={pet1 || undefined} label={`#${pet1}`} checkSolana onSettled={onPendingSettled} />
                    <PendingBreedNotice petId={pet2 || undefined} label={`#${pet2}`} onSettled={onPendingSettled} />
                </>
            )}
        </div>
    );
};

export default OwnPetsTab;
