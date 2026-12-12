import React from 'react';

import painting from '@assets/isle/arena/scene.webp';
import layers from './layers.module.css';
import styles from './arena.module.css';

// Points in the painting's own 1600 by 900 frame, so what moves stays on what it belongs to.
const TWINKLES: [number, number][] = [
    [1575, 170], [1476, 124], [1061, 140], [1073, 188], [662, 57], [428, 29], [1300, 44], [1130, 49],
];
// The lanterns held up in the stands, the lighthouse's lamp and the torches by the doorways.
const LANTERNS: [number, number][] = [
    [196, 448], [1131, 447], [1240, 452], [1378, 450], [415, 546], [1445, 540], [739, 468],
    [264, 646], [400, 636], [1205, 640], [1352, 640],
];
const GLINTS: [number, number, number][] = [
    [920, 560, 70], [946, 600, 52], [928, 642, 40], [952, 682, 30],
];
const BRAZIERS = [70, 1530];
const BRAZIER_TOP = 452;
/** The painting has the braziers' fire; this makes it flicker and throw embers. */
const Fire: React.FC<{ x: number }> = ({ x }) => (
    <g>
        <circle className={styles.glow} cx={x} cy={BRAZIER_TOP - 18} r="90" fill="url(#arena-glow)" />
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
 * on the moonlit sea (docs/plan-moonlit-isle.md). The art is one still painting; what moves is
 * drawn here over it, in its own coordinates and with the same cover-from-the-bottom framing,
 * so a flicker stays on its lantern at every screen shape.
 */
const ArenaScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
        <div className={layers.layer} style={{ backgroundImage: `url("${painting}")` }} />
        <svg className={layers.life} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
            <defs>
                <radialGradient id="arena-glow">
                    <stop offset="0" stopColor="#ffb45a" stopOpacity=".42" />
                    <stop offset="1" stopColor="#ffb45a" stopOpacity="0" />
                </radialGradient>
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
                <Fire key={x} x={x} />
            ))}
        </svg>
    </>
);

export default ArenaScene;
