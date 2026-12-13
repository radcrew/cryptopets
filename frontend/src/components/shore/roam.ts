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

/** Which resting points are held, and by whom: a pet walks to a point no other pet holds, so two
 *  never stand on one spot. */
export type Claims = {
    free: (point: string, who: string) => boolean;
    take: (point: string, who: string) => void;
    leave: (point: string, who: string) => void;
};

export const makeClaims = (): Claims => {
    const holders = new Map<string, string>();
    return {
        free: (point, who) => (holders.get(point) ?? who) === who,
        take: (point, who) => void holders.set(point, who),
        leave: (point, who) => {
            if (holders.get(point) === who) holders.delete(point);
        },
    };
};

/** Where the walkers start: the islands' resting points taken in turn, one from each island in
 *  `order` before a second from any, so the pets spread over the islands rather than crowd one. */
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
