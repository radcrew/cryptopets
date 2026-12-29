import React, { useState } from 'react';
import clsx from 'clsx';
import {
    battleStats,
    getPetSkill,
    getItemRarityColor,
    getRarityColor,
    getRarityName,
    usePetGrowth,
    type Attrs,
    type BattleOutcome,
    type DialogueTurn,
    type ItemDefinition,
    type OpponentPet,
    type Pet,
} from '@shared/core';
import BattleDialogue from '../battle-dialogue';
import type { MechanicalLogLine } from '../types';
import RoundKey from '@components/ui/round-key';
import NeonButton from '@components/ui/neon-button';
import styles from '../index.module.css';
import PetArt from '@components/pet/pet-art';
import LedgerStone, { type LedgerRecord } from '@components/game/ledger-stone';
import PulseMoment from '@components/game/pulse-moment';
import FieldCrystal from '@components/game/field-crystal';
import PetStage from '@components/game/pet-stage';
import ResultBanner from '@components/game/result-banner';
import ResultConfetti from '@components/game/result-confetti';
import RewardRow, { type Reward } from '@components/game/reward-row';
import ItemArt from '@components/item/item-art';
import Icon, { BattleIcon, BrainIcon, ChatIcon, CrystalBallIcon, HomeIcon, MedalIcon, ReplayIcon, ShieldIcon, SparklesIcon, UnknownIcon } from '@components/ui/icon';
import { SKILL_ICONS } from '@constants/skillIcons';
import { useBattleSceneFocus } from '@hooks/battle/useBattleSceneFocus';
import { usePaintedFloor } from '@hooks/battle/usePaintedFloor';
import BattleArena, { type ArenaStrike } from './battle-arena';

/**
 * The fighting scene's one key, at the end of its title plank: put a running battle away
 * (`back`), call off a face-off nothing has been signed for yet (`cancel`), close a fight that
 * stopped (`close`), or skip a replay to its result (`skip`). Escape does the same.
 */
export type SceneExit = 'back' | 'cancel' | 'close' | 'skip';

/** Where the arena painting's floor lies under the fighters' feet, as a fraction of its height
 *  (its court's floor runs from about 0.4 at the back to 0.74 at the front): towards its front for
 *  the fight, a little further back for the result's pedestals, which raise the pets off it.
 *  The Ledger's replay stands its fighters on the fight's line too. */
export const FIGHT_FLOOR = 0.65;
const RESULT_FLOOR = 0.6;

const EXIT_LABELS: Record<SceneExit, string> = {
    back: 'Back',
    cancel: 'Cancel',
    close: 'Close',
    skip: 'Skip to result',
};

export type BattleOverlayProps = {
    open: boolean;
    showResult: boolean;
    battleOutcome: BattleOutcome;
    fighter?: Pet | null;
    opponent?: OpponentPet;
    // Result phase
    resultTurns: DialogueTurn[];
    dialogueLoading: boolean;
    resultAttackerName: string;
    resultDefenderName: string;
    /** Leave: close the result and go home. Works as soon as the result is known. */
    onDone: () => void;
    /** Close the result and stay in the arena to pick the next fight. */
    onNewFight?: () => void;
    // Pre-result phase
    preResultTitle: string;
    preResultStatus: string | null;
    tauntsLoading: boolean;
    tauntsTurns: DialogueTurn[];
    /** The taunts failed or came back empty: the banter board says so rather than waiting. */
    noBanter?: boolean;
    /** Fires once the pre-fight taunts finish typing (gates the wallet prompt). */
    onTauntsComplete: () => void;
    /** What the fighting scene's key does (`exitKey`): by default it minimizes the overlay
     *  without touching the in-flight battle, which reopens once the result is ready. Only
     *  shown before a result is available — the result screen has its own keys. Escape does
     *  the same. */
    onBack: () => void;
    exitKey?: SceneExit;
    fighterName: string;
    opponentName: string;
    // Live-replay animation — null shows both at full health, which is how every fight
    // starts (Solana, or an EVM deployment with no GameConfig wired up, never moves past
    // it). Presentation only; never the source of the result banner, which always comes
    // from battleOutcome (on-chain).
    liveHp1Percent?: number | null;
    liveHp2Percent?: number | null;
    liveFlourish?: string | null;
    /** Round-by-round mechanical log (the strike log, formatted) for the bottom
     *  log panel. Null — not just empty — when there's
     *  no live-replay feature this deployment (Solana, or an EVM deployment with no
     *  GameConfig wired up), same fallback rule as liveHp1Percent/liveHp2Percent. */
    liveLog?: MechanicalLogLine[] | null;
    /** Whether there's a live-replay log to watch again (same fallback rule as
     *  liveHp1Percent/liveHp2Percent — false on Solana or an EVM deployment with no
     *  GameConfig wired up). Gates the "Watch Again" action on the result screen. */
    canReplay: boolean;
    /** Restarts the fight animation from the first strike, then returns to the result
     *  screen automatically once it finishes again. */
    onWatchReplay: () => void;
    /** Waiting on the committed drand round: the Pulse takes the centre of the arena. */
    awaitingPulse?: boolean;
    /** The strike playing now, staged in the arena and popped over whichever pet took it. Same
     *  fallback rule as liveLog. */
    liveStrike?: ArenaStrike | null;
    /** The verified receipt's checks, shown as the Ledger Stone on the result screen. */
    ledger?: LedgerRecord | null;
    /** The XP the signed receipt awards your pet, shown with the result. */
    xpAwarded?: number | null;
    /** An item this battle dropped for you, waiting in the bag to be claimed. */
    drop?: ItemDefinition | null;
};

