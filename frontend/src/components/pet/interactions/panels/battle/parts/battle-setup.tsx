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
import PetTray, { TrayList } from '@components/layout/pet-tray';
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
 *  STR / INT / DEF / VIT set rather than the mock's STR/AGI/INT/DEF. Each is a chip of its own
 *  colour on the side's sign, as the arena mockup paints them. */
const STAT_KEYS = [
    { label: 'STR', key: 'attack', chip: 'chipStr' },
    { label: 'INT', key: 'intelligence', chip: 'chipInt' },
    { label: 'DEF', key: 'defense', chip: 'chipDef' },
    { label: 'VIT', key: 'life', chip: 'chipVit' },
] as const;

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
    const props = pet ? getPetProperties(pet) : null;
    const hp = pet ? getLifePercent(pet) : 0;

    return (
        <div className={clsx(styles.combatant, rival && styles.combatantRival)}>
            <div className={styles.sign}>
                <b className={styles.signTitle}>{label}</b>
                {pet ? (
                    <span className={styles.signName}>
                        {pet.name}
                        <small>
                            Lv {pet.level} ·{' '}
                            <span style={{ color: getRarityColor(pet.rarity) }}>{getRarityName(pet.rarity)}</span>
                        </small>
                    </span>
                ) : (
                    <span className={styles.signHint}>{emptyLabel}</span>
                )}
                {owner ? <span className={styles.signOwner}>{owner}</span> : null}
                <ul className={styles.signStats} aria-label="Stats">
                    {STAT_KEYS.map((stat) => (
                        <li key={stat.label} className={styles[stat.chip]}>
                            <small>{stat.label}</small>
                            {props ? <b>{props[stat.key]}</b> : <b className={styles.statVoid} aria-hidden />}
                        </li>
                    ))}
                </ul>
            </div>
            <div className={styles.combatantStage}>
                {/* Your fighter, on the left, is turned to face the rival, as it will in the fight. */}
                <PetStage pet={pet} tone={rival ? 'flame' : 'sea'} emptyHint={emptyLabel} paired mirror={!rival} plate={false} />
                {pet && <EquippedBadges equipped={equipped} rarity={pet.rarity} size="md" corner="top-right" />}
            </div>
            <div className={clsx(styles.combatantHp, rival && styles.combatantHpRival)} aria-label={pet ? `Health ${hp} of 100` : undefined}>
                <b>HP</b>
                <span className={styles.combatantHpTrack}>
                    {pet ? <span className={styles.combatantHpFill} style={{ width: `${hp}%` }} /> : null}
                </span>
                <span className={styles.combatantHpValue}>{pet ? hp : '–'}</span>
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

                {/* The spine, as the mockup paints it: the bronze VS medallion, the gauge of your
                    odds in its brass frame below it, the win rate on a plank, then the fight's keys,
                    in the middle of the arena rather than on a row below everything. */}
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
                    <div className={styles.vsWinrate}>
                        <span className={styles.vsWinrateLabel}>Win rate</span>
                        <Icon as={BattleIcon} glow="none" noGap />
                        <span className={styles.vsWinrateVal}>{winRate}</span>
                    </div>
                    <div className={styles.vsActions}>
                        <AuthActionButton tone="amber" className={styles.startKey} onClick={onBattle} disabled={battleDisabled}>
                            {battleButtonLabel}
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

            {/* The rosters, in the pets tray above the dock: your ready pets and the rivals open to
                a challenge, side by side, or taking turns behind a switch on a phone. */}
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
                    <PetPicker
                        layout="strip"
                        label="Choose your fighter"
                        pets={readyPets}
                        value={selectedPet1}
                        onChange={pickFighter}
                        emptyHint={petsLoading ? 'Loading your pets…' : 'No ready fighters'}
                    />
                </TrayList>
                <TrayList
                    title="Pick a rival"
                    phoneHidden={phoneRoster !== 'rivals'}
                    actions={
                        <>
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
                        </>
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

        </div>
    );
};

export default BattleSetup;
