import { useEffect, useRef, useState, type RefObject } from 'react';

import { IMPACT_MS, type StrikeShow } from './choreography';
import type { BattleFx } from './fx';
import { landOnPage, lungeOnPage, prefersStill, strikeLine } from './page-strike';

/** A strike to stage: `id` changes with every strike, so each one plays once. */
export type StagedStrike = { id: number; show: StrikeShow };

/**
 * Plays each strike on a stage: the attacker winds up and lunges along the line to its victim,
 * the frame holds on a hard blow, the victim flashes and recoils, and the stage itself (the
 * camera) pushes toward the victim and shakes on a hard one (`page-strike.ts`). Sparks,
 * shockwaves, heals, Fury and Rebirth are drawn by the PixiJS effects layer (`fx.ts`) in
 * `fxHost`, loaded once the first strike plays; without WebGL the fight plays without it. Under
 * reduced motion nothing moves and each blow lands at once.
 *
 * `find` names the attacker's and the victim's elements for the strike playing now; what moves
 * is that element, so give it a wrapper of its own if it has an animation already.
 *
 * Returns the id of the strike whose blow has landed, so a damage number and its sound can wait
 * for the impact rather than play as the attacker sets off.
 */
export function useStrikeShow(
    stage: RefObject<HTMLElement | null>,
    fxHost: RefObject<HTMLElement | null>,
    strike: StagedStrike | null,
    find: (who: 'attacker' | 'victim') => HTMLElement | null,
): number | null {
    const fx = useRef<BattleFx | null>(null);
    const findRef = useRef(find);
    findRef.current = find;
    const [landed, setLanded] = useState<number | null>(null);

    const started = strike !== null;
    useEffect(() => {
        const host = fxHost.current;
        if (!started || !host || prefersStill()) return undefined;
        let cancelled = false;
        let made: BattleFx | null = null;
        import('./fx')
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
    }, [started, fxHost]);

    useEffect(() => {
        if (!strike) return undefined;
        if (prefersStill()) {
            setLanded(strike.id);
            return undefined;
        }
        const { show } = strike;
        const frame = stage.current;
        const attackerEl = findRef.current('attacker');
        const victimEl = findRef.current('victim');
        const line = strikeLine(frame, attackerEl, victimEl);
        lungeOnPage(attackerEl, line, show);
        if (show.fury) fx.current?.flare(line.from);

        const impact = setTimeout(() => {
            setLanded(strike.id);
            landOnPage(frame, victimEl, line, show);
            const layer = fx.current;
            if (layer) {
                layer.burst(line.to, show);
                if (show.rebirth) layer.pillar(line.to);
                if (show.heal) layer.rise(line.from);
            }
        }, IMPACT_MS);
        return () => clearTimeout(impact);
    }, [strike, stage]);

    return landed;
}
