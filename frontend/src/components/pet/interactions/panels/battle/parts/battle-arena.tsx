import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { StrikeLogEntry } from '@shared/core';

import {
    choreograph,
    IMPACT_MS,
    RECOVER_MS,
    showLength,
    WIND_UP_MS,
} from '@components/game/battle-stage/choreography';
import type { BattleFx, Point } from '@components/game/battle-stage/fx';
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

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** The middle of an element, in the coordinates of `frame`. */
const centreIn = (el: Element | null, frame: Element | null): Point => {
    if (!el || !frame) return { x: 0, y: 0 };
    const a = el.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return { x: a.left + a.width / 2 - f.left, y: a.top + a.height / 2 - f.top };
};

/**
 * The fight itself: the two pets facing off, and each strike from the combat log staged as a
 * small piece of choreography (`choreograph`). The attacker winds up and lunges, the frame holds
 * on a critical hit, the victim flashes and recoils, and the camera pushes in or shakes. The
 * damage number and its sound land on the impact rather than as the attacker sets off. Sparks,
 * shockwaves, heals, Fury and Rebirth are drawn by the PixiJS effects layer, loaded once the
 * first strike plays; without WebGL, or under reduced motion, the fight plays without it.
 */
const BattleArena: React.FC<BattleArenaProps> = ({ fighterAvatar, enemyAvatar, fighterName, opponentName, strike, center }) => {
    const arena = useRef<HTMLDivElement>(null);
    const fxHost = useRef<HTMLDivElement>(null);
    const fighterRef = useRef<HTMLSpanElement>(null);
    const enemyRef = useRef<HTMLSpanElement>(null);
    const fx = useRef<BattleFx | null>(null);
    // The strike whose blow has landed: its damage pops then.
    const [landed, setLanded] = useState<number | null>(null);

    const started = strike !== null;
    useEffect(() => {
        const host = fxHost.current;
        if (!started || !host || prefersStill()) return undefined;
        let cancelled = false;
        let made: BattleFx | null = null;
        import('@components/game/battle-stage/fx')
            .then(({ createBattleFx }) => createBattleFx(host))
            .then((created) => {
                if (cancelled) {
                    created?.destroy();
                    return;
                }
                made = created;
                fx.current = created;
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
            made?.destroy();
            fx.current = null;
        };
    }, [started]);

    useEffect(() => {
        if (!strike) return undefined;
        if (prefersStill()) {
            setLanded(strike.id);
            return undefined;
        }
        const show = choreograph(strike.entry);
        const attackerEl = show.attacker === 'fighter' ? fighterRef.current : enemyRef.current;
        const victimEl = show.victim === 'fighter' ? fighterRef.current : enemyRef.current;
        const dir = show.attacker === 'fighter' ? 1 : -1;
        const from = centreIn(attackerEl, arena.current);
        const to = centreIn(victimEl, arena.current);
        // A third of the way across, so the pets meet in the middle without overlapping.
        const reach = Math.min(90, Math.max(20, Math.abs(to.x - from.x) * 0.3));
        const total = showLength(show);
        const at = (ms: number) => ms / total;
        const lunge = `translateX(${dir * reach}px) scale(1.06)`;
        attackerEl?.animate?.(
            [
                { transform: 'none', offset: 0 },
                { transform: `translateX(${-dir * 10}px) rotate(${-dir * 4}deg)`, offset: at(WIND_UP_MS) },
                { transform: lunge, offset: at(IMPACT_MS) },
                { transform: lunge, offset: at(IMPACT_MS + show.freezeMs) },
                { transform: 'none', offset: 1 },
            ],
            { duration: total, easing: 'ease-in-out' },
        );
        if (show.fury) fx.current?.flare(from);

        const impact = setTimeout(() => {
            setLanded(strike.id);
            const after = show.freezeMs + RECOVER_MS;
            const hold = show.freezeMs / after;
            const struck = `translateX(${dir * (show.landed ? 14 : 5)}px) scale(${show.landed ? 0.93 : 0.98})`;
            const flash = show.landed ? 'brightness(2.3) saturate(0.5)' : 'brightness(1.3)';
            victimEl?.animate?.(
                [
                    { transform: struck, filter: flash, offset: 0 },
                    { transform: struck, filter: flash, offset: Math.max(hold, 0.12) },
                    { transform: 'none', filter: 'none', offset: 1 },
                ],
                { duration: after, easing: 'ease-out' },
            );
            // The camera: a push toward the victim on every landed blow, a shake on a hard one.
            const frame = arena.current;
            if (frame && show.landed) {
                frame.style.transformOrigin = show.victim === 'enemy' ? '70% 55%' : '30% 55%';
                const s = show.shake;
                const z = show.zoom;
                const push = `translateX(${dir * 4}px) scale(${z})`;
                frame.animate?.(
                    s > 0
                        ? [
                              { transform: push },
                              { transform: `translate(${-s}px, ${s * 0.5}px) scale(${z})`, offset: 0.15 },
                              { transform: `translate(${s * 0.8}px, ${-s * 0.6}px) scale(${z})`, offset: 0.3 },
                              { transform: `translate(${-s * 0.4}px, ${s * 0.3}px) scale(${z})`, offset: 0.45 },
                              { transform: push, offset: Math.max(0.6, hold) },
                              { transform: 'none' },
                          ]
                        : [{ transform: push }, { transform: 'none' }],
                    { duration: after + 80, easing: 'ease-out' },
                );
            }
            const layer = fx.current;
            if (layer) {
                layer.burst(to, show);
                if (show.rebirth) layer.pillar(to);
                if (show.heal) layer.rise(from);
            }
        }, IMPACT_MS);
        return () => clearTimeout(impact);
    }, [strike]);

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
