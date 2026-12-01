import React from 'react';

import sky from '@assets/isle/arena/sky.svg';
import far from '@assets/isle/arena/far.svg';
import mid from '@assets/isle/arena/mid.svg';
import near from '@assets/isle/arena/near.svg';
import layers from './layers.module.css';
import styles from './arena.module.css';

const LAYERS = [sky, far, mid, near];

// Points in the layers' own 1600 by 900 frame, so what moves stays on what it belongs to.
const TWINKLES: [number, number][] = [
    [1551, 248], [158, 171], [155, 39], [98, 80], [289, 87], [1564, 295], [1118, 229], [388, 270],
    [293, 318], [855, 124], [1580, 135], [1230, 270], [898, 97], [1201, 57], [746, 204],
];
const LANTERNS: [number, number][] = [
    [1115.6, 448.7], [1236.4, 448.6], [1454.7, 447.3], [312.6, 536.7], [1438.3, 537.6],
];
const GLINTS: [number, number, number][] = [
    [920, 560, 70], [946, 600, 52], [928, 642, 40], [952, 682, 30],
];
const BRAZIERS = [70, 1530];
const BRAZIER_TOP = 452;
const Flame: React.FC<{ x: number }> = ({ x }) => (
    <g>
        <circle className={styles.glow} cx={x} cy={BRAZIER_TOP - 18} r="90" fill="url(#arena-glow)" />
        <path
            className={styles.tongue}
            style={{ animationDelay: '-0.3s' }}
            d={`M${x - 34} ${BRAZIER_TOP}C${x - 40} ${BRAZIER_TOP - 22} ${x - 24} ${BRAZIER_TOP - 34} ${x - 20} ${BRAZIER_TOP - 52}C${x - 8} ${BRAZIER_TOP - 36} ${x - 4} ${BRAZIER_TOP - 18} ${x - 2} ${BRAZIER_TOP}Z`}
            fill="url(#arena-flame)"
        />
        <path
            className={styles.tongue}
            d={`M${x - 24} ${BRAZIER_TOP}C${x - 30} ${BRAZIER_TOP - 30} ${x - 10} ${BRAZIER_TOP - 50} ${x} ${BRAZIER_TOP - 84}C${x + 10} ${BRAZIER_TOP - 50} ${x + 30} ${BRAZIER_TOP - 30} ${x + 24} ${BRAZIER_TOP}Z`}
            fill="url(#arena-flame)"
        />
        <path
            className={styles.tongue}
            style={{ animationDelay: '-0.55s' }}
            d={`M${x + 2} ${BRAZIER_TOP}C${x + 4} ${BRAZIER_TOP - 18} ${x + 10} ${BRAZIER_TOP - 32} ${x + 22} ${BRAZIER_TOP - 46}C${x + 26} ${BRAZIER_TOP - 30} ${x + 40} ${BRAZIER_TOP - 20} ${x + 34} ${BRAZIER_TOP}Z`}
            fill="url(#arena-flame)"
        />
        {[-12, 4, 16].map((dx, i) => (
            <circle
                key={dx}
                className={styles.ember}
                style={{ animationDelay: `${-i * 0.7}s` }}
                cx={x + dx}
                cy={BRAZIER_TOP - 60}
                r="2.4"
                fill="#ffd98a"
            />
        ))}
    </g>
);

/**
 * The arena on the Moonlit Isle: an old stone ring on the island's cliff, its great gate open
 * on the moonlit sea (docs/plan-moonlit-isle.md). The art is four still layers; what moves is
 * drawn here over them, in their own coordinates and with the same cover-from-the-bottom
 * framing, so a flame stays on its brazier at every screen shape.
 */
const ArenaScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small layer as a data URL with quotes inside it. */}
        {LAYERS.map((src) => (
            <div key={src} className={layers.layer} style={{ backgroundImage: `url("${src}")` }} />
        ))}
        <svg className={layers.life} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
            <defs>
                <radialGradient id="arena-glow">
                    <stop offset="0" stopColor="#ffb45a" stopOpacity=".42" />
                    <stop offset="1" stopColor="#ffb45a" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="arena-flame" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0" stopColor="#fff1c4" />
                    <stop offset=".45" stopColor="#ffb45a" />
                    <stop offset="1" stopColor="#e0532e" />
                </linearGradient>
            </defs>
            {TWINKLES.map(([x, y], i) => (
                <circle
                    key={`${x}-${y}`}
                    className={styles.twinkle}
                    style={{ animationDelay: `${-(i % 5) * 0.8}s` }}
                    cx={x}
                    cy={y}
                    r="1.8"
                    fill="#f6f4ff"
                />
            ))}
            {GLINTS.map(([x, y, w], i) => (
                <rect
                    key={y}
                    className={styles.glint}
                    style={{ animationDelay: `${-i * 0.9}s` }}
                    x={x - w / 2}
                    y={y}
                    width={w}
                    height="3"
                    rx="1.5"
                    fill="#f4f5ff"
                />
            ))}
            {LANTERNS.map(([x, y], i) => (
                <circle
                    key={`${x}-${y}`}
                    className={styles.lantern}
                    style={{ animationDelay: `${-i * 0.45}s` }}
                    cx={x}
                    cy={y}
                    r="10"
                    fill="#ffb45a"
                />
            ))}
            {BRAZIERS.map((x) => (
                <Flame key={x} x={x} />
            ))}
        </svg>
    </>
);

export default ArenaScene;
