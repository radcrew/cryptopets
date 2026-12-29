import type { PlaceId } from '@constants/places';

import type { Paths, Point } from './layout';

/** The paths as a walker reads them: where each point is, its neighbours, and which points a pet
 *  may rest on. */
export type Walkway = {
    at: (id: string) => Point;
    next: (id: string) => readonly string[];
    rests: ReadonlySet<string>;
};

export const walkwayOf = (paths: Paths): Walkway => {
    const next = new Map<string, string[]>();
    const join = (a: string, b: string) => {
        const list = next.get(a) ?? [];
        list.push(b);
        next.set(a, list);
    };
    for (const [a, b] of paths.links) {
        join(a, b);
        join(b, a);
    }
    return {
        at: (id) => paths.points[id] ?? [0, 0],
        next: (id) => next.get(id) ?? [],
        rests: new Set(Object.values(paths.homes).flat()),
    };
};

/** The islands' resting points taken in turn, one from each island in `order` before a second from
 *  any, so the pets spread over the islands rather than crowd one. */
export const startingPoints = (paths: Paths, order: readonly PlaceId[]): string[] => {
    const lists = order.map((place) => paths.homes[place] ?? []);
    const points: string[] = [];
    for (let i = 0; lists.some((list) => i < list.length); i++) for (const list of lists) if (i < list.length) points.push(list[i]);
    return points;
};

/** The most links one stroll takes before it gives up looking for somewhere free to rest. */
const LONGEST = 24;

/**
 * A stroll from `from`: at least a link or two along the paths, never doubling back where there is
 * another way on, ending on a resting point that is `free`. The route starts with `from`, and is
 * `from` alone when nowhere free can be reached, so the pet stays where it is.
 */
export const strollFrom = (walkway: Walkway, from: string, free: (point: string) => boolean, random: () => number = Math.random): string[] => {
    const route = [from];
    const least = 1 + Math.floor(random() * 3);
    let back: string | null = null;
    for (let step = 0; step < LONGEST; step++) {
        const here = route[route.length - 1];
        const ways = walkway.next(here);
        if (ways.length === 0) break;
        const onward = back !== null && ways.length > 1 ? ways.filter((way) => way !== back) : ways;
        const to = onward[Math.floor(random() * onward.length)];
        back = here;
        route.push(to);
        if (route.length - 1 >= least && to !== from && walkway.rests.has(to) && free(to)) return route;
    }
    return [from];
};

/**
 * The room a walker takes up around the point its feet stand on, in the painting's units: half its
 * width (its pet or pair of pets, or its name under them if that is wider), how far it stands up
 * above its feet, and how far its name hangs below them. Two walkers' rooms never meet.
 */
export type Footprint = { half: number; above: number; below: number };

type Box = { l: number; r: number; t: number; b: number };

const boxOf = ([x, y]: Point, f: Footprint): Box => ({ l: x - f.half, r: x + f.half, t: y - f.above, b: y + f.below });

/** The room a walker sweeps stepping from `a` to `b` in a straight line. */
const sweepOf = (a: Point, b: Point, f: Footprint): Box => {
    const p = boxOf(a, f);
    const q = boxOf(b, f);
    return { l: Math.min(p.l, q.l), r: Math.max(p.r, q.r), t: Math.min(p.t, q.t), b: Math.max(p.b, q.b) };
};

const meet = (p: Box, q: Box) => p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;

/**
 * Where each walker starts, given in turn the starting points to try (`order`, see startingPoints)
 * and its footprint: the first point whose room meets no walker placed before it. A walker with no
 * such point gets null and stays off the islands, in the party, rather than stand on another.
 */
export const placeWalkers = (walkway: Walkway, order: readonly string[], feet: readonly Footprint[]): (string | null)[] => {
    const taken: Box[] = [];
    return feet.map((foot) => {
        const point = order.find((p) => !taken.some((box) => meet(box, boxOf(walkway.at(p), foot))));
        if (point === undefined) return null;
        taken.push(boxOf(walkway.at(point), foot));
        return point;
    });
};

