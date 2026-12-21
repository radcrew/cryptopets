import { useEffect, useRef, useState } from 'react';

import { IMPACT_MS, RECOVER_MS, type StrikeShow } from './choreography';
import type { BattleStage, RigKit, Spot, StagePet } from './stage';
import { landOnPage, lungeOnPage, prefersStill, shootOnPage, strikeLine } from './page-strike';
import { canDraw, savingData } from '../can-draw';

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

/**
 * Rigged pets (docs/plan-pet-rigs.md). A pet whose species has a pose sheet is drawn from it
 * (`rigs/posed.ts`, docs/plan-sky-islands.md), and every other pet's own picture is brought to
 * life on the stage (`rigs/painted.ts`); a pet with no picture the canvas can read stays its token. The address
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
    return Promise.all([import('./rigs/painted'), import('./rigs/posed')])
        .then(([painted, posed]) => posed.createPosedRigKit(painted.createPaintedRigKit()))
        .catch(() => undefined);
};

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

/**
 * Where an element's box starts as the page lays it out, ignoring every transform on it and on
 * its ancestors: its offsets up the chain of offset parents, less what its ancestors are scrolled
 * by. Only ever compared with another element's, so whatever the two share cancels out.
 */
const layoutOrigin = (el: HTMLElement) => {
    let x = 0;
    let y = 0;
    for (let at: HTMLElement | null = el; at; ) {
        const parent: HTMLElement | null = at.offsetParent instanceof HTMLElement ? at.offsetParent : null;
        x += at.offsetLeft + (parent?.clientLeft ?? 0);
        y += at.offsetTop + (parent?.clientTop ?? 0);
        at = parent;
    }
    for (let up = el.parentElement; up; up = up.parentElement) {
        x -= up.scrollLeft;
        y -= up.scrollTop;
    }
    return { x, y };
};

/**
 * A placeholder's middle and size, in the host's coordinates, from the page's layout rather than
 * from what is on screen: until the stage is ready the page plays each strike by moving the
 * placeholders and the frame, and the scene grows in as it opens, and a pet measured mid-move
 * would stand at that spot for the rest of the fight.
 */
const spotIn = (el: HTMLElement | null, host: HTMLElement): Spot | null => {
    if (!el) return null;
    const at = layoutOrigin(el);
    const origin = layoutOrigin(host);
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    return { x: at.x - origin.x + width / 2, y: at.y - origin.y + height / 2, size: Math.min(width, height) };
};

/**
 * A placeholder's middle and size as it is drawn on screen, transforms included, in the host's
 * coordinates: for a map laid on the floor in perspective (the team battle's), where the layout
 * alone puts every pet where it would stand on a flat map. Divided by the host's own scale, so the
 * scene growing in as it opens, which scales both alike, moves nothing. The element measured is one
 * the page's own strikes never move (`StageOptions.anchor`), so a pet measured mid-strike stands
 * where it belongs.
 */
const spotOnScreen = (el: HTMLElement | null, host: HTMLElement): Spot | null => {
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const frame = host.getBoundingClientRect();
    const sx = frame.width / (host.offsetWidth || 1) || 1;
    const sy = frame.height / (host.offsetHeight || 1) || 1;
    const width = box.width / sx;
    const height = box.height / sy;
    return { x: (box.left - frame.left) / sx + width / 2, y: (box.top - frame.top) / sy + height / 2, size: Math.min(width, height) };
};

