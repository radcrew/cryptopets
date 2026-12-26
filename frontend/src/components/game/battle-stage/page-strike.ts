import { FIRE_MS, IMPACT_MS, REACH_LUNGE, RECOIL_MS, RECOVER_MS, WIND_UP_MS, type StrikeShow } from './choreography';

export type Point = { x: number; y: number };

export { prefersStill } from '../can-draw';

/** The middle of an element, in the coordinates of `frame`. */
const centreIn = (el: Element | null, frame: Element | null): Point => {
    if (!el || !frame) return { x: 0, y: 0 };
    const a = el.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return { x: a.left + a.width / 2 - f.left, y: a.top + a.height / 2 - f.top };
};

/** The line a strike travels, from the attacker's middle toward the victim's, in `frame`'s coordinates. */
export type StrikeLine = {
    from: Point;
    to: Point;
    /** One step from the attacker toward the victim. */
    ux: number;
    uy: number;
    /** How far the attacker lunges: a third of the way, so the two meet without overlapping. */
    reach: number;
};

export const strikeLine = (frame: Element | null, attacker: Element | null, victim: Element | null): StrikeLine => {
    const from = centreIn(attacker, frame);
    const to = centreIn(victim, frame);
    const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return {
        from,
        to,
        ux: (to.x - from.x) / dist,
        uy: (to.y - from.y) / dist,
        reach: Math.min(90, Math.max(16, dist * 0.35)),
    };
};

const move = (line: StrikeLine, by: number) => `translate(${line.ux * by}px, ${line.uy * by}px)`;

/**
 * A strike played on the page's own elements: the attacker winds up, lunges along the line,
 * holds on a hard blow and settles back. A long weapon lunges less, and a shot is fired from
 * where the attacker stands: it rears back and recoils as it lets fly, and never lunges.
 * `attacker` should be a wrapper of its own if the pet already has an animation, since this
 * replaces its transform for the length of the show.
 */
export function lungeOnPage(attacker: HTMLElement | null, line: StrikeLine, show: StrikeShow): void {
    // An event with no blow behind it moves nobody but the pet it happens to.
    if (show.delivery === 'still') return;
    // The attacker's part of the show: it is home once it has recovered from the blow.
    const total = IMPACT_MS + show.freezeMs + RECOVER_MS;
    const at = (ms: number) => ms / total;
    const lean = `rotate(${line.ux < 0 ? 4 : -4}deg)`;
    if (show.delivery === 'ranged') {
        const recoil = `${move(line, -16)} scale(1.05, 0.95)`;
        attacker?.animate?.(
            [
                { transform: 'none', offset: 0 },
                { transform: `${move(line, -8)} ${lean} scale(0.96, 1.05)`, offset: at(FIRE_MS) },
                { transform: recoil, offset: at(FIRE_MS + RECOIL_MS) },
                { transform: recoil, offset: at(IMPACT_MS + show.freezeMs) },
                { transform: 'none', offset: 1 },
            ],
            { duration: total, easing: 'ease-in-out' },
        );
        return;
    }
    const lunge = `${move(line, line.reach * (show.delivery === 'reach' ? REACH_LUNGE : 1))} scale(1.06)`;
    attacker?.animate?.(
        [
            { transform: 'none', offset: 0 },
            { transform: `${move(line, -10)} ${lean}`, offset: at(WIND_UP_MS) },
            { transform: lunge, offset: at(IMPACT_MS) },
            { transform: lunge, offset: at(IMPACT_MS + show.freezeMs) },
            { transform: 'none', offset: 1 },
        ],
        { duration: total, easing: 'ease-in-out' },
    );
}

/**
 * The blow landing on the page, at the impact: the victim flashes and recoils, and `frame` (the
 * camera) pushes toward it on every landed blow and shakes on a hard one.
 */
export function landOnPage(
    frame: HTMLElement | null,
    victim: HTMLElement | null,
    line: StrikeLine,
    show: StrikeShow,
): void {
    const after = show.freezeMs + RECOVER_MS;
    const hold = show.freezeMs / after;
    // A still event jolts its pet where it stands rather than knocking it back along a line.
    const knock = show.delivery === 'still' ? 0 : show.landed ? 14 : 5;
    const struck = `${move(line, knock)} scale(${show.landed ? 0.93 : 0.98})`;
    const flash = show.landed ? 'brightness(2.3) saturate(0.5)' : show.staging === 'heal' ? 'brightness(1.25) saturate(1.5)' : 'brightness(1.3)';
    victim?.animate?.(
        [
            { transform: struck, filter: flash, offset: 0 },
            { transform: struck, filter: flash, offset: Math.max(hold, 0.12) },
            { transform: 'none', filter: 'none', offset: 1 },
        ],
        { duration: after, easing: 'ease-out' },
    );
    if (!frame || !show.landed) return;
    const box = frame.getBoundingClientRect();
    frame.style.transformOrigin = `${(line.to.x / (box.width || 1)) * 100}% ${(line.to.y / (box.height || 1)) * 100}%`;
    const s = show.shake;
    const z = show.zoom;
    const push = `${move(line, 4)} scale(${z})`;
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

/** The colour each element glows in, indexed like the elements: Fire, Water, Electric, Nature,
 *  Shadow, Cosmic. */
const ELEMENT_GLOW = ['#ff7a2e', '#3fd0ff', '#ffe14d', '#6fe36b', '#b07bff', '#d7b8ff'] as const;

/**
 * A shot fired on the page, where the stage cannot draw one: a glowing ball in the attacker's
 * element colour, flying from just in front of the attacker to just short of the victim between
 * the shot leaving (`FIRE_MS`) and the blow landing (`IMPACT_MS`). Without it a ranged attacker
 * only recoiled and nothing reached the victim, so the attack looked to do nothing. It is hung on
 * the document's body in the viewport's coordinates, because the frame shakes as the blow lands
 * and the team map's frame is no positioned box to hang it on; it is gone once the blow lands.
 */
export function shootOnPage(frame: HTMLElement | null, line: StrikeLine, element: number | undefined): HTMLElement | null {
    if (!frame || typeof document === 'undefined') return null;
    const box = frame.getBoundingClientRect();
    const colour = (element === undefined ? undefined : ELEMENT_GLOW[element]) ?? '#fff3d6';
    const shot = document.createElement('span');
    shot.dataset.pageShot = '';
    Object.assign(shot.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        width: '18px',
        height: '18px',
        marginLeft: '-9px',
        marginTop: '-9px',
        borderRadius: '50%',
        pointerEvents: 'none',
        zIndex: '1000',
        opacity: '0',
        background: `radial-gradient(circle, #fff 0 22%, ${colour} 46%, transparent 72%)`,
        boxShadow: `0 0 16px 6px ${colour}`,
    });
    document.body.append(shot);
    const at = (x: number, y: number) => `translate(${box.left + x}px, ${box.top + y}px)`;
    const from = at(line.from.x + line.ux * 24, line.from.y + line.uy * 24);
    const to = at(line.to.x - line.ux * 16, line.to.y - line.uy * 16);
    const leaves = FIRE_MS / IMPACT_MS;
    shot.animate?.(
        [
            { transform: from, opacity: 0, offset: 0 },
            { transform: from, opacity: 0, offset: leaves },
            { transform: from, opacity: 1, offset: Math.min(1, leaves + 0.04) },
            { transform: to, opacity: 1, offset: 1 },
        ],
        { duration: IMPACT_MS, easing: 'linear' },
    );
    setTimeout(() => shot.remove(), IMPACT_MS + 40);
    return shot;
}