/** Pet banter panel — the fighters' conversation, shown in the right-hand rail. */
const DialogueRail: React.FC<{
    turns: DialogueTurn[];
    isLoading: boolean;
    attackerName: string;
    defenderName: string;
    onComplete?: () => void;
    waiting: string;
    title: string;
}> = ({ turns, isLoading, attackerName, defenderName, onComplete, waiting, title }) => (
    <aside className={clsx(styles.sceneDialogueRail, styles.banterBoard)} aria-label="Pet banter">
        <div className={styles.log}>
            <div className={styles.logTitle}>
                <Icon as={ChatIcon} glow="none" />
                {title}
            </div>
            <div className={styles.logBody}>
                {isLoading || turns.length > 0 ? (
                    <BattleDialogue
                        turns={turns}
                        isLoading={isLoading}
                        attackerName={attackerName}
                        defenderName={defenderName}
                        onComplete={onComplete}
                    />
                ) : (
                    <p className={styles.logWaiting}>{waiting}</p>
                )}
            </div>
        </div>
    </aside>
);

/** Mechanical (round-by-round) battle log — hits, crits, and damage, shown as a
 *  persistent strip along the bottom of the scene by default (even before there's
 *  anything to show, while the signed receipt is still being verified) — a waiting
 *  placeholder fills it until entries land. */
export const MechanicalLog: React.FC<{ lines: MechanicalLogLine[] | null | undefined }> = ({ lines }) => {
    const entries = lines ?? [];
    return (
        <div className={clsx(styles.sceneMechLog, styles.parchmentLog)}>
            <div className={styles.mechLogTitle}>
                <Icon as={BattleIcon} glow="none" />
                Battle Log
            </div>
            <div className={styles.mechLogBody}>
                {entries.length === 0 ? (
                    <p className={styles.mechLogWaiting}>The first blow hasn&rsquo;t landed yet…</p>
                ) : (
                    entries.map((line, i) => (
                        <p
                            key={i}
                            className={clsx(styles.mechLogEntry, line.isFighter ? styles.isFighter : styles.isEnemy)}
                        >
                            {line.text}
                        </p>
                    ))
                )}
            </div>
        </div>
    );
};

/** Flavor icon per passive skill archetype (getPetSkill's name), shown on its pill. */
/**
 * One fighter's HUD plate: name/level, a glowing HP gauge, rarity/skill-archetype
 * ("personality", the same terminology as the pet sheet)/record pills, and the
 * DNA-derived combat stats (plan §3.1 — pure function of dna/rarity/level, same
 * values the combat engine simulates from; no chain read needed). `pet` accepts an
 * OpponentPet too since it structurally extends Pet.
 */
