import React from 'react';

import painting from '@assets/isle/nest/scene.webp';
import layers from './layers.module.css';
import styles from './nest.module.css';

// Points in the painting's own 1600 by 900 frame, so what moves stays on what it belongs to.
const LANTERNS: [number, number][] = [
    [340, 183],
    [1270, 152],
    [565, 92],
    [1048, 98],
];
const BLOSSOMS: [number, number][] = [
    [80, 163], [90, 282], [108, 402], [100, 520], [92, 636], [70, 757],
    [1521, 164], [1522, 280], [1526, 407], [1510, 520], [1520, 638], [1498, 760],
];
const FIREFLIES: [number, number][] = [
    [1303, 464], [1107, 419], [401, 673], [895, 508], [490, 734], [975, 561], [763, 677],
    [1085, 537], [1223, 666], [885, 449], [1350, 483], [701, 612],
];

/**
 * The nest on the Moonlit Isle: a hollow in an ancient tree, a round window on the moon, cloth
 * drapes, glowing vines and the rim of a woven straw nest (docs/plan-moonlit-isle.md). The art
 * is one still painting; the lanterns' glow, the blossoms and the fireflies move over it, in
 * its own coordinates.
 */
const NestScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
        <div className={layers.layer} style={{ backgroundImage: `url("${painting}")` }} />
        <svg className={layers.life} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
            <defs>
                <radialGradient id="nest-lantern">
                    <stop offset="0" stopColor="#ffc46a" stopOpacity=".5" />
                    <stop offset="1" stopColor="#ffc46a" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="nest-firefly">
                    <stop offset="0" stopColor="#f4ffb0" />
                    <stop offset=".4" stopColor="#d8f27a" stopOpacity=".7" />
                    <stop offset="1" stopColor="#d8f27a" stopOpacity="0" />
                </radialGradient>
            </defs>
            {LANTERNS.map(([x, y], i) => (
                <circle
                    key={x}
                    className={styles.lantern}
                    style={{ animationDelay: `${-i * 0.6}s` }}
                    cx={x}
                    cy={y}
                    r="70"
                    fill="url(#nest-lantern)"
                />
            ))}
            {BLOSSOMS.map(([x, y], i) => (
                <circle
                    key={`${x}-${y}`}
                    className={styles.blossom}
                    style={{ animationDelay: `${-(i % 6) * 0.5}s` }}
                    cx={x}
                    cy={y}
                    r="14"
                    fill="#f28ab6"
                />
            ))}
            {FIREFLIES.map(([x, y], i) => (
                <circle
                    key={`${x}-${y}`}
                    className={styles.firefly}
                    style={{ animationDelay: `${-i * 0.9}s`, animationDuration: `${7 + (i % 4)}s` }}
                    cx={x}
                    cy={y}
                    r="7"
                    fill="url(#nest-firefly)"
                />
            ))}
        </svg>
    </>
);

export default NestScene;
