import React, { useMemo, useRef } from 'react';
import clsx from 'clsx';
import type { StrikeLogEntry } from '@shared/core';

import { choreograph } from '@components/game/battle-stage/choreography';
import { useStrikeShow } from '@components/game/battle-stage/useStrikeShow';
import StrikePop, { type StrikeCue } from '@components/game/strike-pop';
import styles from '../index.module.css';

export type ArenaStrike = StrikeCue & { victim: 'fighter' | 'enemy'; entry: StrikeLogEntry };

type BattleArenaProps = {
    fighterAvatar: React.ReactNode;
    enemyAvatar: React.ReactNode;
    fighterName: string;
    opponentName: string;
    /** The strike playing now, or null before the first one. */
    strike: ArenaStrike | null;
    /** What stands between the two pets: the clash badge, or the Pulse while it is awaited. */
    center: React.ReactNode;
};

/**
 * The duel itself: the two pets facing off, each strike from the combat log staged by
 * `choreograph` and played by `useStrikeShow` (the lunge, the hold on a critical hit, the
 * recoil, the camera, and the PixiJS effects). The damage number and its sound land on the
 * impact rather than as the attacker sets off.
 */
const BattleArena: React.FC<BattleArenaProps> = ({ fighterAvatar, enemyAvatar, fighterName, opponentName, strike, center }) => {
    const arena = useRef<HTMLDivElement>(null);
    const fxHost = useRef<HTMLDivElement>(null);
    const fighterRef = useRef<HTMLSpanElement>(null);
    const enemyRef = useRef<HTMLSpanElement>(null);

    const show = useMemo(() => (strike ? choreograph(strike.entry) : null), [strike]);
    const staged = useMemo(() => (strike && show ? { id: strike.id, show } : null), [strike, show]);
    const landed = useStrikeShow(arena, fxHost, staged, (who) => {
        const side = who === 'attacker' ? show?.attacker : show?.victim;
        return side === 'fighter' ? fighterRef.current : enemyRef.current;
    });

    const pop = strike && landed === strike.id ? <StrikePop key={strike.id} cue={strike} /> : null;

    return (
        <div ref={arena} className={styles.sceneArena}>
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
            <div ref={fxHost} className={styles.sceneFx} aria-hidden />
        </div>
    );
};

export default BattleArena;
