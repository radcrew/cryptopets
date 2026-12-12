import React from 'react';

import { FRAME } from '../village';
import styles from './village-life.module.css';

// Points on the village painting, in its 1600 by 900 frame, measured off the painting itself
// (docs/plan-moonlit-isle.md), so each flicker stays on its own light at every size.

/** Stars in the open sky, clear of the moon, the Hall and the Tower. */
const STARS: [number, number][] = [
    [60, 40], [188, 70], [305, 109], [232, 154], [600, 60], [700, 140], [820, 40], [900, 190],
    [1040, 80], [1250, 120], [1180, 30], [1420, 60], [1570, 90], [1330, 210],
];

/** Windows: the Arena's row of arches, the Tower's lights, the hatchery's round windows, the
 *  barracks' door and the Hall's open doors. */
const WINDOWS: [number, number][] = [
    [1225, 427], [1251, 414], [1277, 401], [1299, 392], [1323, 389], [1352, 383], [1378, 385],
    [1405, 385], [1429, 390], [1456, 399], [1478, 408], [1495, 181], [1490, 214], [1489, 249],
    [200, 555], [128, 608], [576, 540], [427, 281],
];

/** Open flames and lanterns: the Hall's braziers, the Arena's torches, the market's lanterns
 *  and the small fire inside the stone circle. */
const FLAMES: [number, number, number][] = [
    [330, 300, 16], [500, 330, 16], [1190, 445, 18], [1533, 450, 18], [844, 475, 12], [876, 480, 10],
    [954, 490, 12], [1507, 677, 14],
];

/** Glows that breathe slowly: the Hall's lit doors, the hatchery's windows, the market's
 *  lamplight on the sand, the runes on the stones and the Arena's gate, each in its own light. */
const GLOWS: { x: number; y: number; r: number; color: string; seconds: number }[] = [
    { x: 427, y: 290, r: 36, color: '#ffd890', seconds: 4.2 },
    { x: 170, y: 580, r: 52, color: '#ffd27a', seconds: 3.4 },
    { x: 845, y: 580, r: 40, color: '#ffc46a', seconds: 3.8 },
    { x: 1440, y: 630, r: 60, color: '#b58cff', seconds: 2.8 },
    { x: 1363, y: 500, r: 42, color: '#ff4fb0', seconds: 2.4 },
];

/** Glints on the sea: the moon's path below it, and the lighthouse's reflection below its islet.
 *  Centre, top and width. */
const GLINTS: [number, number, number][] = [
    [1300, 306, 40], [1290, 318, 30], [985, 360, 10], [985, 385, 8],
];

/** Fireflies drifting in the grass round the old tree and over the open ground. */
const FIREFLIES: [number, number][] = [
    [60, 620], [150, 470], [330, 720], [250, 820], [420, 600], [700, 760], [1150, 760], [1250, 700],
    [1580, 520], [40, 780],
];

/**
 * What moves in the village, over its still painting: stars twinkle, windows and flames flicker,
 * the Hall's doors, the hatchery, the market, the runes and the Arena's gate breathe their light,
 * the sea glints, and fireflies drift. Pure decoration, still under reduced motion.
 */
const VillageLife: React.FC = () => (
    <svg className={styles.life} viewBox={`0 0 ${FRAME.width} ${FRAME.height}`} preserveAspectRatio="none" aria-hidden>
        <defs>
            <radialGradient id="village-flame">
                <stop offset="0" stopColor="#fff1c4" stopOpacity=".9" />
                <stop offset=".35" stopColor="#ffb45a" stopOpacity=".5" />
                <stop offset="1" stopColor="#ffb45a" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="village-firefly">
                <stop offset="0" stopColor="#f4ffb0" />
                <stop offset=".4" stopColor="#d8f27a" stopOpacity=".7" />
                <stop offset="1" stopColor="#d8f27a" stopOpacity="0" />
            </radialGradient>
            {GLOWS.map(({ color }, i) => (
                <radialGradient key={`${color}-${i}`} id={`village-glow-${i}`}>
                    <stop offset="0" stopColor={color} stopOpacity=".55" />
                    <stop offset="1" stopColor={color} stopOpacity="0" />
                </radialGradient>
            ))}
        </defs>
        {STARS.map(([x, y], i) => (
            <circle key={`${x}-${y}`} className={styles.twinkle} style={{ animationDelay: `${-(i % 5) * 0.8}s` }} cx={x} cy={y} r="1.6" fill="#f6f4ff" />
        ))}
        {GLINTS.map(([x, y, w], i) => (
            <rect key={y} className={styles.glint} style={{ animationDelay: `${-i * 0.9}s` }} x={x - w / 2} y={y} width={w} height="2.5" rx="1.25" fill="#f4f5ff" />
        ))}
        {GLOWS.map(({ x, y, r, seconds }, i) => (
            <circle key={`${x}-${y}`} className={styles.breathe} style={{ animationDuration: `${seconds}s` }} cx={x} cy={y} r={r} fill={`url(#village-glow-${i})`} />
        ))}
        {WINDOWS.map(([x, y], i) => (
            <circle key={`${x}-${y}`} className={styles.window} style={{ animationDelay: `${-i * 0.37}s` }} cx={x} cy={y} r="7" fill="#ffc46a" />
        ))}
        {FLAMES.map(([x, y, r], i) => (
            <circle key={`${x}-${y}`} className={styles.flame} style={{ animationDelay: `${-i * 0.23}s` }} cx={x} cy={y} r={r} fill="url(#village-flame)" />
        ))}
        {FIREFLIES.map(([x, y], i) => (
            <circle
                key={`${x}-${y}`}
                className={styles.firefly}
                style={{ animationDelay: `${-i * 0.9}s`, animationDuration: `${7 + (i % 4)}s` }}
                cx={x}
                cy={y}
                r="5"
                fill="url(#village-firefly)"
            />
        ))}
    </svg>
);

export default VillageLife;
