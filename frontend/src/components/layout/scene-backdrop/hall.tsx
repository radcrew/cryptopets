import React from 'react';

import sky from '@assets/isle/hall/sky.svg';
import far from '@assets/isle/hall/far.svg';
import mid from '@assets/isle/hall/mid.svg';
import near from '@assets/isle/hall/near.svg';
import layers from './layers.module.css';
import styles from './hall.module.css';

const LAYERS = [sky, far, mid, near];

// Points in the layers' own 1600 by 900 frame: dust drifting in the moonbeam.
const MOTES: [number, number][] = [
    [830, 547], [645, 406], [885, 545], [875, 383], [852, 617], [740, 666], [850, 181], [834, 384],
    [650, 522], [697, 413], [902, 393], [805, 711], [780, 216], [882, 235],
];

/**
 * The Hall of Champions on the Moonlit Isle: a marble hall with gold trim and champions'
 * banners, the trophy in its apse, the Ledger's stones on the floor, and moonlight falling
 * through an oculus in the vault (docs/plan-moonlit-isle.md). The art is four still layers;
 * the moonbeam and the dust in it move over them, in their own coordinates.
 */
const HallScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small layer as a data URL with quotes inside it. */}
        {LAYERS.map((src) => (
            <div key={src} className={layers.layer} style={{ backgroundImage: `url("${src}")` }} />
        ))}
        <svg className={layers.life} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
            <defs>
                <linearGradient id="hall-beam" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#dfe2ff" stopOpacity=".32" />
                    <stop offset=".7" stopColor="#dfe2ff" stopOpacity=".1" />
                    <stop offset="1" stopColor="#dfe2ff" stopOpacity="0" />
                </linearGradient>
            </defs>
            <path className={styles.beam} d="M690 70H910L1040 820H560Z" fill="url(#hall-beam)" />
            {MOTES.map(([x, y], i) => (
                <circle
                    key={`${x}-${y}`}
                    className={styles.mote}
                    style={{ animationDelay: `${-i * 0.8}s`, animationDuration: `${9 + (i % 5)}s` }}
                    cx={x}
                    cy={y}
                    r="2.2"
                    fill="#f4f2ff"
                />
            ))}
        </svg>
    </>
);

export default HallScene;
