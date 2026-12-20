import React, { useMemo, useState } from 'react';
import { type OpponentPet, type Pet, type PetChain } from '@shared/core';
import { AuthActionButton } from '@components/common';
import PetStage from '@components/game/pet-stage';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import PetSearchDropdown from '@components/ui/pet-search-dropdown';
import styles from '../index.module.css';
import altar from '../altar.module.css';
import Icon, { HeartIcon, RingIcon } from '@components/ui/icon';
import archArt from '@assets/sky/marriage/arch.webp';

export type ProposeTabProps = {
    /** The player's pets free to propose: single, not resting after a divorce, no proposal out. */
    chainPets: Pet[];
    /** How many of the player's pets are left out of that list, for the line saying why. */
    heldBack: number;
    /** Every one of the player's pets, none of which the partner search may offer. */
    ownPetIds: string[];
    chain: PetChain | null;
    busy: boolean;
    isProposing: boolean;
    /** Whether the partner search can run: it asks the game server, which needs a session. */
    canSearch: boolean;
    /** Every pet on this chain, for resolving a proposal's counterpart to its art. */
    petById: Map<string, OpponentPet>;
    /** Resolves true on success so the form can reset itself. */
    onPropose: (petIdA: string, petIdB: string) => Promise<boolean>;
    /** The player started on a new proposal, so the line about the last one can go. */
    onEdit: () => void;
};

/** Compose a new proposal at the altar. Proposals already sent are on the Proposals tab. */
const ProposeTab: React.FC<ProposeTabProps> = ({
    chainPets,
    heldBack,
    ownPetIds,
    chain,
    busy,
    isProposing,
    canSearch,
    petById,
    onPropose,
    onEdit,
}) => {
    const [myPet, setMyPet] = useState('');
    const petOptions = useMemo(() => chainPets.map((p) => ({ id: p.id, pet: p })), [chainPets]);
    const [partnerId, setPartnerId] = useState('');
    const chooseMine = (id: string) => {
        onEdit();
        setMyPet(id);
    };
    const choosePartner = (id: string) => {
        onEdit();
        setPartnerId(id);
    };
    const myPetObj = chainPets.find((p) => p.id === myPet) ?? null;
    // The partner may be anyone's pet: the chain roster is where its art comes from.
    const partnerPet = (partnerId && petById.get(partnerId)) || null;

    const handlePropose = async () => {
        const ok = await onPropose(myPet, partnerId);
        if (ok) {
            setMyPet('');
            setPartnerId('');
        }
    };

    return (
        <div className={styles.tabPanel}>
            {/* The altar, as the Marriage mockup paints it: both pets standing face to face under
                the wedding island's flowered arch with a heart beating between them, and under
                the arch the search that finds the partner and the key that proposes. */}
            <div className={altar.scene}>
                <div className={altar.altar}>
                    <img className={altar.archArt} src={archArt} alt="" aria-hidden draggable={false} />
                    {/* No name plates: the mockup has none, the tray marks your pet and the search
                        names the partner's. */}
                    <PetStage
                        className={altar.pair}
                        pet={myPetObj}
                        tone="magenta"
                        emptyHint="Choose your pet below."
                        paired
                        mirror
                        pose="love"
                        plate={false}
                    />
                    <span className={altar.heart} aria-hidden>
                        <Icon as={HeartIcon} glow="none" noGap />
                    </span>
                    <PetStage
                        className={altar.pair}
                        pet={partnerPet}
                        tone="magenta"
                        emptyHint={partnerId ? `Pet #${partnerId}` : "Find your partner's pet."}
                        paired
                        pose="love"
                        plate={false}
                    />
                </div>
                <div className={altar.controls}>
                    <label className={altar.search} htmlFor="propose-partner-pet">
                        <span>Partner&apos;s pet</span>
                        {/* Never one of the player's own pets: a marriage is between two players,
                            and both chains refuse a same-owner proposal. */}
                        <PetSearchDropdown
                            id="propose-partner-pet"
                            chain={chain}
                            value={partnerId}
                            onChange={choosePartner}
                            placeholder={canSearch ? 'Search by name or ID…' : 'Sign in to search for a partner'}
                            disabled={busy || !canSearch}
                            excludeIds={ownPetIds}
                        />
                    </label>
                    <AuthActionButton
                        className={styles.proposeButton}
                        tone="magenta"
                        disabled={busy || !myPet || !partnerId}
                        onClick={() => void handlePropose()}
                    >
                        {isProposing ? (
                            'Proposing...'
                        ) : (
                            <>
                                <Icon as={RingIcon} glow="none" />
                                Send Proposal
                            </>
                        )}
                    </AuthActionButton>
                    {heldBack > 0 && chainPets.length > 0 && (
                        <p className={altar.heldBack}>
                            Pets already married, resting after a divorce, or waiting on a proposal are not listed.
                        </p>
                    )}
                </div>
            </div>

            {/* In the pets tray, above the dock: the same place on every screen. */}
            <PetTray label="Your pets">
                <TrayList title="Your pets">
                <PetPicker
                    pets={petOptions}
                    value={myPet}
                    onChange={chooseMine}
                    disabled={busy}
                    label="Your pet"
                    emptyHint={
                        heldBack > 0
                            ? 'Every pet of yours is married, resting after a divorce, or waiting on a proposal.'
                            : 'You have no pets on this chain yet.'
                    }
                    layout="strip"
                />
                </TrayList>
            </PetTray>
        </div>
    );
};

export default ProposeTab;