export const FighterPlate: React.FC<{
    side: 'isFighter' | 'isEnemy';
    name: string;
    hp: number;
    pet?: Pet | null;
    attrs: Attrs | null;
}> = ({ side, name, hp, pet, attrs }) => {
    const skill = pet ? getPetSkill(pet.speciesId) : null;
    // A pet left with no HP is out: its plate drains of colour and reads K.O.
    const out = hp <= 0;
    return (
        <div className={clsx(styles.plate, styles[side], out && styles.plateOut)}>
            {pet ? (
                <span className={styles.platePortrait} aria-hidden>
                    <PetArt pet={pet} mirror={side === 'isFighter'} />
                </span>
            ) : null}
            <div className={styles.plateBody}>
            <div className={styles.plateHead}>
                {pet ? (
                    <span
                        className={styles.plateGem}
                        style={{ background: getRarityColor(pet.rarity, pet.chain), color: getRarityColor(pet.rarity, pet.chain) }}
                        title={getRarityName(pet.rarity, pet.chain)}
                        aria-hidden
                    />
                ) : null}
                <span className={styles.plateName}>{name}</span>
                {pet ? <span className={styles.plateLevel}>Lv.{pet.level}</span> : null}
            </div>

            <div className={styles.plateHpRow}>
                {/* A share of the pet's starting HP, as the gauge below draws it. */}
                <span className={styles.plateHpVal}>{out ? 'K.O.' : `${hp}% HP`}</span>
            </div>
            <div className={styles.plateGaugeTrack}>
                <div className={styles.plateGaugeFill} style={{ width: `${hp}%` }} />
            </div>

            {pet ? (
                <div className={styles.plateMeta}>
                    <span className={styles.pill} style={{ color: getRarityColor(pet.rarity, pet.chain) }}>
                        {getRarityName(pet.rarity, pet.chain)}
                    </span>
                    {skill ? (
                        <span className={styles.pill} title={skill.description}>
                            <Icon as={SKILL_ICONS[skill.name] ?? SparklesIcon} glow="none" />
                            {skill.name}
                        </span>
                    ) : null}
                    <span className={clsx(styles.pill, styles.pillGhost)}>
                        {pet.winCount}W-{pet.lossCount}L
                    </span>
                </div>
            ) : null}

            {attrs ? (
                <div className={styles.plateStats}>
                    <span className={styles.statChip} title="Attack">
                        <Icon as={BattleIcon} glow="none" />
                        {attrs.atk.toString()}
                    </span>
                    <span className={styles.statChip} title="Defense">
                        <Icon as={ShieldIcon} glow="none" />
                        {attrs.def.toString()}
                    </span>
                    <span className={styles.statChip} title="Intelligence">
                        <Icon as={BrainIcon} glow="none" />
                        {attrs.int.toString()}
                    </span>
                    <span className={styles.statChip} title="Magic Defense">
                        <Icon as={CrystalBallIcon} glow="none" />
                        {attrs.mdef.toString()}
                    </span>
                </div>
            ) : null}
            </div>
        </div>
    );
};

/**
 * Full-scene battle overlay laid out like the redesign mock: an in-scene arena
 * (HP bars + facing-off avatars) with the fighters' banter in a right-hand rail
 * and the mechanical round-by-round log along the bottom. Stays open continuously
 * across the phases: taunts → battling (pre-result) → result reactions + actions.
 *
 * A modal dialog while open: focus moves into it and stays there, the setup screen behind it
 * cannot be reached by Tab, and Escape does what the scene's key does (or Leave, on the result).
 * Only the status line is a live region; the whole scene used to be one, which announced every
 * change on it at once.
 */
const BattleOverlay: React.FC<BattleOverlayProps> = (props) => (props.open ? <BattleScene {...props} /> : null);

