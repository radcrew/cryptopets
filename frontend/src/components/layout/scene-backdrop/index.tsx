import React from 'react';
import clsx from 'clsx';

import {
    BATTLE_PATH,
    BREED_PATH,
    INVENTORY_PATH,
    LEADERBOARD_PATH,
    LEDGER_PATH,
    MARKET_PATH,
    MARRIAGE_PATH,
    TEAM_BATTLE_PATH,
} from '@constants/interactionRoutes';
import ArenaScene from './arena';
import styles from './index.module.css';

export type Scene = 'shore' | 'arena' | 'nest' | 'hall' | 'market';

const SCENE_BY_PATH: [string, Scene][] = [
    [BATTLE_PATH, 'arena'],
    [TEAM_BATTLE_PATH, 'arena'],
    [BREED_PATH, 'nest'],
    [MARRIAGE_PATH, 'nest'],
    [LEADERBOARD_PATH, 'hall'],
    // The stones stand on the Hall of Champions' floor: the record of every fight.
    [LEDGER_PATH, 'hall'],
    [INVENTORY_PATH, 'market'],
    [MARKET_PATH, 'market'],
];

/** The place a page happens in; anything without a place of its own is on the Shore at night. */
export const sceneFor = (pathname: string): Scene =>
    SCENE_BY_PATH.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1] ?? 'shore';

/** Fixed rather than random, so a scene looks the same on every visit. */
const STARS = Array.from({ length: 60 }, (_, i) => ({ left: (i * 37.7) % 100, top: (i * 23.3) % 60, delay: -((i * 0.61) % 3) }));
const Stars: React.FC = () => (
    <>
        {STARS.map((s, i) => (
            <span
                key={i}
                className={styles.star}
                style={{ left: `${s.left}%`, top: `${s.top}%`, animationDelay: `${s.delay}s` }}
            />
        ))}
    </>
);

/**
 * The world behind every page: the arena for battles (illustrated, see `./arena`), the nest
 * for breeding and marriage,
 * the Hall of Champions for the leaderboard, the market for the bag, and the Shore at night
 * for everything else. Pure decoration in CSS and SVG; `dim` darkens it under a page's panels.
 */
const SceneBackdrop: React.FC<{ scene: Scene; dim?: boolean }> = ({ scene, dim = false }) => (
    <div className={clsx(styles.backdrop, styles[scene])} aria-hidden>
        {scene === 'shore' && (
            <>
                <Stars />
                <div className={styles.sea} />
                <div className={styles.sand} />
            </>
        )}
        {scene === 'arena' && <ArenaScene />}
        {scene === 'nest' && (
            <>
                <Stars />
                <div className={styles.rock} />
            </>
        )}
        {scene === 'hall' && (
            <>
                <span className={clsx(styles.pillar, styles.pillarLeft)} />
                <span className={clsx(styles.pillar, styles.pillarRight)} />
                <span className={styles.rays} />
            </>
        )}
        {scene === 'market' && (
            <>
                <Stars />
                <div className={styles.awning} />
                {[14, 32, 50, 68, 86].map((x, i) => (
                    <span key={x} className={styles.lantern} style={{ left: `${x}%`, animationDelay: `${-i * 0.7}s` }} />
                ))}
            </>
        )}
        {dim && <div className={styles.dim} />}
    </div>
);

export default SceneBackdrop;
