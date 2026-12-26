import React, { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { type DuelPlaybackEntry, eventSpot, getPetAvatar, hasKnownSpecies, petVisualTraits, type Pet } from '@shared/core';

import { choreograph, deliveryOf, type Side } from '@components/game/battle-stage/choreography';
import type { StagePet } from '@components/game/battle-stage/stage';
import { useBattleStage } from '@components/game/battle-stage/useBattleStage';
import StrikePop, { type StrikeCue } from '@components/game/strike-pop';
import { popLabel, popNumber } from '@components/game/strike-pop/label';
import { petPictureUrl } from '@components/pet/pet-art';
import styles from '../index.module.css';

export type ArenaStrike = StrikeCue & { victim: 'fighter' | 'enemy'; entry: DuelPlaybackEntry };

/**
 * The arena's cue for one entry of a duel's log, `id` keying its pop: over the pet it happened
 * to, which under layout 5 is not always the one struck (a heal, thorns, a lost turn), with the
 * damage or health it moved and its word.
 */
export const arenaStrike = (entry: DuelPlaybackEntry, id: number): ArenaStrike => ({
    id,
    victim: eventSpot({ side: entry.attacker === 1 ? 0 : 1, actor: 0, victim: 0, effect: entry.effect }).side === 0 ? 'fighter' : 'enemy',
    damage: popNumber(entry),
    crit: entry.crit,
    magic: entry.isMagic,
    label: popLabel(entry),
    entry,
});

/** What the stage needs to draw a pet: who it is, for its painting, and its DNA, rarity and
 *  species, for its emoji and the traits a rig dresses itself from. */
type ArenaPet = Pick<Pet, 'id' | 'chain' | 'assetKey' | 'dna' | 'rarity' | 'speciesId'>;

/** A pet on the stage, keyed by the side it stands on, the way the arena names its two pets. */
const stagePet = (side: Side, pet: ArenaPet): StagePet => ({
    key: side,
    art: petPictureUrl(pet),
    emoji: getPetAvatar(pet.dna),
    team: side === 'fighter' ? 0 : 1,
    // No traits for a 3.0 pet whose species is not known: the stage then draws its picture rather
    // than dressing a rig as the different animal its DNA alone would name.
    traits: hasKnownSpecies(pet) ? petVisualTraits({ dna: pet.dna, rarity: pet.rarity, speciesId: pet.speciesId, chain: pet.chain }) : undefined,
});

type BattleArenaProps = {
    fighterAvatar: React.ReactNode;
    enemyAvatar: React.ReactNode;
    /** The two pets, for the stage to draw; while either is unknown the page draws them. */
    fighterPet?: ArenaPet | null;
    enemyPet?: ArenaPet | null;
    fighterName: string;
    opponentName: string;
    /** The strike playing now, or null before the first one. */
    strike: ArenaStrike | null;
    /** What stands between the two pets: the clash badge, or the Pulse while it is awaited. */
    center: React.ReactNode;
};

/**
 * The duel itself: the two pets facing off, each strike from the combat log staged by
 * `choreograph` and played on the Phaser stage by `useBattleStage` (the wind-up and lunge, the
 * hold on a critical hit, the knockback, the camera, and the sparks), and at the end the loser
 * lies flat and the winner hops for joy. The page keeps the
 * layout, the names and the damage numbers; each pet's picture stays as the placeholder the
 * stage stands it on, and plays the fight itself wherever the stage cannot start. The damage
 * number and its sound land on the impact rather than as the attacker sets off.
 */
const BattleArena: React.FC<BattleArenaProps> = ({
    fighterAvatar,
    enemyAvatar,
    fighterPet,
    enemyPet,
    fighterName,
    opponentName,
    strike,
    center,
}) => {
    // Elements rather than refs, so a remounted arena starts a stage of its own.
    const [arena, setArena] = useState<HTMLDivElement | null>(null);
    const [stageHost, setStageHost] = useState<HTMLDivElement | null>(null);
    const fighterRef = useRef<HTMLSpanElement>(null);
    const enemyRef = useRef<HTMLSpanElement>(null);

    const cast = useMemo(
        () => (fighterPet && enemyPet ? [stagePet('fighter', fighterPet), stagePet('enemy', enemyPet)] : null),
        [fighterPet, enemyPet],
    );
    const staged = useMemo(() => {
        if (!strike) return null;
        // Each pet fights its archetype's way on every strike: its body is its archetype.
        const styles = {
            fighter: deliveryOf(cast?.[0]?.traits?.body),
            enemy: deliveryOf(cast?.[1]?.traits?.body),
        };
        const show = choreograph(strike.entry, styles);
        return { id: strike.id, attacker: show.attacker, victim: show.victim, show };
    }, [strike, cast]);
    // The fight's ending, read off the log: a pet left with no HP is out, and the other has won.
    const moods = useMemo(() => {
        const down = new Set<Side>();
        if (strike && Number(strike.entry.hp1After) <= 0) down.add('fighter');
        if (strike && Number(strike.entry.hp2After) <= 0) down.add('enemy');
        const cheering = new Set<Side>(down.size === 1 ? [down.has('fighter') ? 'enemy' : 'fighter'] : []);
        return { down, cheering };
    }, [strike]);
    const { landed, live } = useBattleStage(
        arena,
        stageHost,
        cast,
        staged,
        (key) => (key === 'fighter' ? fighterRef.current : enemyRef.current),
        moods,
    );

    const pop = strike && landed === strike.id ? <StrikePop key={strike.id} cue={strike} /> : null;
    // A pet out of the fight, once the blow that put it out has landed. The stage draws its own
    // knockout; these are for the page's pictures, where there is no stage or until it arrives.
    const out = (side: Side) => moods.down.has(side) && strike !== null && landed === strike.id;
    const koTag = <span className={styles.sceneKo} aria-hidden>K.O.</span>;

    return (
        <div ref={setArena} className={styles.sceneArena} data-stage={live ? 'live' : undefined}>
            <div className={styles.sceneFighter}>
                <span ref={fighterRef} className={styles.sceneActor} data-ground>
                    <span className={clsx(styles.sceneAvatar, styles.isFighter, out('fighter') && styles.sceneAvatarOut)} aria-hidden>
                        {fighterAvatar}
                    </span>
                </span>
                {out('fighter') && koTag}
                {strike?.victim === 'fighter' && pop}
                <span className={clsx(styles.sceneLabel, styles.isFighter)}>{fighterName}</span>
            </div>
            {center}
            <div className={styles.sceneFighter}>
                <span ref={enemyRef} className={styles.sceneActor} data-ground>
                    <span className={clsx(styles.sceneAvatar, styles.isEnemy, out('enemy') && styles.sceneAvatarOut)} aria-hidden>
                        {enemyAvatar}
                    </span>
                </span>
                {out('enemy') && koTag}
                {strike?.victim === 'enemy' && pop}
                <span className={clsx(styles.sceneLabel, styles.isEnemy)}>{opponentName}</span>
            </div>
            <div ref={setStageHost} className={clsx(styles.sceneFx, styles.sceneStage)} aria-hidden />
        </div>
    );
};

export default BattleArena;
