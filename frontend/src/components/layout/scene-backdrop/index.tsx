import React from 'react';

import {
    BATTLE_PATH,
    BREED_PATH,
    LEADERBOARD_PATH,
    LEDGER_PATH,
    LEVELUP_PATH,
    MARKET_PATH,
    MARRIAGE_PATH,
    TEAM_BATTLE_PATH,
    TOWER_PATH,
    TRAIN_PATH,
    TRAINER_PATH,
} from '@constants/interactionRoutes';
import TimeTint from '@components/game/time-tint';
import type { AmbientPlace } from '@contexts/sound/ambience';
import arena from '@assets/sky/pages/arena.webp';
import hall from '@assets/sky/pages/hall.webp';
import lodge from '@assets/sky/pages/lodge.webp';
import market from '@assets/sky/pages/market.webp';
import marriage from '@assets/sky/pages/marriage.webp';
import nest from '@assets/sky/pages/nest.webp';
import potions from '@assets/sky/pages/potions.webp';
import sky from '@assets/sky/pages/sky.webp';
import stones from '@assets/sky/pages/stones.webp';
import tower from '@assets/sky/pages/tower.webp';
import training from '@assets/sky/pages/training.webp';
import styles from './index.module.css';

export type Scene =
    | 'sky'
    | 'arena'
    | 'nest'
    | 'hall'
    | 'stones'
    | 'training'
    | 'lodge'
    | 'potions'
    | 'tower'
    | 'market'
    | 'marriage';

/** Each place's painting (docs/plan-sky-islands.md, Other pages), made by `scripts/sky-art/`
 *  from its approved page mockup with the interface and the creatures painted out. */
const PAINTINGS: Readonly<Record<Scene, string>> = {
    sky,
    arena,
    nest,
    hall,
    stones,
    training,
    lodge,
    potions,
    tower,
    market,
    marriage,
};

/** The ambient sound each place plays, until the islands have sounds of their own. */
export const SOUND_OF: Readonly<Record<Scene, AmbientPlace>> = {
    sky: 'shore',
    arena: 'arena',
    nest: 'nest',
    hall: 'hall',
    stones: 'hall',
    training: 'shore',
    lodge: 'nest',
    potions: 'market',
    tower: 'hall',
    market: 'market',
    marriage: 'shore',
};

const SCENE_BY_PATH: [string, Scene][] = [
    [BATTLE_PATH, 'arena'],
    [TEAM_BATTLE_PATH, 'arena'],
    [BREED_PATH, 'nest'],
    [TRAINER_PATH, 'lodge'],
    [LEADERBOARD_PATH, 'hall'],
    [LEDGER_PATH, 'stones'],
    [TRAIN_PATH, 'training'],
    [LEVELUP_PATH, 'potions'],
    [TOWER_PATH, 'tower'],
    [MARKET_PATH, 'market'],
    [MARRIAGE_PATH, 'marriage'],
];

/** The place a page happens in; anything without a place of its own is out in the open sky. */
export const sceneFor = (pathname: string): Scene =>
    SCENE_BY_PATH.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1] ?? 'sky';

/**
 * The world behind every page: its own island, close up, in the Sky Islands' daylight (the
 * arena for battles, the nest for breeding, the Hall of Champions for the leaderboard, the
 * Ledger Stones, the Training Ground, the Trainer's Lodge, the potion island for levelling up,
 * the Tower, the Sky Market and the wedding island), and the open sky for everything else. Each is one still painting, framed from the bottom
 * centre so its island stays in view at every screen shape. Pure decoration; `dim` softens it a
 * little under a page's panels.
 */
const SceneBackdrop: React.FC<{ scene: Scene; dim?: boolean }> = ({ scene, dim = false }) => (
    <div className={styles.backdrop} aria-hidden>
        {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
        <div className={styles.painting} style={{ backgroundImage: `url("${PAINTINGS[scene]}")` }} />
        <TimeTint />
        {dim && <div className={styles.dim} />}
    </div>
);

export default SceneBackdrop;
