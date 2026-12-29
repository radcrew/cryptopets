import { useBattleConfig, usePetList } from '@shared/core';

import { BATTLE_PATH, TEAM_BATTLE_PATH } from '@constants/routes';

export type ArenaMode = 'duel' | 'team';

const STORAGE_KEY = 'cp.arena.mode';
/** A team battle needs a squad of three. */
const SQUAD = 3;

/** Remembers the mode the player chose, so the Arena opens on it next time. */
export const rememberArenaMode = (mode: ArenaMode) => {
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, mode);
    } catch {
        // Storage can be blocked; the Arena then opens on its default, which is harmless.
    }
};

const readArenaMode = (): ArenaMode | null => {
    try {
        const mode = globalThis.localStorage?.getItem(STORAGE_KEY);
        return mode === 'duel' || mode === 'team' ? mode : null;
    } catch {
        return null;
    }
};

/**
 * Where the Arena opens, from the dock's Battle key and the Shore's arena: the mode the player
 * last chose there, or else Team 3v3 for a player with a squad's worth of pets while team battles
 * are open, or else the duel. A player with fewer than three pets would only meet "a team battle
 * needs three pets" on the team page.
 */
export function useArenaPath(): string {
    const { data: config } = useBattleConfig();
    const { pets } = usePetList();
    if (!config?.team?.enabled) return BATTLE_PATH;
    const chosen = readArenaMode();
    if (chosen) return chosen === 'team' ? TEAM_BATTLE_PATH : BATTLE_PATH;
    return pets.length >= SQUAD ? TEAM_BATTLE_PATH : BATTLE_PATH;
}
