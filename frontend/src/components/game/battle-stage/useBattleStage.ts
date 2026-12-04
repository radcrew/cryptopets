import { useEffect, useRef, useState } from 'react';

import { IMPACT_MS, type StrikeShow } from './choreography';
import type { BattleStage, RigKit, Spot, StagePet } from './stage';
import { landOnPage, lungeOnPage, prefersStill, strikeLine } from './page-strike';

/** A strike to stage, between two pets named by key: `id` changes with every strike, so each
 *  one plays once. */
export type StagedStrike = { id: number; attacker: string; victim: string; show: StrikeShow };

/** How the pets are faring, by key. */
export type StageMoods = {
    /** The pets knocked out of the fight. */
    down?: ReadonlySet<string>;
    /** The pets that have won it. */
    cheering?: ReadonlySet<string>;
};

/** Whether this browser could draw the stage at all; the test browser cannot. */
const canDraw = () => typeof globalThis.WebGLRenderingContext !== 'undefined';

/**
 * Rigged pets (docs/plan-pet-rigs.md). Every pet's own picture is brought to life on the stage
 * (`rigs/painted.ts`); a pet with no picture the canvas can read stays its token. The address
 * can ask for something else while the alternatives are kept: `?rigs=off` for tokens only,
 * `?rigs=fox` for the fox drawn in code (`rigs/kit.ts`), and `?rigs=spine` for Esoteric's
 * example Spine character (`rig-eval.ts`). The Spine
 * trial is behind `import.meta.env.DEV` as well, so a production build drops it and never contains
 * the Spine runtime, which may not ship until a Spine licence is bought.
 */
const rigKit = (): Promise<RigKit | undefined> => {
    const wanted = new URLSearchParams(globalThis.location?.search ?? '').get('rigs');
    if (wanted === 'off') return Promise.resolve(undefined);
    if (wanted === 'spine') {
        return import.meta.env.DEV
            ? import('./rig-eval').then((trial) => trial.createEvalRigKit()).catch(() => undefined)
            : Promise.resolve(undefined);
    }
    if (wanted === 'fox' || wanted === 'all') {
        return import('./rigs/kit').then((rigs) => rigs.createCodeRigKit({ everyPet: true })).catch(() => undefined);
    }
    return import('./rigs/painted').then((rigs) => rigs.createPaintedRigKit()).catch(() => undefined);
};

/** Whether the browser asks pages to save data, where it says. */
const savingData = () =>
    Boolean((globalThis.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined)?.connection?.saveData);

/**
 * Fetches the stage (Phaser, most of what a battle downloads) in the background while the
 * player is on a page a battle starts from, so it is ready when the fight opens rather than
 * the first strikes playing on the page while it arrives. Skipped where the stage would never
 * start (reduced motion, no WebGL), and where the browser asks to save data.
 */
export function usePrefetchBattleStage(): void {
    useEffect(() => {
        if (prefersStill() || !canDraw() || savingData()) return undefined;
        const fetchStage = () => void import('./stage').catch(() => undefined);
        if (typeof globalThis.requestIdleCallback === 'function') {
            const id = globalThis.requestIdleCallback(fetchStage, { timeout: 4000 });
            return () => globalThis.cancelIdleCallback(id);
        }
        const timer = setTimeout(fetchStage, 1500);
        return () => clearTimeout(timer);
    }, []);
}

/** A placeholder's middle and size, in the host's coordinates. */
const spotIn = (el: Element | null, host: Element): Spot | null => {
    if (!el) return null;
    const a = el.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    return { x: a.left + a.width / 2 - h.left, y: a.top + a.height / 2 - h.top, size: Math.min(a.width, a.height) };
};

/**
 * Plays a battle on a Phaser stage (`stage.ts`), started in `host` as soon as there is a cast,
 * so the pets are already breathing before the first blow. The page keeps the layout: `find`
 * names each pet's placeholder by key, whose place and size the stage copies, and follows as
 * `frame` resizes. `moods.down` names the pets knocked out of the fight, each of which lies down
 * once the blow that put it there has landed, and `moods.cheering` the pets that have won it,
 * which hop for joy once the loser has fallen. Both undo themselves if the fight is replayed.
 *
 * `live` turns true once the stage draws the pets, and the page then hides its own pictures.
 * Until then, and for good where the stage cannot start (no WebGL), the page's pictures play
 * each strike themselves, with `frame` as the camera (`page-strike.ts`). Under reduced motion no
 * stage is started, nothing moves and each blow lands at once.
 *
 * `landed` is the id of the strike whose blow has landed, `IMPACT_MS` after it began, timed
 * here rather than by the stage so a damage number and its sound wait for the impact
 * whichever way the strike is drawn.
 *
 * `frame` and `host` are the elements themselves, not refs (pass a callback ref's state): a
 * stage lives in its host, so a host that is replaced, as the team scene's map is when its result
 * shows and again on a replay, must start a new stage. A ref object stays the same across that,
 * and the old stage would go on drawing into a detached canvas.
 */