/** How the stage finds where each pet stands. */
export type StageOptions = {
    /** Each pet's place as drawn on screen, by key, for a map in perspective: the stage stands the
     *  pet on this element's box as the screen shows it rather than as the layout has it. */
    anchor?: (key: string) => HTMLElement | null;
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
 * Until then, and for good where the stage cannot start (no WebGL) or the browser takes its
 * WebGL context away, the page's pictures play each strike themselves, with `frame` as the camera
 * (`page-strike.ts`). Under reduced motion no stage is started, nothing moves and each blow lands
 * at once.
 *
 * `landed` is the id of the strike whose blow has landed, `IMPACT_MS` after it began, timed
 * here rather than by the stage so a damage number and its sound wait for the impact
 * whichever way the strike is drawn. It is cleared while no strike plays and when the cast
 * changes, since a replay numbers its strikes from 1 again.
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
    options: StageOptions = {},
): { landed: number | null; live: boolean } {
    const stage = useRef<BattleStage | null>(null);
    const findRef = useRef(find);
    findRef.current = find;
    const anchorRef = useRef(options.anchor);
    anchorRef.current = options.anchor;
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
    /** When the strike the page is playing itself will have settled, by `Date.now()`. */
    const pageSettles = useRef(0);
    /** The strike already played, by id, and the timer that lands its blow. */
    const played = useRef<number | null>(null);
    const impact = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(impact.current), []);

    // The stage is rebuilt only when a different pet steps in, not on every render.
    const signature = cast ? cast.map((p) => `${p.key}:${p.team}:${p.art ?? ''}:${p.emoji}`).join('|') : null;
    const castSeen = useRef(signature);
    useEffect(() => {
        // A new cast fights from the start, so nothing has landed yet. A new map for the same cast
        // (the team scene's, as its result shows) carries on from where the fight has got to.
        if (castSeen.current !== signature) {
            castSeen.current = signature;
            played.current = null;
            setLanded(null);
        }
        const el = host;
        const box = frame;
        const pets = castRef.current;
        if (!signature || !el || !box || !pets || prefersStill() || !canDraw()) return undefined;
        let cancelled = false;
        let made: BattleStage | null = null;
        let watcher: ResizeObserver | null = null;
        let settle: ReturnType<typeof setTimeout> | undefined;
        // Each placeholder is followed, and every box between it and the frame, so a pet whose
        // spot moves while the frame keeps its size (the duel's centre widening as the Pulse
        // arrives, a picture loading late) is stood on its new spot.
        const watched = new Set<Element>();
        const watch = (found: HTMLElement | null) => {
            if (!watcher || !found || !box.contains(found)) return;
            for (let at: Element | null = found; at && at !== box && !watched.has(at); at = at.parentElement) {
                watched.add(at);
                watcher.observe(at);
            }
        };
        const place = () => {
            if (!made) return;
            const spots: Record<string, Spot> = {};
            const anchor = anchorRef.current;
            for (const pet of pets) {
                const found = findRef.current(pet.key);
                watch(found);
                const spot = anchor ? spotOnScreen(anchor(pet.key), el) : spotIn(found, el);
                if (spot) spots[pet.key] = spot;
            }
            made.place(spots);
        };
        // The scene grows in as it opens; measured from the layout, the pets stand right while it
        // does, and they are measured again once it has finished.
        const entered = (event: Event) => {
            if (event.target instanceof Node && event.target.contains(box)) place();
        };
        const drop = () => {
            watcher?.disconnect();
            watcher = null;
            document.removeEventListener('animationend', entered, true);
            clearTimeout(settle);
            made?.destroy();
            made = null;
            stage.current = null;
        };
        let lost = false;
        // The browser took the stage's WebGL context away, so it draws nothing now: it is ended,
        // and the page draws the pets and plays the rest of the fight itself.
        const onLost = () => {
            if (cancelled) return;
            lost = true;
            drop();
            setLive(false);
        };
        Promise.all([import('./stage'), rigKit()])
            .then(([{ createBattleStage }, kit]) => createBattleStage(el, pets, kit, onLost))
            .then((created) => {
                if (cancelled || lost) {
                    created?.destroy();
                    return;
                }
                if (!created) return;
                made = created;
                stage.current = created;
                watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
                watcher?.observe(box);
                place();
                document.addEventListener('animationend', entered, true);
                // A strike the page was still playing as the stage arrived is measured past too,
                // once it has settled.
                const wait = pageSettles.current - Date.now();
                if (wait > 0) settle = setTimeout(place, wait);
                setLive(true);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
            drop();
            setLive(false);
        };
    }, [frame, host, signature]);

    useEffect(() => {
        if (!strike) {
            // Nothing is playing: before the first strike, or a replay starting over. A replay
            // numbers its strikes from 1 again, and a landing remembered from the last run would
            // show its blow at once and let its pet fall before the blow lands.
            played.current = null;
            clearTimeout(impact.current);
            setLanded(null);
            return;
        }
        // Each strike plays once. The same strike comes back as a new object whenever the page
        // rebuilds it (a pet refetched after the fight, with its new XP, rebuilds the cast and the
        // last strike with it) or with a new frame, and playing it again had the winner strike
        // once more after the fight was over.
        if (played.current === strike.id) return;
        played.current = strike.id;
        clearTimeout(impact.current);
        if (prefersStill()) {
            setLanded(strike.id);
            return;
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
            // A ranged attacker stays put, so the shot itself has to be seen reaching the victim.
            if (show.delivery === 'ranged') {
                shootOnPage(box, line, castRef.current?.find((pet) => pet.key === strike.attacker)?.traits?.element);
            }
            land = () => landOnPage(box, victimEl, line, show);
            // The page's own strike moves the pets and the frame until the victim and the camera
            // are back, 80 ms after the attacker is.
            pageSettles.current = Date.now() + IMPACT_MS + show.freezeMs + RECOVER_MS + 80;
        }
        impact.current = setTimeout(() => {
            setLanded(strike.id);
            land?.();
        }, IMPACT_MS);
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
