import { useEffect, useRef, useState, type RefObject } from 'react';

import { IMPACT_MS, type DuelShow, type Side } from './choreography';
import type { DuelStage, Spot, StagePet } from './duel-stage';
import { landOnPage, lungeOnPage, prefersStill, strikeLine } from './page-strike';

/** A duel strike to stage: `id` changes with every strike, so each one plays once. */
export type StagedDuelStrike = { id: number; show: DuelShow };

/** Whether this browser could draw the stage at all; the test browser cannot. */
const canDraw = () => typeof globalThis.WebGLRenderingContext !== 'undefined';

/** A placeholder's middle and size, in the host's coordinates. */
const spotIn = (el: Element | null, host: Element): Spot | null => {
    if (!el) return null;
    const a = el.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    return { x: a.left + a.width / 2 - h.left, y: a.top + a.height / 2 - h.top, size: Math.min(a.width, a.height) };
};

/**
 * Plays the duel on a Phaser stage (`duel-stage.ts`), started in `host` as soon as the arena
 * opens, so the pets are already breathing before the first blow. The page keeps the layout:
 * `find` names each pet's placeholder, whose place and size the stage copies, and follows as
 * the arena resizes.
 *
 * `live` turns true once the stage draws the pets, and the page then hides its own pictures.
 * Until then, and for good where the stage cannot start (no WebGL), the page's pictures play
 * each strike themselves (`page-strike.ts`). Under reduced motion no stage is started, nothing
 * moves and each blow lands at once.
 *
 * `landed` is the id of the strike whose blow has landed, `IMPACT_MS` after it began, timed
 * here rather than by the stage so a damage number and its sound wait for the impact
 * whichever way the strike is drawn.
 */
export function useDuelStage(
    arena: RefObject<HTMLElement | null>,
    host: RefObject<HTMLElement | null>,
    pets: Record<Side, StagePet> | null,
    strike: StagedDuelStrike | null,
    find: (side: Side) => HTMLElement | null,
): { landed: number | null; live: boolean } {
    const stage = useRef<DuelStage | null>(null);
    const findRef = useRef(find);
    findRef.current = find;
    const petsRef = useRef(pets);
    petsRef.current = pets;
    const [live, setLive] = useState(false);
    const [landed, setLanded] = useState<number | null>(null);

    // The stage is rebuilt only when a different pet steps in, not on every render.
    const cast = pets ? `${pets.fighter.key}|${pets.enemy.key}` : null;
    useEffect(() => {
        const el = host.current;
        const frame = arena.current;
        const chosen = petsRef.current;
        if (!cast || !el || !frame || !chosen || prefersStill() || !canDraw()) return undefined;
        let cancelled = false;
        let made: DuelStage | null = null;
        let watcher: ResizeObserver | null = null;
        const place = () => {
            const fighter = spotIn(findRef.current('fighter'), el);
            const enemy = spotIn(findRef.current('enemy'), el);
            if (fighter && enemy) made?.place({ fighter, enemy });
        };
        import('./duel-stage')
            .then(({ createDuelStage }) => createDuelStage(el, chosen))
            .then((created) => {
                if (cancelled) {
                    created?.destroy();
                    return;
                }
                if (!created) return;
                made = created;
                stage.current = created;
                place();
                watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
                watcher?.observe(frame);
                setLive(true);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
            watcher?.disconnect();
            made?.destroy();
            stage.current = null;
            setLive(false);
        };
    }, [arena, host, cast]);

    useEffect(() => {
        if (!strike) return undefined;
        if (prefersStill()) {
            setLanded(strike.id);
            return undefined;
        }
        const { show } = strike;
        let land: (() => void) | null = null;
        if (stage.current) {
            stage.current.strike(show);
        } else {
            const frame = arena.current;
            const attackerEl = findRef.current(show.attacker);
            const victimEl = findRef.current(show.victim);
            const line = strikeLine(frame, attackerEl, victimEl);
            lungeOnPage(attackerEl, line, show);
            land = () => landOnPage(frame, victimEl, line, show);
        }
        const impact = setTimeout(() => {
            setLanded(strike.id);
            land?.();
        }, IMPACT_MS);
        return () => clearTimeout(impact);
    }, [strike, arena]);

    return { landed, live };
}
