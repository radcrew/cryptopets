import clsx from 'clsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import PetArt, { petPictureUrl } from '@components/pet/pet-art';
import { choreographTeam, deliveryOf } from '@components/game/battle-stage/choreography';
import type { StagePet } from '@components/game/battle-stage/stage';
import { useBattleStage } from '@components/game/battle-stage/useBattleStage';
import PulseMoment from '@components/game/pulse-moment';
import ResultBanner from '@components/game/result-banner';
import ResultConfetti from '@components/game/result-confetti';
import RewardRow, { type Reward } from '@components/game/reward-row';
import StrikePop from '@components/game/strike-pop';
import { popLabel, popNumber } from '@components/game/strike-pop/label';
import NeonButton from '@components/ui/neon-button';
import { useBattleSceneFocus } from '@hooks/battle/useBattleSceneFocus';
import { usePaintedFloor } from '@hooks/battle/usePaintedFloor';
import {
    describeStrike,
    eventSpot,
    eventStaging,
    getPetAvatar,
    hasKnownSpecies,
    petVisualTraits,
    usePetSpecies,
    type PetChain,
    type TeamBattleResult,
} from '@shared/core';

import { QUICK_STEP_MS, teamFinishTail } from '../battle/battle-timing';
import duel from '../battle/index.module.css';
import { teamPetArt } from './art';
import { BattleBoard, FightTags, type BoardFighter } from './team-board';
import RoundKey from '@components/ui/round-key';
import styles from './index.module.css';
import Icon, { BattleIcon, MedalIcon, ReplayIcon, SparklesIcon } from '@components/ui/icon';

export type ScenePhase = 'submitting' | 'running' | 'result' | 'failed';

export interface TeamBattleSceneProps {
    phase: ScenePhase;
    /** What is happening while there is no result yet, or why the battle failed. */
    status: string | null;
    /** Both teams as they line up, drawn on the map until the verified result replaces them. */
    lineup: BoardFighter[];
    result: TeamBattleResult | null;
    /** Display name for a fighter, by side (0 attackers) and slot. */
    name: (side: 0 | 1, slot: number) => string;
    /** Whose team is being challenged, for the result line. */
    rivalLabel: string;
    /** Back to the arena for another challenge. */
    onDone: () => void;
    /** Closes the scene while the battle keeps running, or while the wallet is still asked. */
    onHide?: () => void;
    /** Milliseconds per strike: room for each blow's finisher to play out before the next. */
    stepMs?: number;
    /** Waiting on the committed drand round, so the Pulse is shown beating. */
    awaitingPulse?: boolean;
    /** The player defended rather than attacked (a replay from the Ledger), so the result is
     *  told from the defenders' side. */
    defending?: boolean;
    /** The last key's label, for the way back. */
    doneLabel?: string;
}

/** Where the arena painting's floor lies, as fractions of its height (its court's floor runs from
 *  about 0.4 at the back to 0.74 at the front): the battle map laid within it, back edge to front
 *  edge, and the result's rings a little in front of its middle. */
const MAP_FLOOR = { back: 0.42, front: 0.72 };
const RING_FLOOR = 0.64;

const SIDE_NAMES = ['Your squad', 'Rival team'] as const;

/** The chain a fight was fought on, from its signed receipt's domain (`eip155:` ids are EVM). */
const receiptChain = (result: TeamBattleResult): PetChain =>
    result.receipt.domain.chainId.startsWith('eip155:') ? 'evm' : 'solana';

/**
 * The team battle, full screen like the duel's: both teams on the 6×3 map with their HP, the
 * strikes played back one by one with a running battle log, then the verified result.
 *
 * Until the result arrives only your squad is on the map. The defenders' half stays unknown, as
 * it does on the challenge screen, and the verified result is what reveals them.
 *
 * Each strike is staged as the duel's are (`choreographTeam`, `useBattleStage`): once the verified
 * result reveals both teams, the Phaser stage draws every pet over its tile, the striker lunges
 * toward its victim's tile, the victim is knocked back and flashes, the camera shakes, and a pet
 * knocked out flops over and stays down. The map, names and health stay in the page, and the
 * damage pops on the impact. Health, the log and a fighter going out change on that impact too,
 * and the last strike is held long enough for its fall before the result replaces the map.
 *
 * Everything drawn after the fight comes from the verified receipt and its combat log
 * (`useTeamBattleResult`); this component computes nothing about the fight itself. It borrows
 * the duel scene's styles so the two battles share one look.
 */
