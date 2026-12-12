import React from 'react';

import painting from '@assets/isle/hall/scene.webp';
import layers from './layers.module.css';
import styles from './hall.module.css';

// Points in the painting's own 1600 by 900 frame: dust drifting in the moonbeam.
const MOTES: [number, number][] = [
    [830, 547], [645, 406], [885, 545], [875, 383], [852, 617], [740, 666], [850, 181], [834, 384],
    [650, 522], [697, 413], [902, 393], [805, 711], [780, 216], [882, 235],
];

/**
 * The Hall of Champions on the Moonlit Isle: a marble hall with gold trim and champions'
 * banners, the trophy in its apse, the Ledger's stones on the floor, and moonlight falling
 * through an oculus in the vault (docs/plan-moonlit-isle.md). The art is one still painting,
 * its moonbeam painted in; the beam breathes and the dust in it drifts over the painting, in its
 * own coordinates.
 */
const HallScene: React.FC = () => (
    <>
        {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
        <div className={layers.layer} style={{ backgroundImage: `url("${painting}")` }} />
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
