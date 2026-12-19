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
    chainPets: Pet[];
    chain: PetChain | null;
    /** Read by the Proposals tab, which lists what this wallet has sent. */
    walletAddress: string | null;
    busy: boolean;
    isProposing: boolean;
    /** Every pet on this chain, for resolving a proposal's counterpart to its art. */
    petById: Map<string, OpponentPet>;
    /** Resolves true on success so the form can reset itself. */
    onPropose: (petIdA: string, petIdB: string) => Promise<boolean>;
    /** Takes back a sent proposal, on the Proposals tab. */
    onCancelProposal: (petId: string) => void;
};

/** Compose a new proposal at the altar. Proposals already sent are on the Proposals tab. */
const ProposeTab: React.FC<ProposeTabProps> = ({ chainPets, chain, busy, isProposing, petById, onPropose }) => {
    const [myPet, setMyPet] = useState('');
    const petOptions = useMemo(() => chainPets.map((p) => ({ id: p.id, pet: p })), [chainPets]);
    const [partnerId, setPartnerId] = useState('');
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
                        <PetSearchDropdown
                            id="propose-partner-pet"
                            chain={chain}
                            value={partnerId}
                            onChange={setPartnerId}
                            placeholder="Search by name or ID…"
                            disabled={busy}
                            excludeIds={myPet ? [myPet] : []}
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
                </div>
            </div>

            {/* In the pets tray, above the dock: the same place on every screen. */}
            <PetTray label="Your pets">
                <TrayList title="Your pets">
                <PetPicker
                    pets={petOptions}
                    value={myPet}
                    onChange={setMyPet}
                    disabled={busy}
                    label="Your pet"
                    emptyHint="You have no pets on this chain yet."
                    layout="strip"
                />
                </TrayList>
            </PetTray>
        </div>
    );
};

export default ProposeTab;
