import React from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';
import { useBattleConfig } from '@shared/core';

import { BATTLE_PATH, TEAM_BATTLE_PATH } from '@constants/routes';
import duelIcon from '@assets/sky/dock/battle.webp';
import teamIcon from '@assets/sky/places/team.webp';
import { rememberArenaMode, type ArenaMode } from './entry';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

const MODES: readonly { mode: ArenaMode; path: string; label: string; sub: string; icon: string }[] = [
    { mode: 'team', path: TEAM_BATTLE_PATH, label: 'Team 3v3', sub: 'Three on three', icon: teamIcon },
    { mode: 'duel', path: BATTLE_PATH, label: 'Duel', sub: 'One on one', icon: duelIcon },
];

type ArenaModesProps = {
    children?: React.ReactNode;
    /** A battle is being started or fought: the switch, and the page's own tabs passed as
     *  children, cannot be used, since leaving would drop the battle's screen. */
    locked?: boolean;
};

/**
 * The arena's mode switch: a team battle or a duel. Each mode is its own page, so this only
 * moves between them, and remembers the choice so the Arena opens on it next time (`entry.ts`);
 * it draws no switch while the backend does not accept team battles, when there is only one mode
 * to be in. Anything passed as children (the page's own tabs) sits on the row under the title.
 *
 * On a wide window the two modes stand as large tiles in a rail down the screen's left, each with
 * its painted icon, so which game is being played reads at a glance; the page makes room for the
 * rail. Narrower, they stand as two small planks on the row beside the page's tabs.
 */
const ArenaModes: React.FC<ArenaModesProps> = ({ children, locked = false }) => {
    const navigate = useIsleNavigate();
    const { pathname } = useLocation();
    const { data: config } = useBattleConfig();

    const modes = config?.team?.enabled ? (
        <nav className={styles.modes} aria-label="Battle mode">
            {MODES.map(({ mode, path, label, sub, icon }) => {
                const here = pathname === path || pathname.startsWith(`${path}/`);
                return (
                    <button
                        key={path}
                        type="button"
                        className={clsx(styles.mode, here && styles.here)}
                        onClick={() => {
                            rememberArenaMode(mode);
                            if (!here) navigate(path);
                        }}
                        aria-current={here ? 'page' : undefined}
                    >
                        <img className={styles.icon} src={icon} alt="" draggable={false} />
                        <span className={styles.label}>{label}</span>
                        <span className={styles.sub}>{sub}</span>
                    </button>
                );
            })}
        </nav>
    ) : null;

    // The page's own controls share the row, so the switch costs no height of its own. A
    // fieldset, so locking it disables every key on the row at once, the page's tabs included.
    return (
        <fieldset className={styles.row} disabled={locked} title={locked ? 'Wait for the battle to finish' : undefined}>
            {children}
            {modes}
        </fieldset>
    );
};

export default ArenaModes;