/** What a walker is doing, for its pet to show: where it stands or is stepping to, how long the
 *  step takes, which way it faces and whether it is walking. */
export type Walk = { at: Point; seconds: number; facingLeft: boolean; walking: boolean };

/** The longest step a walker takes at once, in the painting's units: a link is walked in steps no
 *  longer than this, each one checked clear before it is taken. */
const STEP = 26;
/** How long a walker waits before trying a blocked step again, and how many tries it makes before
 *  it turns back the way it came. */
const WAIT_MS = 450;
const TRIES = 8;

const restFor = (random: () => number) => 4000 + random() * 8000;

type Stop = { point: Point; node: string | null };

type Walker = {
    foot: Footprint;
    /** The painting's units a second. */
    pace: number;
    emit: (walk: Walk) => void;
    /** Where its step started and where it ends (the same when it stands still): it takes up the
     *  room between them until the step is over. */
    from: Point;
    at: Point;
    /** The point it stands on, or null between points. */
    node: string | null;
    /** The resting point it is making for, which no other walker may choose while it does. */
    goal: string | null;
    /** The steps still to take, and the ones taken since its last point, to turn back along. */
    ahead: Stop[];
    behind: Stop[];
    tries: number;
    facingLeft: boolean;
    asleep: boolean;
    timer?: ReturnType<typeof setTimeout>;
};

/**
 * Every pet walking the islands, moved together so that no two ever meet. A walker rests on a
 * resting point, then strolls along the paths to another whose room is free and that no other
 * walker is making for; it walks each link in short steps, and takes a step only when the whole
 * room it sweeps meets no other walker's, standing or stepping. A blocked step waits; one blocked
 * too long turns the walker back to its last point, to rest and choose again. `still` (reduced
 * motion) keeps everyone where they start, and `setPaused` holds everyone while the page is out
 * of sight.
 */
export class Crowd {
    private readonly walkers = new Map<string, Walker>();
    private readonly walkway: Walkway;
    private readonly still: boolean;
    private readonly random: () => number;
    private paused = false;

    constructor(walkway: Walkway, still: boolean, random: () => number = Math.random) {
        this.walkway = walkway;
        this.still = still;
        this.random = random;
    }

    /** Where a point of the paths is on the painting. */
    at(point: string): Point {
        return this.walkway.at(point);
    }

    /** Puts a walker on `start` and sets it going; the returned function takes it off again. */
    join(who: string, start: string, foot: Footprint, pace: number, emit: (walk: Walk) => void): () => void {
        const point = this.walkway.at(start);
        const walker: Walker = {
            foot,
            pace,
            emit,
            from: point,
            at: point,
            node: start,
            goal: start,
            ahead: [],
            behind: [],
            tries: 0,
            facingLeft: this.random() < 0.5,
            asleep: false,
            timer: undefined,
        };
        this.walkers.set(who, walker);
        this.show(walker, 0, false);
        this.later(walker, 1500 + this.random() * 6000, () => this.stroll(walker));
        return () => {
            clearTimeout(walker.timer);
            this.walkers.delete(who);
        };
    }

    /** A sleeping walker stays where it is; woken, it carries on. */
    setAsleep(who: string, asleep: boolean) {
        const walker = this.walkers.get(who);
        if (!walker || walker.asleep === asleep) return;
        walker.asleep = asleep;
        clearTimeout(walker.timer);
        if (asleep) {
            this.show(walker, 0, false);
            return;
        }
        this.later(walker, 1000 + this.random() * 3000, () => (walker.ahead.length > 0 ? this.step(walker) : this.stroll(walker)));
    }