export function useBattleStage(
    frame: HTMLElement | null,
    host: HTMLElement | null,
    cast: readonly StagePet[] | null,
    strike: StagedStrike | null,
    find: (key: string) => HTMLElement | null,
    moods: StageMoods = {},
): { landed: number | null; live: boolean } {
    const stage = useRef<BattleStage | null>(null);
    const findRef = useRef(find);
    findRef.current = find;
    const castRef = useRef(cast);
    castRef.current = cast;
    const strikeRef = useRef(strike);
    strikeRef.current = strike;
    const moodsRef = useRef(moods);
    moodsRef.current = moods;
    const [live, setLive] = useState(false);
    const [landed, setLanded] = useState<number | null>(null);
    const landedRef = useRef(landed);
    landedRef.current = landed;

    // The stage is rebuilt only when a different pet steps in, not on every render.
    const signature = cast ? cast.map((p) => `${p.key}:${p.team}:${p.art ?? ''}:${p.emoji}`).join('|') : null;
    useEffect(() => {
        const el = host;
        const box = frame;
        const pets = castRef.current;
        if (!signature || !el || !box || !pets || prefersStill() || !canDraw()) return undefined;
        let cancelled = false;
        let made: BattleStage | null = null;
        let watcher: ResizeObserver | null = null;
        const place = () => {
            const spots: Record<string, Spot> = {};
            for (const pet of pets) {
                const spot = spotIn(findRef.current(pet.key), el);
                if (spot) spots[pet.key] = spot;
            }
            made?.place(spots);
        };
        Promise.all([import('./stage'), rigKit()])
            .then(([{ createBattleStage }, kit]) => createBattleStage(el, pets, kit))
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
                watcher?.observe(box);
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
    }, [frame, host, signature]);

    useEffect(() => {
        if (!strike) return undefined;
        if (prefersStill()) {
            setLanded(strike.id);
            return undefined;
        }
        const { show } = strike;
        let land: (() => void) | null = null;
        if (stage.current) {
            stage.current.strike(strike.attacker, strike.victim, show);
        } else {
            const box = frame;
            const attackerEl = findRef.current(strike.attacker);
            const victimEl = findRef.current(strike.victim);
            const line = strikeLine(box, attackerEl, victimEl);
            lungeOnPage(attackerEl, line, show);
            land = () => landOnPage(box, victimEl, line, show);
        }
        const impact = setTimeout(() => {
            setLanded(strike.id);
            land?.();
        }, IMPACT_MS);
        return () => clearTimeout(impact);
    }, [strike, frame]);

    // Who is out of the fight and who has won it. A pet put out by the strike playing now falls
    // only once that blow has landed and knocked it back, and a winner it makes starts cheering
    // once the fall (about 600 ms) is over; any other change (a replay, the stage starting
    // mid-fight) shows at once.
    const keyOf = (set?: ReadonlySet<string>) => (set ? [...set].sort().join('|') : '');
    const downKey = keyOf(moods.down);
    const cheerKey = keyOf(moods.cheering);
    useEffect(() => {
        const drawn = stage.current;
        if (!drawn || !live) return;
        const playing = strikeRef.current;
        const settling = playing && landedRef.current !== playing.id ? IMPACT_MS + playing.show.freezeMs + 120 : 0;
        for (const pet of castRef.current ?? []) {
            const out = moodsRef.current.down?.has(pet.key) ?? false;
            drawn.setDown(pet.key, out, out && playing?.victim === pet.key ? settling : 0);
            const won = moodsRef.current.cheering?.has(pet.key) ?? false;
            drawn.setCheer(pet.key, won, won && settling ? settling + 600 : 0);
        }
    }, [downKey, cheerKey, live]);

    return { landed, live };
}
