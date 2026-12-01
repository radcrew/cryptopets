import React from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';
import { useBattleConfig } from '@shared/core';

import { BATTLE_PATH, TEAM_BATTLE_PATH } from '@constants/interactionRoutes';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

const MODES = [
    { path: BATTLE_PATH, label: 'Duel' },
    { path: TEAM_BATTLE_PATH, label: 'Team 3v3' },
] as const;

/**
 * The arena's mode switch: a duel or a team battle. Each mode is its own page, so this only
 * moves between them; it draws no switch while the backend does not accept team battles, when
 * there is only one mode to be in. Anything passed as children sits on the same row.
 */
const ArenaModes: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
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

    // The page's own controls share the row, so the switch costs no height of its own.
    return (
        <div className={styles.row}>
            {children}
            {modes}
        </div>
    );
};

export default ArenaModes;
