import React, { useMemo, useRef } from 'react';
import clsx from 'clsx';
import { getPetAvatar, type Pet, type StrikeLogEntry } from '@shared/core';

import { choreograph } from '@components/game/battle-stage/choreography';
import type { StagePet } from '@components/game/battle-stage/duel-stage';
import { useDuelStage } from '@components/game/battle-stage/useDuelStage';
import StrikePop, { type StrikeCue } from '@components/game/strike-pop';
import { petArtUrl } from '@components/pet/pet-art';
import styles from '../index.module.css';

export type ArenaStrike = StrikeCue & { victim: 'fighter' | 'enemy'; entry: StrikeLogEntry };

/** What the stage needs to draw a pet: who it is, for its painting, and its DNA, for its emoji. */
type ArenaPet = Pick<Pet, 'id' | 'chain' | 'assetKey' | 'dna'>;

const stagePet = (pet: ArenaPet): StagePet => ({
    key: `${pet.chain}-${pet.id}`,
    art: petArtUrl(pet),
    emoji: getPetAvatar(pet.dna),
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
 * `choreograph` and played on the Phaser stage by `useDuelStage` (the wind-up and lunge, the
 * hold on a critical hit, the knockback, the camera, and the sparks). The page keeps the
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
    const arena = useRef<HTMLDivElement>(null);
    const stageHost = useRef<HTMLDivElement>(null);
    const fighterRef = useRef<HTMLSpanElement>(null);
    const enemyRef = useRef<HTMLSpanElement>(null);

    const pets = useMemo(
        () => (fighterPet && enemyPet ? { fighter: stagePet(fighterPet), enemy: stagePet(enemyPet) } : null),
        [fighterPet, enemyPet],
    );
    const staged = useMemo(() => (strike ? { id: strike.id, show: choreograph(strike.entry) } : null), [strike]);
    const { landed, live } = useDuelStage(arena, stageHost, pets, staged, (side) =>
        side === 'fighter' ? fighterRef.current : enemyRef.current,
    );

    const pop = strike && landed === strike.id ? <StrikePop key={strike.id} cue={strike} /> : null;

    return (
        <div ref={arena} className={styles.sceneArena} data-stage={live ? 'live' : undefined}>
            <div className={styles.sceneFighter}>
                <span ref={fighterRef} className={styles.sceneActor}>
                    <span className={clsx(styles.sceneAvatar, styles.isFighter)} aria-hidden>
                        {fighterAvatar}
                    </span>
                </span>
                {strike?.victim === 'fighter' && pop}
                <span className={clsx(styles.sceneLabel, styles.isFighter)}>{fighterName}</span>
            </div>
            {center}
            <div className={styles.sceneFighter}>
                <span ref={enemyRef} className={styles.sceneActor}>
                    <span className={clsx(styles.sceneAvatar, styles.isEnemy)} aria-hidden>
                        {enemyAvatar}
                    </span>
                </span>
                {strike?.victim === 'enemy' && pop}
                <span className={clsx(styles.sceneLabel, styles.isEnemy)}>{opponentName}</span>
            </div>
            <div ref={stageHost} className={clsx(styles.sceneFx, styles.sceneStage)} aria-hidden />
        </div>
    );
};

export default BattleArena;
