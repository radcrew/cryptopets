import React from 'react';

import painting from '@assets/isle/market/scene.webp';
import layers from './layers.module.css';
import styles from './market.module.css';

// The lanterns strung across the square, in the painting's own 1600 by 900 frame.
const LANTERNS: [number, number][] = [
    [93, 88], [184, 110], [275, 128], [364, 138], [452, 144], [543, 143], [631, 135], [720, 125],
    [895, 125], [985, 138], [1074, 142], [1160, 140], [1250, 135], [1334, 127], [1424, 109], [1509, 87],
];

/**
 * The market on the Moonlit Isle: a harbour street at night, boats at the quay, stalls under
 * striped awnings and strings of lanterns over a cobbled square (docs/plan-moonlit-isle.md).
 * The art is one still painting; the lanterns' glow breathes over it, in its own coordinates.
 */
const MarketScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
        <div className={layers.layer} style={{ backgroundImage: `url("${painting}")` }} />
        <svg className={layers.life} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
            <defs>
                <radialGradient id="market-glow">
                    <stop offset="0" stopColor="#ffc46a" stopOpacity=".55" />
                    <stop offset="1" stopColor="#ffc46a" stopOpacity="0" />
                </radialGradient>
            </defs>
            {LANTERNS.map(([x, y], i) => (
                <circle
                    key={x}
                    className={styles.glow}
                    style={{ animationDelay: `${-(i % 5) * 0.55}s` }}
                    cx={x}
                    cy={y}
                    r="34"
                    fill="url(#market-glow)"
                />
            ))}
        </svg>
    </>
);

export default MarketScene;
