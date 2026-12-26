import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import {
    battleStats,
    describeMechanicalLogEntry,
    extract,
    useAuth,
    useLiveBattleAnimation,
    usePetNames,
    usePetSpecies,
    useSpousePet,
    useTeamBattleResult,
    useVerifiedBattleReceipt,
    type LedgerStoneSummary,
    type StrikeLogEntry,
} from '@shared/core';

import FieldCrystal from '@components/game/field-crystal';
import ResultStamp from '@components/game/result-stamp';
import { strikeLabel } from '@components/game/strike-pop/label';
import PetArt from '@components/pet/pet-art';
import { duelTiming } from '@components/pet/interactions/panels/battle/battle-timing';
import duel from '@components/pet/interactions/panels/battle/index.module.css';
import BattleArena, { type ArenaStrike } from '@components/pet/interactions/panels/battle/parts/battle-arena';
import { FIGHT_FLOOR, FighterPlate, MechanicalLog } from '@components/pet/interactions/panels/battle/parts/battle-overlay';
import TeamBattleScene from '@components/pet/interactions/panels/team/team-battle-scene';
import Icon, { BattleIcon, ReplayIcon, ScrollIcon } from '@components/ui/icon';
import NeonButton from '@components/ui/neon-button';
import RoundKey from '@components/ui/round-key';
import { usePaintedFloor } from '@hooks/battle/usePaintedFloor';
import { useDialogFocus } from '@hooks/useDialogFocus';
import styles from './index.module.css';

type ReplayProps = {
    stone: LedgerStoneSummary;
    /** The player's own pets' names; a receipt carries no names. */
    names: ReadonlyMap<string, string>;
    onClose: () => void;
};

/** A pet's name when nothing better is known: the one fallback the Ledger uses everywhere. */
const unnamed = (petId: string | undefined) => `Pet #${petId ?? ''}`;

/** A duel's strike told from the other side: the log's pet 1 becomes pet 2 and the reverse. */
const turnAround = (entry: StrikeLogEntry): StrikeLogEntry => ({
    ...entry,
    attacker: entry.attacker === 1 ? 2 : 1,
    hp1After: entry.hp2After,
    hp2After: entry.hp1After,
});

/**
 * The receipt or its log never arrived: a request that failed, as opposed to one that answered
 * with something that does not hold. The API client's errors carry this mark; a check that
 * failed, or a log or bundle that hashes to something else, is a plain error.
 */
const notLoaded = (error: unknown) => (error as { isAxiosError?: unknown } | null)?.isAxiosError === true;

/** Said when the replay could not be fetched, which says nothing about the stone itself. */
const NOT_LOADED = 'This replay could not be loaded. Check your connection and try again.';

/** What the replay says while there is no fight to show. */
const Waiting: React.FC<{ text: string; onClose: () => void }> = ({ text, onClose }) => {
    const dialog = useRef<HTMLDivElement>(null);
    useDialogFocus(dialog);
    return (
        <div ref={dialog} className={clsx(duel.scene, styles.replayWait)} role="dialog" aria-modal="true" aria-label="Battle replay">
            <RoundKey icon="close" className={duel.sceneBack} onClick={onClose} aria-label="Close the replay" />
            <p role="status">{text}</p>
        </div>
    );
};

/**
 * A past duel, played again from its stone. The fight is this browser's own re-run of the
 * signed receipt (`useVerifiedBattleReceipt`), shown only when every check passes, so what
 * plays is what the receipt commits to and nothing else. The player's pet stands on the left
 * whichever side it fought on, and the result stamped at the end is read off that same fight,
 * never off the list's unchecked summary.
 */
