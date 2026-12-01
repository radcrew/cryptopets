import { useEffect, useRef, useState, type RefObject } from 'react';

import { IMPACT_MS, RECOVER_MS, showLength, WIND_UP_MS, type StrikeShow } from './choreography';
import type { BattleFx, Point } from './fx';

/** A strike to stage: `id` changes with every strike, so each one plays once. */
export type StagedStrike = { id: number; show: StrikeShow };

const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** The middle of an element, in the coordinates of `frame`. */
const centreIn = (el: Element | null, frame: Element | null): Point => {
    if (!el || !frame) return { x: 0, y: 0 };
    const a = el.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return { x: a.left + a.width / 2 - f.left, y: a.top + a.height / 2 - f.top };
};

/**
 * Plays each strike on a stage: the attacker winds up and lunges along the line to its victim,
 * the frame holds on a hard blow, the victim flashes and recoils, and the stage itself (the
 * camera) pushes toward the victim and shakes on a hard one. Sparks, shockwaves, heals, Fury
 * and Rebirth are drawn by the PixiJS effects layer (`fx.ts`) in `fxHost`, loaded once the
 * first strike plays; without WebGL the fight plays without it. Under reduced motion nothing
 * moves and each blow lands at once.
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
        const from = centreIn(attackerEl, frame);
        const to = centreIn(victimEl, frame);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy) || 1;
        const [ux, uy] = [dx / dist, dy / dist];
        // A third of the way to the victim, so the two meet without overlapping.
        const reach = Math.min(90, Math.max(16, dist * 0.35));
        const move = (by: number) => `translate(${ux * by}px, ${uy * by}px)`;
        const total = showLength(show);
        const at = (ms: number) => ms / total;
        const lunge = `${move(reach)} scale(1.06)`;
        attackerEl?.animate?.(
            [
                { transform: 'none', offset: 0 },
                { transform: `${move(-10)} rotate(${ux < 0 ? 4 : -4}deg)`, offset: at(WIND_UP_MS) },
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
            const struck = `${move(show.landed ? 14 : 5)} scale(${show.landed ? 0.93 : 0.98})`;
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
            if (frame && show.landed) {
                const box = frame.getBoundingClientRect();
                frame.style.transformOrigin = `${(to.x / (box.width || 1)) * 100}% ${(to.y / (box.height || 1)) * 100}%`;
                const s = show.shake;
                const z = show.zoom;
                const push = `${move(4)} scale(${z})`;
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
    }, [strike, stage]);

    return landed;
}