    /**
     * Stops every walker at the end of the step it is taking while the page is out of sight, and
     * sets them going again, one by one, when it is back. A hidden tab's timers are held back (to
     * once a second, then once a minute) while the steps' transitions run on, so on return the
     * walkers were out of step with their own walking and slid about the islands.
     */
    setPaused(paused: boolean) {
        if (this.paused === paused) return;
        this.paused = paused;
        for (const walker of this.walkers.values()) {
            clearTimeout(walker.timer);
            if (paused) {
                // Unseen, it stands where its step was taking it.
                walker.from = walker.at;
                this.show(walker, 0, false);
            } else if (!walker.asleep) {
                this.later(walker, 400 + this.random() * 2500, () => (walker.ahead.length > 0 ? this.step(walker) : this.stroll(walker)));
            }
        }
    }

    private show(walker: Walker, seconds: number, walking: boolean) {
        walker.emit({ at: walker.at, seconds, facingLeft: walker.facingLeft, walking });
    }

    private later(walker: Walker, ms: number, then: () => void) {
        // Paused, nothing is set going; `setPaused(false)` starts every walker again.
        if (this.still || this.paused) return;
        clearTimeout(walker.timer);
        walker.timer = setTimeout(then, ms);
    }

    /** Whether `box` meets no other walker's room, nor (with `goals`) the room at any other
     *  walker's goal. */
    private clear(self: Walker, box: Box, goals: boolean) {
        for (const other of this.walkers.values()) {
            if (other === self) continue;
            if (meet(box, sweepOf(other.from, other.at, other.foot))) return false;
            if (goals && other.goal && meet(box, boxOf(this.walkway.at(other.goal), other.foot))) return false;
        }
        return true;
    }

    private stroll(walker: Walker) {
        if (walker.asleep || walker.node === null) return;
        const route = strollFrom(
            this.walkway,
            walker.node,
            (point) => this.clear(walker, boxOf(this.walkway.at(point), walker.foot), true),
            this.random,
        );
        if (route.length < 2) {
            this.later(walker, restFor(this.random), () => this.stroll(walker));
            return;
        }
        walker.goal = route[route.length - 1];
        walker.ahead = [];
        for (let i = 1; i < route.length; i++) {
            const [ax, ay] = this.walkway.at(route[i - 1]);
            const [bx, by] = this.walkway.at(route[i]);
            const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
            for (let k = 1; k <= pieces; k++) {
                walker.ahead.push({ point: [ax + ((bx - ax) * k) / pieces, ay + ((by - ay) * k) / pieces], node: k === pieces ? route[i] : null });
            }
        }
        walker.behind = [{ point: walker.at, node: walker.node }];
        walker.tries = 0;
        this.step(walker);
    }

    private step(walker: Walker) {
        if (walker.asleep) return;
        const next = walker.ahead[0];
        if (!next) {
            // Arrived: it rests here, and chooses again later.
            this.show(walker, 0, false);
            this.later(walker, restFor(this.random), () => this.stroll(walker));
            return;
        }
        if (!this.clear(walker, sweepOf(walker.at, next.point, walker.foot), false)) {
            walker.tries += 1;
            if (walker.tries > TRIES && walker.behind.length > 1) {
                // Blocked too long: back the way it came, to its last point, to choose again there.
                walker.ahead = walker.behind.slice(0, -1).reverse();
                walker.behind = [walker.behind[walker.behind.length - 1]];
                walker.goal = walker.ahead[walker.ahead.length - 1].node;
                walker.tries = 0;
            }
            this.show(walker, 0, false);
            this.later(walker, WAIT_MS + this.random() * WAIT_MS, () => this.step(walker));
            return;
        }
        walker.ahead.shift();
        const [fx, fy] = walker.at;
        const [tx, ty] = next.point;
        walker.from = walker.at;
        walker.at = next.point;
        walker.node = next.node;
        walker.behind.push(next);
        if (next.node) walker.behind = [next];
        // Straight up or down a bridge, it keeps facing the way it was.
        if (Math.abs(tx - fx) > 1) walker.facingLeft = tx < fx;
        const seconds = Math.max(0.15, Math.hypot(tx - fx, ty - fy) / walker.pace);
        this.show(walker, seconds, true);
        this.later(walker, seconds * 1000, () => {
            walker.from = walker.at;
            this.step(walker);
        });
    }
}
