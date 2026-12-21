import React from 'react';
import clsx from 'clsx';

import DashboardPanel from '@components/common/dashboard-panel';
import ComingSoon from '@components/game/coming-soon';
import NeonButton from '@components/ui/neon-button';
import { HOME_PATH } from '@constants/routes';
import styles from './index.module.css';
import Icon, { ChestIcon, LockIcon, ShieldIcon } from '@components/ui/icon';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

/** The floors drawn in the preview, top first: the next floor to climb is the bottom one. */
const FLOORS = [6, 5, 4, 3, 2, 1];
/** The summit's floor, drawn at the top of the column. */
const SUMMIT = 50;

/**
 * The Tower, a planned mode: fifty floors of house wardens to climb with one pet, a chest
 * every fifth floor, and a season board of the highest climbers.
 *
 * A preview only. Nothing here reads or writes game state; the floors, warden and rewards
 * are sample content inside a Coming soon frame, so the shape of the mode can be seen before
 * it exists. As its mockup sets it, the floors are plank signs stacked up the painted tower,
 * the season's progress and the climb key stand on the sky to its left, and the board of the
 * highest climbers hangs to its right.
 */
const Tower: React.FC = () => {
    const navigate = useIsleNavigate();

    return (
        <DashboardPanel
            title="The Tower"
            description="Fifty floors. One pet. How high can you climb?"
            back={() => navigate(HOME_PATH)}
        >
            <ComingSoon
                className={styles.soon}
                note="Climb fifty floors of wardens with one pet, a chest every fifth floor, and a season board of the highest climbers."
            >
                <div className={styles.layout}>
                    <div className={styles.side}>
                        <div className={styles.progress}>
                            <span className={styles.ring}>
                                <b>0%</b>
                            </span>
                            <span className={styles.best}>
                                <b>0 / 50</b>
                                <small>best floor this season</small>
                            </span>
                        </div>
                        <p className={styles.caption}>
                            Your next milestone chest is on floor <b>5</b>.
                        </p>
                        <NeonButton tone="azure">Climb to floor 1</NeonButton>
                    </div>

                    <ol className={styles.column}>
                        <li className={styles.summit}>
                            <span className={styles.crystal} />
                            <b className={styles.sign}>{SUMMIT} · The Summit</b>
                            <small>Nobody has reached it yet</small>
                        </li>
                        {/* The floors between the highest one drawn and the summit: 7 to 49. */}
                        <li className={styles.gap}>{SUMMIT - FLOORS[0] - 1} floors between</li>
                        {FLOORS.map((floor) => {
                            const next = floor === 1;
                            const chest = floor % 5 === 0;
                            return (
                                <li key={floor} className={clsx(styles.sign, styles.floor, next && styles.next)}>
                                    <span className={styles.number}>{floor}</span>
                                    <span className={styles.info}>
                                        <b>{next ? 'Warden 1' : 'Locked'}</b>
                                        <small>{next ? 'Next · Lv 1 · a Tank' : `Clear floor ${floor - 1} first`}</small>
                                    </span>
                                    <span className={clsx(styles.reward, chest && styles.chest)}>
                                        <Icon as={chest ? ChestIcon : next ? ShieldIcon : LockIcon} glow="none" noGap />
                                        {chest ? 'Chest' : '+XP'}
                                    </span>
                                </li>
                            );
                        })}
                        <li className={clsx(styles.sign, styles.base)}>The gate</li>
                    </ol>

                    <div className={styles.side}>
                        <div className={styles.board}>
                            <h3 className={styles.heading}>Highest climbers</h3>
                            <p className={styles.muted}>The season board fills as players climb.</p>
                        </div>
                    </div>
                </div>
            </ComingSoon>
        </DashboardPanel>
    );
};

export default Tower;