const TeamBattleScene: React.FC<TeamBattleSceneProps> = ({
    phase,
    status,
    lineup,
    result,
    name,
    rivalLabel,
    onDone,
    onHide,
    stepMs = 900,
    awaitingPulse = false,
    defending = false,
    doneLabel = 'New Challenge',
}) => {
    const frames = useMemo(() => result?.playback.frames ?? [], [result]);
    // Each fighter's species from the roster, on the fight's own chain: the snapshot freezes only
    // its skill (speciesId % 8), and a 3.0 pet's animal is its species id, so the skill would draw
    // the first animal of its body. Until the species arrives a fighter keeps its own painting.
    const fighterIds = useMemo(
        () => [...(result?.playback.fighters.flat().map((f) => f.petId) ?? []), ...lineup.map((f) => String(f.art.id))],
        [lineup, result],
    );
    const species = usePetSpecies(result ? receiptChain(result) : (lineup[0]?.art.chain ?? null), fighterIds);
    const fighterArt = useCallback(
        (fight: TeamBattleResult, f: { petId: string; dna: string | bigint; side: 0 | 1; slot: number }) =>
            teamPetArt(receiptChain(fight), f.petId, f.dna, name(f.side, f.slot), species.get(f.petId)),
        [name, species],
    );
    const [index, setIndex] = useState(0);
    const [playing, setPlaying] = useState(true);
    // One step past the last strike: the time it stays on screen, for the blow, its damage and
    // the fall, before the result replaces the map. A fight with no strikes has nothing to hold.
    const end = frames.length > 0 ? frames.length + 1 : 0;
    const finished = result !== null && index >= end;
    const tail = useMemo(() => teamFinishTail(frames[frames.length - 1]?.strike), [frames]);
    // While the wallet is still asked, Back puts the scene away too: the request cannot be called
    // off from here, but the player need not sit in front of it.
    const hideable = phase === 'running' || phase === 'submitting';
    const dialog = useBattleSceneFocus(
        hideable ? onHide : finished || phase === 'failed' ? onDone : undefined,
        finished,
    );

    useEffect(() => {
        if (!result || !playing || finished) return undefined;
        // A frame that is not a strike (a burn's tick, a heal, a lost turn) stays a shorter while.
        const current = index > 0 ? frames[index - 1]?.strike : undefined;
        const step = current && eventStaging(current.effect) !== 'strike' ? Math.min(stepMs, QUICK_STEP_MS + 100) : stepMs;
        const timer = setTimeout(() => setIndex((i) => i + 1), index < frames.length ? step : tail);
        return () => clearTimeout(timer);
    }, [finished, frames, index, playing, result, stepMs, tail]);

    const shown = Math.min(index, frames.length);
    const frame = shown > 0 ? frames[shown - 1] : undefined;
    const strike = frame?.strike;
    // The pet the strike happened to: the struck enemy, or under layout 5 whichever pet the event
    // reached (a teammate a medic healed, the striker thorns answered, the caster of a fizzle).
    // Memoised on the strike, a stable element of the playback: the staged strike depends on it,
    // and a new object every render would have the stage play the strike again.
    const spot = useMemo(() => (strike ? eventSpot(strike) : null), [strike]);
    // Keyed on the frame's own strike, so a re-render never replays the pop or its sound.
    const cue = useMemo(
        () =>
            strike
                ? {
                      id: shown,
                      damage: popNumber(strike),
                      crit: strike.crit,
                      magic: strike.isMagic,
                      label: popLabel(strike),
                  }
                : null,
        [strike, shown],
    );

    // The pets the stage draws over the map once the result reveals them, keyed by tile as the
    // map's `data-fighter` names them; the strike staged now; and who is out of the fight.
    // Elements rather than refs: the map is remounted when the result shows and again on a
    // replay, and each new map needs a stage of its own.
    const [board, setBoard] = useState<HTMLDivElement | null>(null);
    const [stageHost, setStageHost] = useState<HTMLDivElement | null>(null);
    // The arena painting framed so its court floor lies under the battle map, and under the
    // result's rings.
    const [fightPanel, setFightPanel] = useState<HTMLDivElement | null>(null);
    const [resultPanel, setResultPanel] = useState<HTMLDivElement | null>(null);
    usePaintedFloor(fightPanel, MAP_FLOOR);
    usePaintedFloor(resultPanel, RING_FLOOR);
    const cast = useMemo<StagePet[] | null>(() => {
        if (!result) return null;
        return result.playback.fighters.flat().map((f) => {
            const pet = { ...fighterArt(result, f), rarity: f.rarity };
            return {
                key: `${f.side}-${f.slot}`,
                art: petPictureUrl(pet),
                emoji: getPetAvatar(BigInt(f.dna)),
                team: f.side,
                // No traits until its species is known: the stage then draws its painting rather
                // than a rig dressed as another animal.
                traits: hasKnownSpecies(pet) ? petVisualTraits(pet) : undefined,
            };
        });
    }, [result, fighterArt]);
    const staged = useMemo(
        () =>
            strike
                ? {
                      id: shown,
                      attacker: `${strike.side}-${strike.actor}`,
                      victim: `${spot!.side}-${spot!.slot}`,
                      // The attacker fights its archetype's way, which is its skill.
                      show: choreographTeam(
                          strike,
                          deliveryOf(result?.playback.fighters[strike.side]?.find((f) => f.slot === strike.actor)?.skill),
                      ),
                  }
                : null,
        [strike, shown, spot, result],
    );
    // Read off the strike playing now, not the one landed: the stage times the fall to the blow
    // itself, so it is told as the strike begins.
    const down = useMemo(
        () =>
            new Set(
                result && frame
                    ? result.playback.fighters
                          .flat()
                          .filter((f) => (frame.hp[f.side][f.slot] ?? f.startHp) <= 0)
                          .map((f) => `${f.side}-${f.slot}`)
                    : [],
            ),
        [frame, result],
    );
    // The map lies on the floor in perspective, so the stage stands each pet where the screen
    // shows its picture rather than where the flat layout has it.
    const anchor = useCallback(
        (key: string) => board?.querySelector<HTMLElement>(`[data-fighter="${key}"] [data-spot]`) ?? null,
        [board],
    );
    const { landed, live } = useBattleStage(
        board,
        stageHost,
        cast,
        staged,
        (key) => board?.querySelector<HTMLElement>(`[data-fighter="${key}"] [data-art]`) ?? null,
        { down },
        { anchor },
    );

    // The strikes whose blow has landed, which is what the map's health, its "Out" marks and the
    // log show: they change with the damage number, on the stage's impact, rather than as the
    // striker sets off. Once finished, every strike has.
    const hits = finished ? frames.length : shown > 0 && landed === shown ? shown : Math.max(0, shown - 1);
    const hitFrame = hits > 0 ? frames[hits - 1] : undefined;
    const fighters = useMemo<BoardFighter[]>(() => {
        if (!result) return lineup;
        return result.playback.fighters.flat().map((f) => ({
            side: f.side,
            slot: f.slot,
            x: f.x,
            row: f.row,
            art: fighterArt(result, f),
            name: name(f.side, f.slot),
            startHp: f.startHp,
            hp: hitFrame ? hitFrame.hp[f.side][f.slot] ?? f.startHp : f.startHp,
        }));
    }, [fighterArt, hitFrame, lineup, name, result]);
    const log = frames.slice(0, hits).map((f) => ({
        side: f.strike.side,
        round: f.strike.round,
        text: describeStrike(f.strike, name),
    }));

    // The newest strike stays in view as the log grows.
    const logRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = logRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [hits]);

    const battleLog = (
        <div className={clsx(duel.sceneMechLog, styles.fightLog)}>
            <div className={duel.mechLogTitle}>
                <Icon as={BattleIcon} glow="none" />
                Battle Log
            </div>
            <div className={duel.mechLogBody} ref={logRef} aria-live="polite">
                {log.length === 0 ? (
                    <p className={duel.mechLogWaiting}>The first blow hasn&rsquo;t landed yet…</p>
                ) : (
                    log.map((line, i) => (
                        <React.Fragment key={i}>
                            {line.round !== log[i - 1]?.round && (
                                <p className={styles.logRound}>Round {line.round + 1}</p>
                            )}
                            <p
                                className={clsx(
                                    duel.mechLogEntry,
                                    line.side === 0 ? duel.isFighter : duel.isEnemy,
                                )}
                            >
                                {line.text}
                            </p>
                        </React.Fragment>
                    ))
                )}
            </div>
        </div>
    );

    if (finished && result) {
        const { summary, receipt, playback } = result;
        const won = defending ? !summary.attackerWon : summary.attackerWon;
        const mine = defending ? 1 : 0;
        // The six progressions run attackers then defenders, by slot.
        const ownProgress = receipt.progression.slice(mine === 1 ? 3 : 0, mine === 1 ? 6 : 3);
        const leveledUp = ownProgress.some((p) => p?.leveledUp);
        const ownXp = ownProgress.reduce((sum, p) => sum + (p?.xpAwarded ?? 0), 0);
        const ours = defending ? 'Your team' : 'Your squad';
        const rounds = `${summary.rounds} round${summary.rounds === 1 ? '' : 's'}`;
        const mvp = summary.mvp ? playback.fighters[summary.mvp.side]?.find((f) => f.slot === summary.mvp?.slot) : undefined;
        // Your three as they stand on the floor, your MVP in the middle.
        const squad = playback.fighters[mine] ?? [];
        const others = squad.filter((f) => f !== mvp);
        const standing = mvp && mvp.side === mine ? [others[0], mvp, ...others.slice(1)].filter((f) => f !== undefined) : squad;
        const rewards: Reward[] = [];
        if (mvp) rewards.push({ key: 'mvp', label: `MVP ${name(mvp.side, mvp.slot)}`, gold: mvp.side === mine, art: <Icon as={MedalIcon} glow="none" noGap /> });
        if (ownXp > 0) rewards.push({ key: 'xp', label: `+${ownXp} XP`, art: <Icon as={SparklesIcon} glow="none" noGap /> });
        if (leveledUp) rewards.push({ key: 'level', label: 'Level up!', gold: true, art: <Icon as={MedalIcon} glow="none" noGap /> });
        return (
            <div
                ref={dialog.ref}
                className={clsx(duel.scene, duel.isResult, styles.sceneDialog)}
                role="dialog"
                aria-modal="true"
                aria-label="Team battle"
                tabIndex={-1}
            >
                <div className={duel.sceneLayout}>
                    <div className={duel.sceneMain}>
                        <div ref={setResultPanel} className={clsx(duel.sceneResultContent, duel.resultStage)}>
                            {won && <ResultConfetti />}
                            <ResultBanner
                                won={won}
                                title={won ? 'VICTORY!' : 'DEFEATED'}
                                sub={
                                    won
                                        ? leveledUp
                                            ? `${ours} won in ${rounds}, and a pet leveled up!`
                                            : `${ours} won in ${rounds}.`
                                        : `${ours} fell in ${rounds}. Rearrange it and try again!`
                                }
                                caption={`vs ${rivalLabel}`}
                            />
                            {/* Your three, standing on the arena's floor: cheering after a win, crying
                                after a loss, the MVP with its medal. */}
                            <ul className={styles.resultSquad} aria-label={ours}>
                                {standing.map((f) => {
                                    const isMvp = summary.mvp?.side === f.side && summary.mvp.slot === f.slot;
                                    return (
                                        <li key={f.slot} className={clsx(styles.resultMember, isMvp && styles.resultMvp)}>
                                            <span className={styles.resultRing} aria-hidden data-ground="0.5" />
                                            <span className={styles.resultArt} aria-hidden>
                                                <PetArt
                                                    pet={fighterArt(result, f)}
                                                    whole
                                                    mirror={mine === 0}
                                                    pose={won ? 'victory' : 'defeated'}
                                                />
                                            </span>
                                            <span className={styles.resultName}>
                                                {isMvp && <Icon as={MedalIcon} glow="none" noGap />}
                                                {name(f.side, f.slot)}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                            <RewardRow rewards={rewards} />
                            <div className={clsx(duel.sceneActions, duel.resultKeys)}>
                                <NeonButton
                                    tone="ghost"
                                    onClick={() => {
                                        setIndex(0);
                                        setPlaying(true);
                                    }}
                                >
                                    <Icon as={ReplayIcon} glow="none" />
                                    Watch Again
                                </NeonButton>
                                <NeonButton tone="amber" onClick={onDone}>
                                    <Icon as={BattleIcon} glow="none" />
                                    {doneLabel}
                                </NeonButton>
                            </div>
                        </div>
                    </div>

                    {/* The fight in numbers, then strike by strike, on the board down the side. Each
                        side's rows are headed with its name, so they are told apart in words. */}
                    <aside className={clsx(duel.sceneDialogueRail, styles.resultReport)} aria-label="Battle report">
                        <table className={clsx(styles.table, styles.sceneTable)}>
                            <thead>
                                <tr>
                                    <th>Pet</th>
                                    <th className={styles.num}>Damage</th>
                                    <th className={styles.num}>Knockouts</th>
                                    <th className={styles.num}>XP</th>
                                </tr>
                            </thead>
                            {([mine, mine === 0 ? 1 : 0] as const).map((side) => (
                                <tbody key={side}>
                                    <tr className={clsx(styles.sceneSide, side !== mine && styles.sceneSideRival)}>
                                        <th colSpan={4} scope="rowgroup">
                                            {side === mine ? ours : rivalLabel}
                                        </th>
                                    </tr>
                                    {(playback.fighters[side] ?? []).map((f) => {
                                        const isMvp = summary.mvp?.side === f.side && summary.mvp.slot === f.slot;
                                        const xp = receipt.progression[f.side === 0 ? f.slot : 3 + f.slot]?.xpAwarded ?? 0;
                                        return (
                                            <tr key={`${f.side}-${f.slot}`} className={f.side !== mine ? styles.sceneRowRival : undefined}>
                                                <td>
                                                    <span className={styles.miniArt} aria-hidden>
                                                        <PetArt pet={fighterArt(result, f)} />
                                                    </span>{' '}
                                                    {name(f.side, f.slot)}
                                                    {isMvp && (
                                                        <>
                                                            {' '}
                                                            <Icon as={MedalIcon} glow="none" />
                                                            MVP
                                                        </>
                                                    )}
                                                </td>
                                                <td className={styles.num}>{summary.damage[f.side][f.slot] ?? 0}</td>
                                                <td className={styles.num}>{summary.knockouts[f.side][f.slot] ?? 0}</td>
                                                <td className={styles.num}>+{xp}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            ))}
                        </table>
                        {battleLog}
                    </aside>
                </div>
            </div>
        );
    }

    // Each side's HP as one gauge, the way the duel's HUD plates read.
    const sideHp = ([0, 1] as const).map((side) => {
        const own = fighters.filter((f) => f.side === side);
        const hp = own.reduce((sum, f) => sum + Math.max(0, f.hp), 0);
        const start = own.reduce((sum, f) => sum + f.startHp, 0);
        return { hp, start, pct: start > 0 ? Math.round((hp / start) * 100) : 100 };
    });

    return (
        <div
            ref={dialog.ref}
            className={clsx(duel.scene, styles.sceneDialog)}
            role="dialog"
            aria-modal="true"
            aria-label="Team battle"
            tabIndex={-1}
        >
            <div className={duel.sceneLayout}>
                <div className={clsx(duel.sceneMain, styles.fightMain)}>
                    <div ref={setFightPanel} className={clsx(duel.sceneArenaPanel, styles.fightPanel)}>
                        {/* The title on its plank, with the Back key at its end while the fight
                            can be left, as the fight mockups set it. */}
                        <div className={styles.fightTitle}>
                            <div className={clsx(duel.sceneBanner, styles.fightBanner)}>
                                <Icon as={BattleIcon} glow="none" />
                                Team Battle <Icon as={BattleIcon} glow="none" noGap />
                            </div>
                            {onHide && hideable && <RoundKey icon="back" onClick={onHide} aria-label="Back" />}
                        </div>

                        <div className={styles.sceneHud}>
                            {([0, 1] as const).map((side) => (
                                <div
                                    key={side}
                                    className={clsx(
                                        styles.scenePlate,
                                        side === 1 && styles.scenePlateRival,
                                        !result && side === 1 && styles.scenePlateUnknown,
                                    )}
                                >
                                    <span className={styles.scenePlateName}>
                                        {side === (defending ? 1 : 0) ? (defending ? 'Your team' : SIDE_NAMES[0]) : rivalLabel}
                                    </span>
                                    <span className={styles.scenePlateHp}>
                                        {result
                                            ? `${sideHp[side]!.hp} / ${sideHp[side]!.start} HP`
                                            : side === 0
                                              ? 'Full health'
                                              : 'Hidden'}
                                    </span>
                                    {/* The rival's health is not known until the result reveals
                                        it, so its gauge stays empty rather than full. */}
                                    <span className={styles.scenePlateTrack}>
                                        <span
                                            className={styles.scenePlateFill}
                                            style={{ width: `${!result && side === 1 ? 0 : sideHp[side]!.pct}%` }}
                                        />
                                    </span>
                                </div>
                            ))}
                        </div>

                        <div ref={setBoard} className={styles.sceneBoard} data-stage={live ? 'live' : undefined}>
                            <BattleBoard
                                fighters={fighters}
                                actor={strike ? { side: strike.side, slot: strike.actor } : null}
                                victim={spot}
                                concealedSide={result ? undefined : 1}
                                victimPop={cue && landed === cue.id && <StrikePop key={cue.id} cue={cue} />}
                            />
                            <div ref={setStageHost} className={duel.sceneFx} aria-hidden />
                            {/* Names and health over the stage, which would otherwise cover those of pets standing
                                behind another. */}
                            {live && <FightTags board={board} fighters={fighters} />}
                        </div>

                        {result ? (
                            <div className={styles.sceneControls}>
                                <RoundKey
                                    icon={playing ? 'pause' : 'play'}
                                    className={clsx(styles.fightPlay, !playing && styles.fightPlayPaused)}
                                    onClick={() => setPlaying((p) => !p)}
                                    aria-label={playing ? 'Pause' : 'Play'}
                                />
                                <NeonButton
                                    tone="ghost"
                                    className={styles.fightSkip}
                                    onClick={() => setIndex(end)}
                                >
                                    Skip to result
                                </NeonButton>
                            </div>
                        ) : (
                            <div className={styles.sceneControls}>
                                {awaitingPulse && (
                                    // Its words and its heartbeat; the field's crystal, beating, is its orb.
                                    <div className={styles.fightPulse}>
                                        <PulseMoment />
                                    </div>
                                )}
                                {status && (
                                    <p
                                        className={clsx(
                                            duel.sceneStatus,
                                            phase === 'failed' && styles.sceneFailed,
                                        )}
                                        role="status"
                                    >
                                        {status}
                                    </p>
                                )}
                                {phase === 'failed' && (
                                    <NeonButton size="sm" tone="azure" onClick={onDone}>
                                        Back to the arena
                                    </NeonButton>
                                )}
                            </div>
                        )}
                    </div>
                    {battleLog}
                </div>
            </div>
        </div>
    );
};

export default TeamBattleScene;
