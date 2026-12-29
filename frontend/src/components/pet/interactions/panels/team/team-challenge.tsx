import clsx from 'clsx';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { AuthActionButton } from '@components/common';
import InfoTooltip from '@components/ui/info-tooltip';
import { useParty } from '@contexts/party';
import { useTeamBattlePanel } from '@hooks/team/useTeamBattlePanel';
import { useDragScroll } from '@hooks/useDragScroll';
import { useErrorAlert } from '@hooks/useErrorAlert';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import {
    describeBattleStage,
    shortAddress,
    SQUAD_SIZE,
    type Tactic,
    type TeamOpponent,
    useChainCapabilities,
    usePetEquipmentForPets,
    usePetNames,
} from '@shared/core';

import { describeBattleFailure, RECORD_UNCHECKED, signingLine } from '../battle/battle-words';
import duel from '../battle/index.module.css';
import { type ArtPet, teamPetArt } from './art';
import { tacticShort } from './tactics';
import TeamBattleScene, { type ScenePhase } from './team-battle-scene';
import { type BoardFighter, ZoneGrid } from './team-board';
import TeamLineup, { type LineupPet, ORDINALS } from './team-lineup';
import TeamPetGrid from './team-pet-grid';
import SideSwitch from '@components/ui/side-switch';
import Icon, { DiceIcon, ShieldIcon } from '@components/ui/icon';
import RoundKey from '@components/ui/round-key';
import styles from './index.module.css';
import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import TeamPetDetails, { type PetSelection } from './team-pet-details';

const teamLabel = (o: TeamOpponent) => `${shortAddress(o.defenderOwner)}'s team`;
/** A team's level band is who it takes on, not how strong it is, so it is said that way. */
const bandLabel = (o: TeamOpponent) => `Takes challengers Lv ${o.minLevel}–${o.maxLevel}`;

const PHONE_SIDES = [
    { id: 'squad', label: 'Your squad' },
    { id: 'field', label: 'Field' },
    { id: 'rival', label: 'Rival team' },
] as const;

/**
 * The team challenge screen, a view over `useTeamBattlePanel`, laid out like the duel's: your
 * squad on the left, the rival team on the right, and between them the order your squad acts in.
 * Each side is a lineup beside its zone, and the two zones face each other across the centre the
 * way they meet on the battle map.
 *
 * The rival side stays unknown. A defender's pets, tiles and tactics are not served before the
 * battle (they are what an attacker would counter-build from), so the screen shows only the
 * team's owner and level band, and the battle scene reveals the defenders with the result.
 */