/** The open overlay, mounted only while open so it takes focus when it opens and returns it on close. */
const BattleScene: React.FC<BattleOverlayProps> = ({
    showResult,
    battleOutcome,
    fighter,
    opponent,
    resultTurns,
    dialogueLoading,
    resultAttackerName,
    resultDefenderName,
    onDone,
    onNewFight,
    onBack,
    exitKey = 'back',
    preResultTitle,
    preResultStatus,
    tauntsLoading,
    tauntsTurns,
    noBanter = false,
    onTauntsComplete,
    fighterName,
    opponentName,
    liveHp1Percent,
    liveHp2Percent,
    liveFlourish,
    liveLog,
    canReplay,
    onWatchReplay,
    awaitingPulse = false,
    liveStrike = null,
    ledger = null,
    xpAwarded = null,
    drop = null,
}) => {
    // Leave works as soon as the result is known: the fighters' lines may still be typing,
    // and leaving simply stops them.
    const canLeave = battleOutcome !== null;
    const dialog = useBattleSceneFocus(showResult ? (canLeave ? onDone : undefined) : onBack, showResult);

    const isVictory = battleOutcome?.result === 'victory';

    // The arena painting framed so its court floor lies under the pets: the two fighters stand
    // on it towards its front, and the result's pedestals a little further back.
    const [fightPanel, setFightPanel] = useState<HTMLDivElement | null>(null);
    const [resultPanel, setResultPanel] = useState<HTMLDivElement | null>(null);
    usePaintedFloor(fightPanel, FIGHT_FLOOR);
    usePaintedFloor(resultPanel, RESULT_FLOOR);

    // Every fight starts at full health; the live figures move it from there.
    const fighterHp = liveHp1Percent ?? 100;
    const enemyHp = liveHp2Percent ?? 100;
    const fighterAvatar = fighter ? <PetArt pet={fighter} mirror /> : <Icon as={UnknownIcon} glow="none" noGap />;
    const enemyAvatar = opponent ? <PetArt pet={opponent} /> : <Icon as={UnknownIcon} glow="none" noGap />;
    // The stats each pet starts the fight from: a 3.0 pet's by the Attributes 2.0 rules, with
    // the trained points and Bond the backend holds for it.
    const fighterGrowth = usePetGrowth(fighter ?? null).growth;
    const enemyGrowth = usePetGrowth(opponent ?? null).growth;
    const fighterAttrs = fighter ? battleStats({ ...fighter, trained: fighterGrowth?.trained, bond: fighterGrowth?.bond }) : null;
    const enemyAttrs = opponent ? battleStats({ ...opponent, trained: enemyGrowth?.trained, bond: enemyGrowth?.bond }) : null;

    // ── Fighting scene (taunts / battle underway) ──────────────────────────────
    if (!showResult) {
        return (
            <div ref={dialog.ref} className={styles.scene} role="dialog" aria-modal="true" aria-label="Battle" tabIndex={-1}>
                <div className={styles.sceneLayout}>
                    <div className={styles.sceneMain}>
                        <div ref={setFightPanel} className={styles.sceneArenaPanel}>
                            {/* A plate in each top corner and the fight's title between them, its
                                key at the plank's end, as its mockup sets them. */}
                            <div className={styles.hud}>
                                <FighterPlate side="isFighter" name={fighterName} hp={fighterHp} pet={fighter} attrs={fighterAttrs} />
                                <div className={styles.duelTitle}>
                                    <div className={clsx(styles.sceneBanner, styles.duelBanner)}>
                                        <Icon as={BattleIcon} glow="none" />
                                        {preResultTitle} <Icon as={BattleIcon} glow="none" noGap />
                                    </div>
                                    {exitKey === 'skip' ? (
                                        <NeonButton tone="ghost" size="sm" onClick={onBack}>
                                            {EXIT_LABELS.skip}
                                        </NeonButton>
                                    ) : (
                                        <RoundKey
                                            icon={exitKey === 'back' ? 'back' : 'close'}
                                            onClick={onBack}
                                            aria-label={EXIT_LABELS[exitKey]}
                                        />
                                    )}
                                </div>
                                <FighterPlate side="isEnemy" name={opponentName} hp={enemyHp} pet={opponent} attrs={enemyAttrs} />
                            </div>

                            <BattleArena
                                fighterAvatar={fighterAvatar}
                                enemyAvatar={enemyAvatar}
                                fighterPet={fighter}
                                enemyPet={opponent}
                                fighterName={fighterName}
                                opponentName={opponentName}
                                strike={liveStrike}
                                center={
                                    awaitingPulse ? (
                                        <PulseMoment />
                                    ) : (
                                        <FieldCrystal className={styles.duelCrystal} />
                                    )
                                }
                            />

                            {/* Over the arena's foot rather than under it, so a line coming or going never
                                resizes the arena and moves the pets. */}
                            <div className={styles.sceneLines}>
                                <div className={styles.sceneLinesStack}>
                                    {liveFlourish ? <p className={styles.sceneFlourish}>{liveFlourish}</p> : null}
                                    {/* Always mounted, so a status that appears later is still announced. */}
                                    <div role="status" aria-live="polite">
                                        {preResultStatus ? <p className={styles.sceneStatus}>{preResultStatus}</p> : null}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <MechanicalLog lines={liveLog} />
                    </div>

                    <DialogueRail
                        turns={tauntsTurns}
                        isLoading={tauntsLoading}
                        attackerName={fighterName}
                        defenderName={opponentName}
                        onComplete={onTauntsComplete}
                        waiting={noBanter ? 'No banter this time.' : 'Waiting for the first taunt…'}
                        title="Banter"
                    />
                </div>
            </div>
        );
    }

    // ── Result scene ───────────────────────────────────────────────────────────
    // As the result mockup lays it out: the verdict carved on a plaque over the arena, both pets
    // on their pedestals (yours cheering or crying, the rival the other way), what the fight paid,
    // and the keys under them; the fighters' talk stays on its board down the side.
    const won = battleOutcome === null ? null : isVictory;
    const rewards: Reward[] = [];
    if (battleOutcome !== null) {
        if (xpAwarded) rewards.push({ key: 'xp', label: `+${xpAwarded} XP`, art: <Icon as={SparklesIcon} glow="none" noGap /> });
        if (battleOutcome.leveledUp) rewards.push({ key: 'level', label: 'Level up!', gold: true, art: <Icon as={MedalIcon} glow="none" noGap /> });
        if (drop) rewards.push({ key: 'drop', label: drop.name, art: <ItemArt item={drop} />, colour: getItemRarityColor(drop.rarity) });
    }

    return (
        <div
            ref={dialog.ref}
            className={clsx(styles.scene, styles.isResult)}
            role="dialog"
            aria-modal="true"
            aria-label="Battle result"
            tabIndex={-1}
        >
            <div className={styles.sceneLayout}>
                <div className={styles.sceneMain}>
                    <div ref={setResultPanel} className={clsx(styles.sceneResultContent, styles.resultStage)}>
                        {won && <ResultConfetti />}
                        <ResultBanner
                            won={won}
                            title={won === null ? 'Resolving…' : won ? 'VICTORY!' : 'DEFEATED'}
                            sub={
                                battleOutcome === null
                                    ? 'Checking battle outcome…'
                                    : isVictory
                                      ? battleOutcome.leveledUp
                                          ? 'Your pet won and leveled up!'
                                          : 'Your pet won the battle!'
                                      : 'Your pet was defeated. Train harder and try again!'
                            }
                            caption={
                                opponent && battleOutcome !== null
                                    ? isVictory
                                        ? `vs ${opponent.name} (Lv.${opponent.level})`
                                        : `Lost to ${opponent.name} (Lv.${opponent.level})`
                                    : undefined
                            }
                        />

                        {battleOutcome !== null && (
                            <>
                                <div className={styles.resultPets}>
                                    <PetStage
                                        pet={fighter ?? null}
                                        tone="sea"
                                        emptyHint=""
                                        paired
                                        mirror
                                        plate={false}
                                        pose={isVictory ? 'victory' : 'defeated'}
                                        className={styles.resultSpot}
                                    />
                                    <PetStage
                                        pet={opponent ?? null}
                                        tone="flame"
                                        emptyHint=""
                                        paired
                                        plate={false}
                                        pose={isVictory ? 'defeated' : 'victory'}
                                        className={styles.resultSpot}
                                    />
                                </div>
                                <RewardRow rewards={rewards} />
                                <div className={clsx(styles.sceneActions, styles.resultKeys)}>
                                    {canReplay ? (
                                        <NeonButton tone="ghost" onClick={onWatchReplay}>
                                            <Icon as={ReplayIcon} glow="none" />
                                            Watch Again
                                        </NeonButton>
                                    ) : null}
                                    {ledger ? (
                                        <LedgerStone
                                            record={ledger}
                                            caption={`${fighterName} vs ${opponentName} · ${isVictory ? 'won' : 'lost'} in ${ledger.rounds} ${ledger.rounds === 1 ? 'round' : 'rounds'}`}
                                            triggerClassName={styles.resultStone}
                                        />
                                    ) : null}
                                    {onNewFight ? (
                                        <NeonButton tone="amber" onClick={onNewFight}>
                                            <Icon as={BattleIcon} glow="none" />
                                            New fight
                                        </NeonButton>
                                    ) : null}
                                    <NeonButton tone="ghost" onClick={onDone}>
                                        <Icon as={HomeIcon} glow="none" />
                                        Leave
                                    </NeonButton>
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {battleOutcome !== null ? (
                    <DialogueRail
                        turns={resultTurns}
                        isLoading={dialogueLoading}
                        attackerName={resultAttackerName}
                        defenderName={resultDefenderName}
                        waiting="The dust settles…"
                        title="Battle Dialogue"
                    />
                ) : null}
            </div>
        </div>
    );
};

export default BattleOverlay;
