import {
    BATTLE_PATH,
    BREED_PATH,
    INVENTORY_PATH,
    LEADERBOARD_PATH,
    LEDGER_PATH,
    TEAM_BATTLE_PATH,
    TOWER_PATH,
    TRAIN_PATH,
} from './interactionRoutes';

/**
 * The page each building on the Shore opens. A building and its page share a view transition
 * name, so moving between them (useIsleNavigate) grows the page out of the building, and going
 * back shrinks it into the building again.
 */
export const PLACE_PATHS = {
    tower: TOWER_PATH,
    hall: LEADERBOARD_PATH,
    nest: BREED_PATH,
    training: TRAIN_PATH,
    stones: LEDGER_PATH,
    bag: INVENTORY_PATH,
    arena: BATTLE_PATH,
} as const;

export type PlaceId = keyof typeof PLACE_PATHS;

export const placeTransitionName = (id: PlaceId): string => `place-${id}`;

/** Pages held in a building without a door of their own on the Shore: team battles are the
 *  Arena's second mode (game/arena-modes), so their page belongs to the Arena. */
const ALSO_IN: readonly [string, PlaceId][] = [[TEAM_BATTLE_PATH, 'arena']];

/** The transition name of the building a page belongs to, if it has one on the Shore. */
export const transitionNameForPath = (pathname: string): string | undefined => {
    const entry = [...(Object.entries(PLACE_PATHS) as [PlaceId, string][]).map(([id, path]): [string, PlaceId] => [path, id]), ...ALSO_IN].find(
        ([path]) => pathname === path || pathname.startsWith(`${path}/`),
    );
    return entry ? placeTransitionName(entry[1]) : undefined;
};