const TeamChallenge: React.FC<{
    /** Told whether a team battle is being signed or fought, so the page can lock what would
     *  drop it (its tabs and the arena's mode switch). */
    onBusyChange?: (busy: boolean) => void;
}> = ({ onBusyChange }) => {
    const panel = useTeamBattlePanel();
    // A running battle reports its own failure on the battle scene; anything else is an alert.
    useErrorAlert(panel.inBattle ? null : panel.error, 'team-challenge');
    const { activeKind } = useChainCapabilities();
    const { openSummon } = useParty();
    const { moving, inFlight } = panel;
    const teamsRef = useDragScroll<HTMLDivElement>();

    useEffect(() => {
        onBusyChange?.(inFlight);
    }, [inFlight, onBusyChange]);
    // Leaving the page mid-battle does not leave the page's controls locked behind it.
    useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

    const ownPet = useCallback((petId: string) => panel.pets.find((p) => p.id === petId), [panel.pets]);
    const petName = useCallback((petId: string) => ownPet(petId)?.name ?? `Pet #${petId}`, [ownPet]);
    const ownArt = (petId: string): ArtPet =>
        ownPet(petId) ?? teamPetArt(activeKind === 'solana' ? 'solana' : 'evm', petId, 0n, petName(petId));
    const opponent = panel.opponent;

    // What each squad pet wears, for its tile and its details card.
    const squadIds = useMemo(() => panel.squad.map((m) => m.petId), [panel.squad]);
    const { byPet: gearByPet } = usePetEquipmentForPets({ chain: activeKind === 'evm' || activeKind === 'solana' ? activeKind : null, petIds: squadIds });
    const gearOf = (petId: string) => gearByPet.get(petId) ?? [];

    // The squad pet whose details card is open, from a tap on the battlefield.
    const [detailsFor, setDetailsFor] = useState<string | null>(null);

    // The defenders are named only once the verified result has revealed who they were.
    const rivalIds = useMemo(
        () => (panel.result?.playback.fighters[1] ?? []).map((f) => f.petId),
        [panel.result],
    );
    const rivalNames = usePetNames(activeKind === 'evm' || activeKind === 'solana' ? activeKind : null, rivalIds);
    const fighterName = useCallback(
        (side: 0 | 1, slot: number) => {
            const petId = panel.result?.playback.fighters[side][slot]?.petId ?? (side === 0 ? panel.squad[slot]?.petId : undefined);
            if (!petId) return side === 0 ? `Your pet ${slot + 1}` : `Rival ${slot + 1}`;
            return side === 0 ? petName(petId) : (rivalNames.get(petId) ?? `Pet #${petId}`);
        },
        [panel.result, panel.squad, petName, rivalNames],
    );

    const orderOf = (slot: number) => {
        const i = panel.turnOrder.indexOf(slot);
        return i >= 0 ? i : undefined;
    };
    // A zone tile says when its pet acts and how, so the order and tactics read at a glance.
    const tileSub = (slot: number, tactic: Tactic) => {
        const order = orderOf(slot);
        return order !== undefined ? `${ORDINALS[order]} · ${tacticShort(tactic)}` : tacticShort(tactic);
    };

    const details = ((): PetSelection | null => {
        const member = panel.squad.find((m) => m.petId === detailsFor);
        const pet = detailsFor ? ownPet(detailsFor) : undefined;
        if (!member || !pet) return null;
        const slot = panel.squad.indexOf(member);
        const order = orderOf(slot);
        return {
            petId: pet.id,
            side: 0,
            pet: { art: pet, name: pet.name, level: pet.level, rarity: pet.rarity, dna: pet.dna, speciesId: pet.speciesId, readyAt: pet.readyAt },
            col: member.col,
            row: member.row,
            tactic: member.tactic,
            facts: order !== undefined ? [`Acts ${ORDINALS[order]}`] : [],
        };
    })();

    const ownLineup: LineupPet[] = panel.squad.map((m, slot) => {
        const pet = ownPet(m.petId);
        return {
            petId: m.petId,
            art: ownArt(m.petId),
            name: petName(m.petId),
            level: pet?.level ?? 1,
            rarity: pet?.rarity ?? 1,
            dna: pet?.dna ?? 0n,
            speciesId: pet?.speciesId,
            tactic: m.tactic,
            order: orderOf(slot),
        };
    });

    // Too few pets for a squad at all: no amount of choosing fixes that, so it is said first,
    // with the way to get another.
    const tooFewPets = !panel.petsLoading && panel.pets.length < SQUAD_SIZE;
    // A battle put away while it runs (or while the wallet is asked), and the way back to it: said
    // where the hint is, its key where the fight's key stands. A plank above the arena for it
    // pushed the whole arena down the page.
    const putAway = panel.inBattle && !panel.sceneOpen;
    const awayLine =
        panel.phase === 'submitting'
            ? panel.sessionActive
                ? 'Your challenge is still being signed.'
                : 'Your challenge is still waiting for your wallet.'
            : inFlight
              ? 'Your team battle is still running.'
              : 'Your team battle has finished.';
    const awayKey = panel.phase === 'submitting' ? 'Show it' : inFlight ? 'Watch it' : 'See the result';
    // Why the battle cannot start yet, or that it can.
    const hint = putAway
        ? awayLine
        : inFlight
        ? 'Your team battle is under way.'
        : panel.petsLoading
        ? 'Loading your pets…'
        : tooFewPets
        ? `A team battle needs three pets, and you have ${panel.pets.length === 0 ? 'none' : panel.pets.length}.`
        : !panel.signedIn
          ? 'Sign in to challenge a team.'
          : !opponent
          ? 'Choose a team to challenge.'
          : !opponent.ready
            ? 'This team is resting. Choose another.'
            : panel.squad.length < SQUAD_SIZE
              ? `Add ${SQUAD_SIZE - panel.squad.length} more pet${SQUAD_SIZE - panel.squad.length === 1 ? '' : 's'} to your squad.`
              : !panel.levelInBand
                ? `This team takes challengers from level ${opponent.minLevel} to ${opponent.maxLevel}, and your squad counts as level ${panel.squadLevel}.`
                : !panel.squadReady
                  ? 'One of your pets is still resting.'
                  : 'Ready to fight.';
    const blocked = !putAway && hint !== 'Ready to fight.';

    const opponentEmpty = !panel.signedIn
        ? 'Sign in to see teams'
        : panel.opponentsLoading
        ? 'Finding teams…'
        : panel.opponents.length === 0
          ? 'No teams are open right now'
          : 'Choose a team';

    // Your squad as it lines up; the defenders' half of the map stays unknown until the result.
    const lineup: BoardFighter[] = panel.squad.map((m, slot) => ({
        side: 0,
        slot,
        x: m.col,
        row: m.row,
        art: ownArt(m.petId),
        name: petName(m.petId),
        hp: 1,
        startHp: 1,
        note: tacticShort(m.tactic),
    }));
    // The same words the duel uses for the same moments (`battle-words`, `describeBattleStage`).
    const status =
        panel.phase === 'submitting'
            ? signingLine(Boolean(panel.sessionActive))
            : panel.phase === 'failed'
              ? panel.resultUnverified
                  ? RECORD_UNCHECKED
                  : describeBattleFailure(panel.battleState, panel.failureReason)
              : panel.phase === 'running'
                ? describeBattleStage(panel.battleState ?? 'accepted')
                : null;

    return (
        <>
            <div className={clsx('interface', duel.battleSetup, styles.teamSetup)}>
                {/* A phone shows one part at a time: your squad's sign, the battlefield, or the rival's
                    sign, with the pets tray's matching half and the keys always under it. */}
                <SideSwitch name="team-arena-side" label="Arena view" options={PHONE_SIDES} />
                <div className={styles.teamArena}>
                    {/* Your squad's sign: who fights, in what order, and how each picks a target. */}
                    <section className={clsx(duel.sign, styles.teamSign, styles.squadSide)} aria-label="Your squad">
                        <b className={duel.signTitle}>Your Squad</b>
                        <TeamLineup
                            label="Your squad"
                            slots={SQUAD_SIZE}
                            pets={ownLineup}
                            selectedPetId={moving}
                            onSelect={inFlight ? undefined : panel.selectPet}
                            onTacticChange={inFlight ? undefined : panel.setTactic}
                        />
                    </section>

                    {/* The battlefield: the 6×3 battle map laid on the arena's floor, your zone on the
                        left and the rival's on the right, front lines meeting at the centre, the pets
                        standing on their tiles. The rival's stay unknown until the battle. */}
                    <div className={styles.field}>
                        <div className={clsx(duel.vsMark, styles.fieldVs)}>VS</div>
                        <div className={styles.fieldStage}>
                            <div className={styles.fieldPlane}>
                                <ZoneGrid
                                    label="Your zone"
                                    side={0}
                                    standing
                                    members={panel.squad.map((m, slot) => ({
                                        petId: m.petId,
                                        col: m.col,
                                        row: m.row,
                                        art: ownArt(m.petId),
                                        label: petName(m.petId),
                                        sub: tileSub(slot, m.tactic),
                                        gear: gearOf(m.petId).map((worn) => worn.item),
                                    }))}
                                    selectedPetId={moving}
                                    // A tap opens the pet's card; a drag still moves it, and the
                                    // card's Move key picks it up for a tap on an empty tile.
                                    onPetClick={inFlight ? undefined : (petId) => (moving ? panel.selectPet(petId) : setDetailsFor(petId))}
                                    onEmptyClick={moving && !inFlight ? panel.placeMoving : undefined}
                                    onDropPet={inFlight ? undefined : panel.placePet}
                                />
                                <span className={styles.fieldLine} aria-hidden />
                                <ZoneGrid
                                    label={opponent ? 'Rival zone, hidden until the battle' : 'Rival zone, no team chosen'}
                                    side={1}
                                    members={[]}
                                    concealed
                                />
                            </div>
                        </div>
                    </div>

                    {/* The fight's keys: under the battlefield's centre, or under your squad's sign on a
                        short window, where the field needs the height. */}
                    <div className={styles.arenaKeys}>
                        <div className={styles.fieldKeys}>
                            {putAway ? (
                                <NeonButton tone="amber" className={duel.startKey} onClick={panel.showScene}>
                                    {awayKey}
                                </NeonButton>
                            ) : (
                                <AuthActionButton
                                    tone="amber"
                                    className={duel.startKey}
                                    onClick={() => void panel.start()}
                                    disabled={!panel.canStart}
                                >
                                    Start Team Battle
                                </AuthActionButton>
                            )}
                            <NeonButton tone="ghost" size="sm" onClick={panel.cancel} disabled={inFlight}>
                                Clear
                            </NeonButton>
                        </div>
                        <p className={clsx(styles.startHint, blocked && styles.startHintBlocked)} role="status">
                            {hint}
                        </p>
                        {tooFewPets && !inFlight && (
                            <NeonButton tone="amber" size="sm" onClick={() => openSummon()}>
                                Summon a pet
                            </NeonButton>
                        )}
                    </div>

                    {/* The rival's sign: whose team and which levels it takes, never which pets. */}
                    <section className={clsx(duel.sign, styles.teamSign, styles.rivalSide)} aria-label="Rival team">
                        <b className={duel.signTitle}>Rival Team</b>
                        {opponent ? (
                            <>
                                <span className={duel.signName}>
                                    {teamLabel(opponent)}
                                    <small>
                                        {bandLabel(opponent)}
                                        {opponent.ready ? '' : ' · resting'}
                                    </small>
                                </span>
                                <TeamLineup label="Rival team" slots={SQUAD_SIZE} pets={[]} concealed />
                            </>
                        ) : (
                            <span className={duel.signHint}>{opponentEmpty}</span>
                        )}
                    </section>
                </div>

                {/* Your pets and the open teams, in the pets tray above the dock: the same place on
                    every screen. Not while the battle's scene is open: the tray's slot stands above
                    the page, so it would float over the scene's log and keys. */}
                {!panel.sceneOpen && (
                <PetTray label="Your pets and rival teams">
                    <TrayList
                        className={styles.trayPets}
                        title={
                            <>
                                Your pets · <strong className={styles.squadCount}>{panel.squad.length}/{SQUAD_SIZE}</strong>
                            </>
                        }
                        actions={
                            <>
                                {panel.squadLevel !== null && (
                                    <span className={styles.squadLevel}>Counts as level {panel.squadLevel}</span>
                                )}
                                <InfoTooltip subject="Building your squad">
                                    Pick three pets from your list below. Select one of yours, then tap an empty tile
                                    to move it, or drag it to any tile; dropped on another pet, the two swap. Melee pets
                                    can only reach the enemy front line, the column nearest the centre. A squad counts
                                    as its highest-level pet against a team&apos;s level range.
                                </InfoTooltip>
                            </>
                        }
                    >
                        <TeamPetGrid
                            label="Your pets"
                            pets={panel.pets}
                            loading={panel.petsLoading}
                            selected={panel.squad.map((m) => m.petId)}
                            max={SQUAD_SIZE}
                            blockResting
                            disabled={inFlight}
                            onToggle={(petId) =>
                                panel.squad.some((m) => m.petId === petId) ? panel.removePet(petId) : panel.addPet(petId)
                            }
                        />
                    </TrayList>
                    <TrayList
                        className={styles.trayRival}
                        title="Pick a rival team"
                        actions={
                            <span className={duel.rosterKeys}>
                                {/* Disabled with its reason when no ready team takes this squad,
                                    rather than doing nothing when pressed. */}
                                <NeonButton
                                    tone="ghost"
                                    size="xs"
                                    onClick={panel.chooseRandomOpponent}
                                    disabled={inFlight || panel.randomBlocked !== null}
                                    title={panel.randomBlocked ?? "Pick a random ready team your squad's level qualifies for"}
                                >
                                    <Icon as={DiceIcon} glow="none" />
                                    Random
                                </NeonButton>
                                <RoundKey
                                    icon="refresh"
                                    size="sm"
                                    className={clsx(duel.refreshKey, panel.opponentsFetching && duel.refreshBusy)}
                                    onClick={panel.refreshOpponents}
                                    disabled={!panel.signedIn || panel.opponentsFetching}
                                    aria-busy={panel.opponentsFetching}
                                    aria-label="Refresh the teams"
                                />
                            </span>
                        }
                    >
                        {/* Every open team as a crest card to pick, in one sliding row like every list
                            in the tray: whose it is and the levels it takes. */}
                        {panel.opponents.length > 0 ? (
                            <div ref={teamsRef} className={styles.teamCards} role="radiogroup" aria-label="Choose a team to challenge">
                                {panel.opponents.map((o) => {
                                    const chosen = opponent?.planHash === o.planHash;
                                    return (
                                        <button
                                            key={o.planHash}
                                            type="button"
                                            role="radio"
                                            aria-checked={chosen}
                                            className={clsx(
                                                styles.teamCard,
                                                chosen && styles.teamCardChosen,
                                                !o.ready && styles.teamCardResting,
                                            )}
                                            disabled={inFlight || !o.ready}
                                            onClick={() => panel.chooseOpponent(o)}
                                        >
                                            <span className={styles.teamCardCrest} aria-hidden>
                                                <Icon as={ShieldIcon} glow="none" noGap />
                                            </span>
                                            <span className={styles.teamCardName}>{teamLabel(o)}</span>
                                            <span className={styles.teamCardLevels}>
                                                {bandLabel(o)}
                                                {o.ready ? '' : ' · resting'}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className={styles.trayEmpty}>{opponentEmpty}</p>
                        )}
                    </TrayList>
                </PetTray>
                )}
            </div>

            {panel.sceneOpen && (
                <TeamBattleScene
                    key={panel.battleId ?? 'pending'}
                    phase={panel.phase as ScenePhase}
                    status={status}
                    lineup={lineup}
                    result={panel.phase === 'result' ? panel.result : null}
                    name={fighterName}
                    rivalLabel={opponent ? teamLabel(opponent) : 'the rival team'}
                    onDone={panel.reset}
                    onHide={panel.hideScene}
                    awaitingPulse={
                        panel.phase === 'running' &&
                        (panel.battleState === 'accepted' || panel.battleState === 'committed')
                    }
                />
            )}

            {details && (
                <NeonModal isOpen onRequestClose={() => setDetailsFor(null)} title={details.pet.name} className={styles.cardDialog} contentClassName={styles.cardBody}>
                    <TeamPetDetails
                        className={styles.cardDetails}
                        selection={details}
                        gear={gearOf(details.petId)}
                        onTacticChange={inFlight ? undefined : (tactic) => panel.setTactic(details.petId, tactic)}
                    />
                    <span className={styles.cardKeys}>
                        <NeonButton
                            tone="ghost"
                            size="sm"
                            disabled={inFlight}
                            onClick={() => {
                                // Picked up: the next tap on an empty tile puts it there.
                                if (moving !== details.petId) panel.selectPet(details.petId);
                                setDetailsFor(null);
                            }}
                        >
                            Move
                        </NeonButton>
                        <NeonButton tone="amber" size="sm" onClick={() => setDetailsFor(null)}>
                            Done
                        </NeonButton>
                    </span>
                </NeonModal>
            )}
        </>
    );
};

export default TeamChallenge;