const DuelReplay: React.FC<ReplayProps> = ({ stone, names, onClose }) => {
    const verified = useVerifiedBattleReceipt(stone.battleId);
    const outcome = verified.data?.outcome ?? null;
    const receipt = verified.data?.receipt;
    const mine = stone.mine[0];
    const theirs = stone.theirs[0];
    const attacked = !receipt || String(receipt.snapshot.attacker.petId) === mine?.petId;
    // The receipt freezes each pet's skill but not its species, and a 3.0 pet's animal is its
    // species id, so both are read from the roster rather than guessed from the skill.
    const ids = useMemo(() => [mine?.petId ?? '', theirs?.petId ?? ''], [mine?.petId, theirs?.petId]);
    const species = usePetSpecies(stone.chain, ids);

    const log = useMemo(
        () => (outcome ? (attacked ? outcome.log : outcome.log.map(turnAround)) : null),
        [outcome, attacked],
    );
    const [startMine, startTheirs] = outcome
        ? attacked
            ? [outcome.startHp1, outcome.startHp2]
            : [outcome.startHp2, outcome.startHp1]
        : [null, null];
    // Timed like the live fight: health and the log move on each blow's impact, and the stamp
    // waits for the killing blow, the fall and the winner's cheer.
    const timing = useMemo(() => duelTiming(log), [log]);
    const animation = useLiveBattleAnimation(log, startMine, startTheirs, Boolean(log), timing);

    // The rival is named by the same lookup its stone used (cached per pet), so a pet keeps one
    // name between the stone and its replay. The lookup is JWT-gated, so signed out it stays an id.
    const { isAuthenticated } = useAuth();
    const { name: rivalLookup } = useSpousePet(stone.chain, theirs?.petId ?? '', { skip: !isAuthenticated });
    const mineName = (mine && names.get(mine.petId)) ?? unnamed(mine?.petId);
    const theirName = rivalLookup ?? unnamed(theirs?.petId);
    const last = animation.strike ?? undefined;
    const count = animation.strikeCount;
    const strike = useMemo<ArenaStrike | null>(
        () =>
            last
                ? {
                      id: count,
                      victim: last.attacker === 1 ? 'enemy' : 'fighter',
                      damage: last.damage.toString(),
                      crit: last.crit,
                      magic: last.isMagic,
                      label: strikeLabel(last),
                      entry: last,
                  }
                : null,
        [last, count],
    );

    const dialog = useRef<HTMLDivElement>(null);
    useDialogFocus(dialog);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeRef.current();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // The arena painting framed as the live fight frames it, its court's floor under the pets.
    // Left covering the panel from its foot, a wide window stood them on the court's front wall.
    const [panel, setPanel] = useState<HTMLDivElement | null>(null);
    usePaintedFloor(panel, FIGHT_FLOOR);

    if (verified.isLoading) return <Waiting text="Replaying the fight from its stone…" onClose={onClose} />;
    if (notLoaded(verified.error)) return <Waiting text={NOT_LOADED} onClose={onClose} />;
    if (!outcome || !receipt || !mine || !theirs) {
        return <Waiting text="This fight cannot be replayed: its stone did not hold." onClose={onClose} />;
    }

    // Whether the player's pet won, from the fight just verified: the receipt's own verdict,
    // which the replay reproduces, turned to the player's side.
    const won = attacked === outcome.result.firstWins;
    // Its species from the roster: until it arrives (or signed out) the pet is drawn from its own
    // picture, never as the first animal of its skill's body, which the skill alone would name.
    const pet = (p: typeof mine) => ({
        id: p.petId,
        chain: stone.chain,
        dna: BigInt(p.dna),
        rarity: p.rarity,
        speciesId: species.get(p.petId),
    });
    const art = (p: typeof mine, name: string, mirror = false) => <PetArt pet={{ ...pet(p), name }} mirror={mirror} />;
    // The stats the fight started from. A layout 4 snapshot (a 3.0 pet) carries its trained
    // points and Bond, and its stats follow the Attributes 2.0 rules; an older one used extract.
    const attrs = (p: typeof mine) => {
        const frozen = String(receipt.snapshot.attacker.petId) === p.petId ? receipt.snapshot.attacker : receipt.snapshot.defender;
        return frozen.trained
            ? battleStats({ chain: 'evm', dna: p.dna, rarity: p.rarity, level: p.level, trained: frozen.trained, bond: frozen.bond })
            : extract(BigInt(p.dna), p.rarity, p.level);
    };
    const lines = animation.history.map((entry) => ({
        text: describeMechanicalLogEntry(entry, mineName, theirName),
        isFighter: entry.attacker === 1,
    }));

    return (
        <div ref={dialog} className={duel.scene} role="dialog" aria-modal="true" aria-label="Battle replay">
            <div className={duel.sceneLayout}>
                <div className={duel.sceneMain}>
                    <div ref={setPanel} className={duel.sceneArenaPanel}>
                        <div className={duel.hud}>
                            <FighterPlate side="isFighter" name={mineName} hp={animation.hp1Percent} attrs={attrs(mine)} />
                            <div className={duel.duelTitle}>
                                <div className={clsx(duel.sceneBanner, duel.duelBanner)}>
                                    <Icon as={ScrollIcon} glow="none" />
                                    Stone #{stone.sequence.toLocaleString()} · Replay
                                </div>
                                <RoundKey icon="close" onClick={onClose} aria-label="Close the replay" />
                            </div>
                            <FighterPlate side="isEnemy" name={theirName} hp={animation.hp2Percent} attrs={attrs(theirs)} />
                        </div>
                        <BattleArena
                            fighterAvatar={art(mine, mineName, true)}
                            enemyAvatar={art(theirs, theirName)}
                            fighterPet={pet(mine)}
                            enemyPet={pet(theirs)}
                            fighterName={mineName}
                            opponentName={theirName}
                            strike={strike}
                            center={<FieldCrystal className={duel.duelCrystal} />}
                        />
                        <div className={styles.replayEnd} aria-live="polite">
                            {animation.done && (
                                <>
                                    <ResultStamp won={won} className={styles.replayStamp}>
                                        {won ? 'VICTORY!' : 'DEFEATED'}
                                    </ResultStamp>
                                    <NeonButton tone="ghost" onClick={animation.replay}>
                                        <Icon as={ReplayIcon} glow="none" />
                                        Watch Again
                                    </NeonButton>
                                    <NeonButton tone="amber" onClick={onClose}>
                                        <Icon as={BattleIcon} glow="none" />
                                        Back to the stones
                                    </NeonButton>
                                </>
                            )}
                        </div>
                    </div>
                    <MechanicalLog lines={lines} />
                </div>
            </div>
        </div>
    );
};

