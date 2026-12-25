import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import { m } from 'motion/react';
import {
    getRarityColor,
    getRarityName,
    opponentKey,
    shortAddress,
    type OpponentPet,
    type Pet,
    type ReadyPet,
    type WinEstimateResult,
    type EquippedItem,
    type OpponentsEmptyReason,
    describeNoOpponents,
    useChainCapabilities,
    usePetEquipmentForPets,
} from '@shared/core';
import TabSwitch from '@components/ui/tab-switch';
import { AuthActionButton } from '@components/common';
import Icon, { BattleIcon, DiceIcon } from '@components/ui/icon';
import styles from '../index.module.css';
import EquippedBadges from '@components/pet/equipped-badges';
import PetPicker from '@components/ui/pet-picker';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import PetStage from '@components/game/pet-stage';
import StatChips from '@components/game/stat-chips';
import NeonButton from '@components/ui/neon-button';
import RoundKey from '@components/ui/round-key';
import FighterRoster, { type RestingPet } from './fighter-roster';

export type BattleSetupProps = {
    selectedFighter: Pet | null;
    opponent?: OpponentPet;
    /** Why the chosen pet is not standing ready, said on the fighter's sign: it is resting. */
    fighterNote?: string | null;
    randomMatchDisabled: boolean;
    onRandomMatch: () => void;
    readyPets: ReadyPet[];
    /** The player's resting pets, shown after the ready ones but not to be picked. */
    restingPets?: RestingPet[];
    /** The player's pets are still being read, so an empty list means "not yet", not "none". */
    petsLoading: boolean;
    selectedPet1: string;
    onSelectFighter: (petId: string) => void;
    sortedOpponents: OpponentPet[];
    selectedOpponentKey: string;
    onSelectOpponent: (key: string) => void;
    /** Signed out, the rivals are never asked for, so an empty list says nothing about them. */
    signedIn?: boolean;
    opponentsLoading: boolean;
    /** A read of the rivals is under way, the first or a refresh. */
    opponentsFetching?: boolean;
    /** The rivals could not be read. */
    opponentsFailed?: boolean;
    /** Why the picker is empty, when it is. Null whenever there is anything to show. */
    opponentsEmptyReason: OpponentsEmptyReason | null;
    onRefreshOpponents: () => void;
    onBattle: () => void;
    battleDisabled: boolean;
    battleButtonLabel: string;
    /** Clears the chosen fighter and rival. */
    onClear: () => void;
    /** A battle is being started or fought: the setup cannot be cleared meanwhile. */
    inFlight?: boolean;
    /** Brings back a battle's scene put away while it runs, or null when there is none. */
    onWatchBattle?: (() => void) | null;
    /** The pets tray, which would float over a fight's scene, waits while one is open. */
    showRosters?: boolean;
    winEstimate: WinEstimateResult;
};

// The arena's entrance: each side steps in from its own edge on a spring. Reduced motion keeps
// the fade and drops the movement (MotionConfig and the light `m` components through
// LazyMotion, both in AppProviders).
const ENTER_SPRING = { type: 'spring', stiffness: 260, damping: 24 } as const;
const enterFrom = (x: number) => ({
    initial: { opacity: 0, x },
    animate: { opacity: 1, x: 0 },
    transition: ENTER_SPRING,
});

type PhoneRoster = 'fighters' | 'rivals';

const PHONE_ROSTERS = [
    { id: 'fighters', label: 'Your fighters' },
    { id: 'rivals', label: 'Rivals' },
] as const satisfies readonly { id: PhoneRoster; label: string }[];

/**
 * One combatant in the arena, as the mockup stands it: its sign hung on the wall above (which
 * side it is, its name, level and rarity, the rival's owner, and its stats as coloured chips),
 * the pet itself standing on its side's rune pedestal, and its health on a bar at the foot.
 *
 * The pedestal is there whether or not a pet is, holding a "?" while the sign says what to do,
 * so choosing a fighter steps one onto a stage already drawn and nothing around it moves.
 */
