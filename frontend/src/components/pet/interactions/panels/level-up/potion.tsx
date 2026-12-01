import React from 'react';
import clsx from 'clsx';

import styles from './index.module.css';

/** Bubbles in the elixir: where each starts, its size, and how far into its rise it begins. */
const BUBBLES = [
    { cx: 16, cy: 38, r: 1.6, delay: 0 },
    { cx: 22, cy: 41, r: 1.2, delay: -0.8 },
    { cx: 24.5, cy: 36, r: 1, delay: -1.6 },
];

/**
 * The level-up elixir standing between the two levels: one dose, one level, which is what a
 * level-up is. It bubbles gently, and hard while the pet drinks it (the transaction is on its
 * way). Drawn in a 40 by 52 box: a corked neck over a round flask of arcane violet.
 */
const Potion: React.FC<{ brewing: boolean }> = ({ brewing }) => (
    <svg className={clsx(styles.potion, brewing && styles.brewing)} viewBox="0 0 40 52" aria-hidden>
        <path className={styles.glass} d="M16 8 H24 V21.6 A14 14 0 1 1 16 21.6 Z" />
        <path className={styles.liquid} d="M10.9 28 Q15.4 26.4 20 28 T29.1 28 A11.5 11.5 0 1 1 10.9 28 Z" />
        {BUBBLES.map((b) => (
            <circle
                key={b.cx}
                className={styles.bubble}
                cx={b.cx}
                cy={b.cy}
                r={b.r}
                style={{ animationDelay: `${b.delay}s` }}
            />
        ))}
        <path className={styles.shine} d="M11.5 31.5 A10 10 0 0 1 16 25.5" />
        <rect className={styles.cork} x="14.5" y="1" width="11" height="8" rx="2.5" />
    </svg>
);

export default Potion;