/**
 * A past team battle, played again from its stone on the team map. Its combat log is checked
 * against the signed receipt's hash before anything plays (`useTeamBattleResult`), and the
 * result is told from the player's side, attacker or defender.
 */
const TeamReplay: React.FC<ReplayProps> = ({ stone, names, onClose }) => {
    const team = useTeamBattleResult(stone.battleId, true);
    // The other side's pets are named by the same lookup the team challenge uses; yours come from
    // your collection. Every rival used to read as its id.
    const theirIds = stone.theirs.map((pet) => pet.petId);
    const theirNames = usePetNames(stone.chain, theirIds);
    if (team.isLoading) return <Waiting text="Replaying the fight from its stone…" onClose={onClose} />;
    if (notLoaded(team.error)) return <Waiting text={NOT_LOADED} onClose={onClose} />;
    if (!team.data) return <Waiting text="This fight cannot be replayed: its log did not match its stone." onClose={onClose} />;
    const { playback } = team.data;
    const attacked = playback.fighters[0].some((f) => f.petId === stone.mine[0]?.petId);
    const name = (side: 0 | 1, slot: number) => {
        const id = playback.fighters[side][slot]?.petId ?? '';
        return names.get(id) ?? theirNames.get(id) ?? unnamed(id);
    };
    return (
        <TeamBattleScene
            phase="running"
            status={null}
            lineup={[]}
            result={team.data}
            name={name}
            rivalLabel="Their squad"
            defending={!attacked}
            onHide={onClose}
            onDone={onClose}
            doneLabel="Back to the stones"
        />
    );
};

/**
 * A battle from the Ledger, played again in full: the same show as a live fight, from the
 * stone's own receipt. Over the whole page, so nothing on the Ledger can sit above it.
 */
const LedgerReplay: React.FC<ReplayProps> = (props) =>
    createPortal(props.stone.kind === 'duel' ? <DuelReplay {...props} /> : <TeamReplay {...props} />, document.body);

export default LedgerReplay;