const CombatantCard: React.FC<{
    pet: Pet | OpponentPet | null;
    side: 'fighter' | 'rival';
    /** Which side this is, at the head of its sign. */
    label: string;
    emptyLabel: string;
    owner?: string;
    /** Gear this combatant is wearing. It changes the fight, so it is worth seeing first. */
    equipped?: readonly EquippedItem[];
}> = ({ pet, side, label, emptyLabel, owner, equipped }) => {
    const rival = side === 'rival';

    return (
        <div className={clsx(styles.combatant, rival && styles.combatantRival)}>
            <div className={styles.sign}>
                <b className={styles.signTitle}>{label}</b>
                {pet ? (
                    <span className={styles.signName}>
                        {pet.name}
                        <small>
                            Lv {pet.level} ·{' '}
                            <span style={{ color: getRarityColor(pet.rarity, pet.chain) }}>{getRarityName(pet.rarity, pet.chain)}</span>
                        </small>
                    </span>
                ) : (
                    <span className={styles.signHint}>{emptyLabel}</span>
                )}
                {owner ? <span className={styles.signOwner}>{owner}</span> : null}
                <StatChips pet={pet} className={styles.signStats} />
            </div>
            <div className={styles.combatantStage}>
                {/* Your fighter, on the left, is turned to face the rival, as it will in the fight. */}
                <PetStage pet={pet} tone={rival ? 'flame' : 'sea'} emptyHint={emptyLabel} paired mirror={!rival} plate={false} />
                {pet && <EquippedBadges equipped={equipped} rarity={pet.rarity} size="md" corner="top-right" />}
            </div>
            {/* Every fight starts at full health, so the bar stands full until the fight moves it. */}
            <div className={clsx(styles.combatantHp, rival && styles.combatantHpRival)} aria-label={pet ? 'Full health' : undefined}>
                <b>HP</b>
                <span className={styles.combatantHpTrack}>
                    {pet ? <span className={styles.combatantHpFill} style={{ width: '100%' }} /> : null}
                </span>
                <span className={styles.combatantHpValue}>{pet ? '100%' : '–'}</span>
            </div>
        </div>
    );
};

/**
 * The battle setup screen, laid out like the arena in the game-feel prototype: the two
 * combatants face off on the floor with the win chance between them, and below them the
 * two rosters to pick from, as portraits rather than dropdowns, then the fight key.
 */
