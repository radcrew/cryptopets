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
    TRAINER_PATH,
} from '@constants/interactionRoutes';
import TimeTint from '@components/game/time-tint';
import beach from '@assets/isle/shore/beach.webp';
import ArenaScene from './arena';
import HallScene from './hall';
import MarketScene from './market';
import NestScene from './nest';
import layers from './layers.module.css';
import styles from './index.module.css';

export type Scene = 'shore' | 'arena' | 'nest' | 'hall' | 'market';

const SCENE_BY_PATH: [string, Scene][] = [
    [BATTLE_PATH, 'arena'],
    [TEAM_BATTLE_PATH, 'arena'],
    [BREED_PATH, 'nest'],
    [MARRIAGE_PATH, 'nest'],
    // The Lodge is warm timber and lantern light, as the nest's hollow is.
    [TRAINER_PATH, 'nest'],
    [LEADERBOARD_PATH, 'hall'],
    // The stones stand on the Hall of Champions' floor: the record of every fight.
    [LEDGER_PATH, 'hall'],
    [INVENTORY_PATH, 'market'],
    [MARKET_PATH, 'market'],
];

/** The place a page happens in; anything without a place of its own is on the Shore at night. */
export const sceneFor = (pathname: string): Scene =>
    SCENE_BY_PATH.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1] ?? 'shore';

/**
 * The world behind every page: the arena for battles, the nest for breeding and marriage, the
 * Hall of Champions for the leaderboard and the Ledger, the market for the bag, and the Shore
 * at night for everything else. Every place is a painted Moonlit Isle scene (`./arena`,
 * `./nest`, `./hall`, `./market`, and the Shore's cove, which the home page shows too). Pure
 * decoration; `dim` darkens it under a page's panels.
 */
const SceneBackdrop: React.FC<{ scene: Scene; dim?: boolean }> = ({ scene, dim = false }) => (
    <div className={clsx(styles.backdrop, styles[scene])} aria-hidden>
        {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
        {scene === 'shore' && <div className={layers.layer} style={{ backgroundImage: `url("${beach}")` }} />}
        {scene === 'arena' && <ArenaScene />}
        {scene === 'nest' && <NestScene />}
        {scene === 'hall' && <HallScene />}
        {scene === 'market' && <MarketScene />}
        <TimeTint />
        {dim && <div className={styles.dim} />}
    </div>
);

export default SceneBackdrop;
