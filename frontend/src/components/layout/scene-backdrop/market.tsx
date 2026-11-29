import React from 'react';

import sky from '@assets/isle/market/sky.svg';
import far from '@assets/isle/market/far.svg';
import mid from '@assets/isle/market/mid.svg';
import near from '@assets/isle/market/near.svg';
import layers from './layers.module.css';
import styles from './market.module.css';

const LAYERS = [sky, far, mid, near];

// The lanterns strung across the square, in the layers' own 1600 by 900 frame.
const LANTERNS: [number, number][] = [
    [89, 81], [178, 105], [267, 122], [356, 133], [444, 139], [533, 139], [622, 132], [711, 120],
    [889, 120], [978, 132], [1067, 139], [1156, 139], [1244, 133], [1333, 122], [1422, 105], [1511, 81],
];

/**
 * The market on the Moonlit Isle: a harbour street at night, boats at the quay, stalls under
 * striped awnings and strings of lanterns over a cobbled square (docs/plan-moonlit-isle.md).
 * The art is four still layers; the lanterns' glow breathes over them, in their own
 * coordinates.
 */
const MarketScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small layer as a data URL with quotes inside it. */}
        {LAYERS.map((src) => (
            <div key={src} className={layers.layer} style={{ backgroundImage: `url("${src}")` }} />
        ))}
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