const BattleSetup: React.FC<BattleSetupProps> = ({
    selectedFighter,
    opponent,
    fighterNote = null,
    randomMatchDisabled,
    onRandomMatch,
    readyPets,
    restingPets = [],
    petsLoading,
    selectedPet1,
    onSelectFighter,
    sortedOpponents,
    selectedOpponentKey,
    onSelectOpponent,
    signedIn = true,
    opponentsLoading,
    opponentsFetching = false,
    opponentsFailed = false,
    opponentsEmptyReason,
    onRefreshOpponents,
    onBattle,
    battleDisabled,
    battleButtonLabel,
    onClear,
    inFlight = false,
    onWatchBattle = null,
    showRosters = true,
    winEstimate,
}) => {
    // Which roster a phone shows. Choosing a fighter moves on to the rivals when none is
    // chosen yet, which is the next thing to do; on a wider screen both show and this is moot.
    const [phoneRoster, setPhoneRoster] = useState<PhoneRoster>('fighters');
    const pickFighter = (petId: string) => {
        onSelectFighter(petId);
        if (!opponent) setPhoneRoster('rivals');
    };

    /**
     * Gear for both combatants in one request.
     *
     * The rival's gear matters as much as your own here — it is what makes an opponent
     * stronger than their level suggests — and it is a claim about chain state anyone is
     * entitled to check, which is why the read is public.
     */
    const { activeKind: chain } = useChainCapabilities();
    const petIds = useMemo(
        () => [selectedFighter?.id, opponent?.id].filter(Boolean).map(String),
        [selectedFighter?.id, opponent?.id],
    );
    const { byPet: equippedByPet } = usePetEquipmentForPets({ chain, petIds });

    const winChance = winEstimate.isLoading
        ? '…'
        : winEstimate.winProbability != null
        ? `${Math.round(winEstimate.winProbability * 100)}%`
        : '—';

    // The rail only draws a split it actually has. Without an estimate it shows neutral
    // hatching instead of filling to 50%, which would read as a real even match rather
    // than as "no estimate yet" — the two mean different things to someone deciding
    // whether to take the fight.
    const hasOdds = !winEstimate.isLoading && winEstimate.winProbability != null;
    const oddsPct = Math.round((winEstimate.winProbability ?? 0.5) * 100);

    // The rival list is keyed by owner+id, not by pet id: two players can hold the same
    // token id on different chains, and the panel reports the composite key back.
    const opponentOptions = useMemo(
        () => sortedOpponents.map((o) => ({ id: opponentKey(o.owner, o.id), pet: o })),
        [sortedOpponents],
    );

    // Names which situation produced the blank picker. They are identical to a player and only
    // some are theirs to act on, so "none" alone sends people looking for a mistake that may not
    // be theirs. Signed out and a failed read come first: neither says anything about the rivals.
    const opponentEmpty = !signedIn
        ? 'Sign in to see rivals'
        : opponentsLoading
        ? 'Finding challengers…'
        : sortedOpponents.length === 0
        ? opponentsFailed
            ? 'Could not load rivals'
            : describeNoOpponents(opponentsEmptyReason)
        : selectedOpponentKey
        ? 'That rival is no longer open to a fight. Pick another.'
        : 'Select an opponent';

    const fighterEmpty =
        fighterNote ??
        (petsLoading ? 'Loading your pets…' : readyPets.length === 0 ? 'No ready fighters' : 'Choose your fighter');

    return (
        <div className={clsx('interface', styles.battleSetup)}>
            {/* A battle put away while it runs: the way back to it. */}
            {onWatchBattle && (
                <p className={styles.runningNote} role="status">
                    Your battle is still running.
                    <NeonButton tone="amber" size="xs" onClick={onWatchBattle}>
                        Watch it
                    </NeonButton>
                </p>
            )}

            <div className={styles.showdown}>
                {/* Your fighter */}
                <m.div {...enterFrom(-48)} className={clsx(styles.combatantCol, styles.combatantColFighter)}>
                    <CombatantCard
                        label="Your Fighter"
                        pet={selectedFighter}
                        side="fighter"
                        emptyLabel={fighterEmpty}
                        equipped={selectedFighter ? equippedByPet.get(String(selectedFighter.id)) : undefined}
                    />
                </m.div>

                {/* The spine, as the mockup paints it: the bronze VS medallion, the gauge of your
                    odds in its brass frame below it, the win chance on a plank, then the fight's
                    keys, in the middle of the arena rather than on a row below everything. */}
                <div className={styles.vs}>
                    <div className={styles.vsMark}>VS</div>
                    <div className={clsx(styles.vsRail, !hasOdds && styles.vsRailUnknown)} aria-hidden>
                        {hasOdds ? (
                            <>
                                <div className={styles.vsRailFill} style={{ height: `${oddsPct}%` }} />
                                <div className={styles.vsRailPin} style={{ bottom: `${oddsPct}%` }} />
                            </>
                        ) : null}
                    </div>
                    {/* The estimated chance of this fight going your way, not the pet's record. */}
                    <div className={styles.vsWinrate}>
                        <span className={styles.vsWinrateLabel}>Win chance</span>
                        <Icon as={BattleIcon} glow="none" noGap />
                        <span className={styles.vsWinrateVal}>{winChance}</span>
                    </div>
                    <div className={styles.vsActions}>
                        <AuthActionButton tone="amber" className={styles.startKey} onClick={onBattle} disabled={battleDisabled}>
                            {battleButtonLabel}
                        </AuthActionButton>
                        <NeonButton tone="ghost" size="sm" onClick={onClear} disabled={inFlight}>
                            Clear
                        </NeonButton>
                    </div>
                </div>

                {/* The rival */}
                <m.div {...enterFrom(48)} className={clsx(styles.combatantCol, styles.combatantColRival)}>
                    <CombatantCard
                        label="Rival"
                        pet={opponent ?? null}
                        side="rival"
                        emptyLabel={opponentEmpty}
                        owner={opponent ? shortAddress(opponent.owner) : undefined}
                        equipped={opponent ? equippedByPet.get(String(opponent.id)) : undefined}
                    />
                </m.div>
            </div>

            {/* The rosters, in the pets tray above the dock: your pets and the rivals open to a
                challenge, side by side, or taking turns behind a switch on a phone. Not while a
                fight's scene is open: the tray's slot stands above the page, so it would float
                over the scene's log and keys. */}
            {showRosters && (
                <PetTray
                    label="Rosters"
                    phoneSwitch={
                        <TabSwitch
                            options={PHONE_ROSTERS}
                            value={phoneRoster}
                            onChange={setPhoneRoster}
                            label="Roster"
                            tone="amber"
                        />
                    }
                >
                    <TrayList title="Pick your fighter" phoneHidden={phoneRoster !== 'fighters'}>
                        <FighterRoster
                            ready={readyPets}
                            resting={restingPets}
                            value={selectedPet1}
                            onChange={pickFighter}
                            emptyHint={petsLoading ? 'Loading your pets…' : 'No ready fighters'}
                        />
                    </TrayList>
                    <TrayList
                        title="Pick a rival"
                        phoneHidden={phoneRoster !== 'rivals'}
                        actions={
                            <span className={styles.rosterKeys}>
                                <NeonButton
                                    tone="ghost"
                                    size="xs"
                                    onClick={onRandomMatch}
                                    disabled={randomMatchDisabled}
                                    title={
                                        selectedFighter
                                            ? 'Pick a random opponent near your fighter level'
                                            : 'Select your fighter first'
                                    }
                                >
                                    <Icon as={DiceIcon} glow="none" />
                                    Random
                                </NeonButton>
                                <RoundKey
                                    icon="refresh"
                                    size="sm"
                                    className={clsx(styles.refreshKey, opponentsFetching && styles.refreshBusy)}
                                    onClick={onRefreshOpponents}
                                    disabled={!signedIn || opponentsFetching}
                                    aria-busy={opponentsFetching}
                                    aria-label="Refresh the rivals"
                                />
                            </span>
                        }
                    >
                        <PetPicker
                            layout="strip"
                            label="Select an opponent"
                            pets={opponentOptions}
                            value={selectedOpponentKey}
                            onChange={onSelectOpponent}
                            emptyHint={opponentEmpty}
                        />
                    </TrayList>
                </PetTray>
            )}
        </div>
    );
};

export default BattleSetup;
