import React from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';
import { useBattleConfig } from '@shared/core';

import { BATTLE_PATH, TEAM_BATTLE_PATH } from '@constants/routes';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

const MODES = [
    { path: BATTLE_PATH, label: 'Duel' },
    { path: TEAM_BATTLE_PATH, label: 'Team 3v3' },
] as const;

type ArenaModesProps = {
    children?: React.ReactNode;
    /** A battle is being started or fought: the switch, and the page's own tabs passed as
     *  children, cannot be used, since leaving would drop the battle's screen. */
    locked?: boolean;
};

/**
 * The arena's mode switch: a duel or a team battle. Each mode is its own page, so this only
 * moves between them; it draws no switch while the backend does not accept team battles, when
 * there is only one mode to be in. Anything passed as children sits on the same row.
 *
 * Drawn as two small planks rather than a slot of tabs, so it does not read as a second copy of
 * the page's own tabs beside it: those switch a view of this page, this goes to another one.
 */
const ArenaModes: React.FC<ArenaModesProps> = ({ children, locked = false }) => {
    const navigate = useIsleNavigate();
    const { pathname } = useLocation();
    const { data: config } = useBattleConfig();

    const modes = config?.team?.enabled ? (
        <nav className={styles.modes} aria-label="Battle mode">
            {MODES.map(({ path, label }) => {
                const here = pathname === path || pathname.startsWith(`${path}/`);
                return (
                    <button
                        key={path}
                        type="button"
                        className={clsx(styles.mode, here && styles.here)}
                        onClick={() => navigate(path)}
                        aria-current={here ? 'page' : undefined}
                    >
                        {label}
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
