import React from 'react';

import { FRAME } from '../village';
import styles from './village-life.module.css';

// Points on the village painting, in its 1600 by 900 frame, measured off the painting itself
// (docs/plan-moonlit-isle.md), so each flicker stays on its own light at every size.

/** Stars in the open sky, clear of the moon, the Hall and the Tower. */
const STARS: [number, number][] = [
    [140, 60], [420, 40], [560, 118], [628, 32], [980, 70], [1082, 150], [1182, 40], [1340, 92],
    [1480, 140], [1560, 60], [362, 96], [690, 205], [920, 210], [1410, 230],
];

/** Windows: the Arena's row of arches and the Tower's two lights. */
const WINDOWS: [number, number][] = [
    [1263, 430], [1284, 418], [1309, 407], [1333, 400], [1355, 395], [1376, 392], [1399, 393],
    [1426, 395], [1452, 399], [1474, 407], [1495, 418], [1252, 262], [1254, 300],
];

/** Open flames and lanterns: the Arena's torches, the lanterns by the stones and the pier, the
 *  stall's lantern, and the camp's fire. */
const FLAMES: [number, number, number][] = [
    [1236, 446, 18], [1543, 444, 18], [817, 485, 14], [907, 432, 10], [932, 563, 14], [1040, 498, 12], [1182, 628, 30],
];

/** Glows that breathe slowly: the Hall's lit interior, the egg in the nest, the runes on the
 *  stones and the Arena's gate, each in its own light. */
const GLOWS: { x: number; y: number; r: number; color: string; seconds: number }[] = [
    { x: 272, y: 262, r: 30, color: '#ffd890', seconds: 4.2 },
    { x: 300, y: 585, r: 40, color: '#ffd27a', seconds: 3.4 },
    { x: 790, y: 540, r: 48, color: '#b58cff', seconds: 2.8 },
    { x: 1389, y: 490, r: 40, color: '#ff4fb0', seconds: 2.4 },
];

/** Glints on the path of moonlight across the sea: centre, top and width. */
const GLINTS: [number, number, number][] = [
    [800, 318, 60], [790, 346, 48], [806, 376, 38], [796, 404, 30],
];

/** Fireflies drifting in the grass round the old tree and the camp. */
const FIREFLIES: [number, number][] = [
    [150, 560], [220, 700], [330, 520], [420, 640], [90, 760], [380, 780], [560, 700], [1350, 720],
    [1480, 620], [1300, 800],
];

/**
 * What moves in the village, over its still painting: stars twinkle, windows and flames flicker,
 * the Hall, the egg, the runes and the Arena's gate breathe their light, the moonlight glints on
 * the sea, and fireflies drift. Pure decoration, still under reduced motion.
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
                <radialGradient key={color} id={`village-glow-${i}`}>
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
