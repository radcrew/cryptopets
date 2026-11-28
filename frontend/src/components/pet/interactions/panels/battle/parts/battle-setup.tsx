import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import { m } from 'motion/react';
import {
    getLifePercent,
    getPetProperties,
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
import { Tones } from '@constants/tones';
import { AuthActionButton } from '@components/common';
import Icon, { BattleIcon, DiceIcon } from '@components/ui/icon';
import styles from '../index.module.css';
import EquippedBadges from '@components/pet/equipped-badges';
import PetPicker from '@components/ui/pet-picker';
import PetStage from '@components/game/pet-stage';
import NeonButton from '@components/ui/neon-button';

export type BattleSetupProps = {
    isStandaloneView: boolean;
    subtitle: string;
    selectedFighter: Pet | null;
    opponent?: OpponentPet;
    randomMatchDisabled: boolean;
    onRandomMatch: () => void;
    readyPets: ReadyPet[];
    /** The player's pets are still being read, so an empty list means "not yet", not "none". */
    petsLoading: boolean;
    selectedPet1: string;
    onSelectFighter: (petId: string) => void;
    sortedOpponents: OpponentPet[];
    selectedOpponentKey: string;
    onSelectOpponent: (key: string) => void;
    opponentsLoading: boolean;
    /** Why the picker is empty, when it is. Null whenever there is anything to show. */
    opponentsEmptyReason: OpponentsEmptyReason | null;
    onRefreshOpponents: () => void;
    onBattle: () => void;
    battleDisabled: boolean;
    battleButtonLabel: string;
    onCancel: () => void;
    winEstimate: WinEstimateResult;
};

/** Four real DNA-backed stats. AGI has no data backing, so we keep the app's
 *  STR / INT / DEF / VIT set rather than the mock's STR/AGI/INT/DEF. */
const STAT_KEYS = [
    { label: 'STR', key: 'attack' },
    { label: 'INT', key: 'intelligence' },
    { label: 'DEF', key: 'defense' },
    { label: 'VIT', key: 'life' },
] as const;

// The arena's entrance: each side steps in from its own edge on a spring, and the rosters rise
// just after. Reduced motion keeps the fade and drops the movement (MotionConfig and the
// light `m` components through LazyMotion, both in AppProviders).
const ENTER_SPRING = { type: 'spring', stiffness: 260, damping: 24 } as const;
const enterFrom = (x: number) => ({
    initial: { opacity: 0, x },
    animate: { opacity: 1, x: 0 },
    transition: ENTER_SPRING,
});
const RISE = {
    initial: { opacity: 0, y: 24 },
    animate: { opacity: 1, y: 0 },
    transition: { ...ENTER_SPRING, delay: 0.12 },
};

type PhoneRoster = 'fighters' | 'rivals';

const PHONE_ROSTERS = [
    { id: 'fighters', label: 'Your fighters' },
    { id: 'rivals', label: 'Rivals' },
] as const satisfies readonly { id: PhoneRoster; label: string }[];

/**
 * One combatant on the arena floor: standing on its pedestal under a spotlight in its
 * side's colour, with its stats, its gear and its health beneath.
 *
 * The pedestal is there whether or not a pet is, holding a "?" and saying what to do, so
 * choosing a fighter steps one onto a stage already drawn and nothing around it moves.
 */
const CombatantCard: React.FC<{
    pet: Pet | OpponentPet | null;
    side: 'fighter' | 'rival';
    /** Which side this is, on a pill over the card (beside the pet on a wide screen). */
    label: string;
    emptyLabel: string;
    owner?: string;
    /** Gear this combatant is wearing. It changes the fight, so it is worth seeing first. */
    equipped?: readonly EquippedItem[];
}> = ({ pet, side, label, emptyLabel, owner, equipped }) => {
    const rival = side === 'rival';
    const props = pet ? getPetProperties(pet) : null;
    const hp = pet ? getLifePercent(pet) : 0;

    return (
        <div className={clsx(styles.combatant, rival && styles.combatantRival)}>
            <div className={styles.combatantColLabel}>{label}</div>
            <div className={styles.combatantStage}>
                <PetStage pet={pet} tone={rival ? 'flame' : 'sea'} emptyHint={emptyLabel} paired />
                {pet && (
                    <EquippedBadges equipped={equipped} rarity={pet.rarity} size="md" corner="top-right" />
                )}
            </div>
            {pet && (
                <span className={styles.combatantRarity} style={{ color: getRarityColor(pet.rarity) }}>
                    {getRarityName(pet.rarity)}
                </span>
            )}
            {owner ? <div className={styles.combatantOwner}>{owner}</div> : null}
            <ul className={styles.combatantStats} aria-label="Stats">
                {STAT_KEYS.map((stat) => (
                    <li key={stat.label}>
                        <small>{stat.label}</small>
                        {props ? <b>{props[stat.key]}</b> : <b className={styles.statVoid} aria-hidden />}
                    </li>
                ))}
            </ul>
            <div className={styles.combatantHp}>
                <span className={styles.combatantHpHead}>
                    <b>HP</b>
                    {pet ? <span>{hp}/100</span> : null}
                </span>
                <span className={styles.combatantHpTrack}>
                    {pet ? (
                        <span
                            className={clsx(styles.combatantHpFill, rival && styles.combatantHpFillRival)}
                            style={{ width: `${hp}%` }}
                        />
                    ) : null}
                </span>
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
    isStandaloneView,
    subtitle,
    selectedFighter,
    opponent,
    randomMatchDisabled,
    onRandomMatch,
    readyPets,
    petsLoading,
    selectedPet1,
    onSelectFighter,
    sortedOpponents,
    selectedOpponentKey,
    onSelectOpponent,
    opponentsLoading,
    opponentsEmptyReason,
    onRefreshOpponents,
    onBattle,
    battleDisabled,
    battleButtonLabel,
    onCancel,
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

    const winRate = winEstimate.isLoading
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

    // Names which of four situations produced the blank picker. They are identical to a
    // player and only some are theirs to act on, so "none" alone sends people looking for
    // a mistake that may not be theirs.
    const opponentEmpty = opponentsLoading
        ? 'Finding challengers…'
        : sortedOpponents.length === 0
        ? describeNoOpponents(opponentsEmptyReason)
        : 'Select an opponent';

    return (
        <div className={clsx('interface', styles.battleSetup)}>
            {!isStandaloneView && (
                <>
                    <h4>
                        <Icon as={BattleIcon} tone={Tones.Magenta} />
                        Battle Pets
                    </h4>
                    <p>{subtitle}</p>
                </>
            )}

            <div className={styles.showdown}>
                {/* Your fighter */}
                <m.div {...enterFrom(-48)} className={clsx(styles.combatantCol, styles.combatantColFighter)}>
                    <CombatantCard
                        label="Your Fighter"
                        pet={selectedFighter}
                        side="fighter"
                        emptyLabel={
                            petsLoading
                                ? 'Loading your pets…'
                                : readyPets.length === 0
                                ? 'No ready fighters'
                                : 'Choose your fighter'
                        }
                        equipped={selectedFighter ? equippedByPet.get(String(selectedFighter.id)) : undefined}
                    />
                </m.div>

                {/* The spine. One rail spanning both bays, rather than a VS floating between
                    two hairlines that joined nothing and a win-rate box off to itself. */}
                <div className={styles.vs}>
                    <div className={styles.vsMark}>VS</div>
                    <div className={clsx(styles.vsRail, !hasOdds && styles.vsRailUnknown)}>
                        {hasOdds ? (
                            <>
                                <div className={styles.vsRailFill} style={{ height: `${oddsPct}%` }} />
                                <div className={styles.vsRailPin} style={{ bottom: `${oddsPct}%` }} />
                            </>
                        ) : null}
                    </div>
                    <div className={styles.vsWinrate}>
                        <div className={styles.vsWinrateLabel}>Win Rate</div>
                        <div className={styles.vsWinrateVal}>{winRate}</div>
                    </div>
                    {/* The fight's keys, under the odds in the middle of the arena rather than
                        on a row of their own below everything, where a laptop had to scroll. */}
                    <div className={styles.vsActions}>
                        <AuthActionButton tone="magenta" onClick={onBattle} disabled={battleDisabled}>
                            <Icon as={BattleIcon} /> {battleButtonLabel}
                        </AuthActionButton>
                        <NeonButton tone="ghost" size="sm" onClick={onCancel}>
                            Cancel
                        </NeonButton>
                    </div>
                </div>

                {/* On-chain rival */}
                <m.div {...enterFrom(48)} className={clsx(styles.combatantCol, styles.combatantColRival)}>
                    <CombatantCard
                        label="On-Chain Rival"
                        pet={opponent ?? null}
                        side="rival"
                        emptyLabel={opponentEmpty}
                        owner={opponent ? shortAddress(opponent.owner) : undefined}
                        equipped={opponent ? equippedByPet.get(String(opponent.id)) : undefined}
                    />
                </m.div>
            </div>

            {/* On a phone the two rosters share one place, switched here; elsewhere this is
                hidden and both stand side by side. */}
            <div className={styles.rosterSwitch}>
                <TabSwitch
                    options={PHONE_ROSTERS}
                    value={phoneRoster}
                    onChange={setPhoneRoster}
                    label="Roster"
                    tone="amber"
                />
            </div>

            {/* The rosters: your ready pets, and the rivals open to a challenge. */}
            <div className={styles.rosters} data-phone-roster={phoneRoster}>
                <m.section {...RISE} className={styles.roster} aria-label="Your fighters">
                    <div className={styles.rosterHead}>
                        <span>Pick your fighter</span>
                    </div>
                    <PetPicker
                        layout="strip"
                        label="Choose your fighter"
                        pets={readyPets}
                        value={selectedPet1}
                        onChange={pickFighter}
                        emptyHint={petsLoading ? 'Loading your pets…' : 'No ready fighters'}
                    />
                </m.section>
                <m.section {...RISE} className={clsx(styles.roster, styles.rosterRival)} aria-label="Rivals">
                    <div className={styles.rosterHead}>
                        <span>Pick a rival</span>
                        <button
                            type="button"
                            className={styles.rosterKey}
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
                        </button>
                        <button
                            type="button"
                            className={styles.rosterKey}
                            onClick={onRefreshOpponents}
                            disabled={opponentsLoading}
                        >
                            {opponentsLoading ? '…' : 'Refresh'}
                        </button>
                    </div>
                    <PetPicker
                        layout="strip"
                        label="Select an opponent"
                        pets={opponentOptions}
                        value={selectedOpponentKey}
                        onChange={onSelectOpponent}
                        emptyHint={opponentEmpty}
                    />
                </m.section>
            </div>

        </div>
    );
};

export default BattleSetup;
