import React from 'react';
import { usePulseRound } from '@shared/core';

import painting from '@assets/isle/shore/lighthouse.webp';
import styles from './lighthouse.module.css';

/**
 * A lighthouse on an islet at the horizon, its lamp flashing on every drand round: the same
 * beat the Pulse shows, and the one every battle is seeded from (docs/plan-moonlit-isle.md).
 *
 * The lighthouse is a painting; the flash and its beams are drawn over the painted lamp. They are
 * keyed by the round, so they remount on the beat and their CSS animation starts over, with no
 * timers here. Decoration: the Pulse already names the round for screen readers.
 */
const Lighthouse: React.FC = () => {
    const { round } = usePulseRound();

    return (
        <div className={styles.lighthouse} aria-hidden>
            <img className={styles.painting} src={painting} alt="" draggable={false} decoding="async" />
            <svg className={styles.light} viewBox="0 0 120 44">
                <defs>
                    <radialGradient id="lighthouse-glow">
                        <stop offset="0" stopColor="#fff3c4" stopOpacity=".95" />
                        <stop offset=".35" stopColor="#ffb45a" stopOpacity=".55" />
                        <stop offset="1" stopColor="#ffb45a" stopOpacity="0" />
                    </radialGradient>
                    <linearGradient id="lighthouse-beam-left" x1="1" y1="0" x2="0" y2="0">
                        <stop offset="0" stopColor="#ffe7a6" stopOpacity=".6" />
                        <stop offset="1" stopColor="#ffe7a6" stopOpacity="0" />
                    </linearGradient>
                    <linearGradient id="lighthouse-beam-right" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0" stopColor="#ffe7a6" stopOpacity=".6" />
                        <stop offset="1" stopColor="#ffe7a6" stopOpacity="0" />
                    </linearGradient>
                </defs>
                <g key={`beam${round}`} className={styles.beam}>
                    <path d="M60 22L0 11V33Z" fill="url(#lighthouse-beam-left)" />
                    <path d="M60 22L120 11V33Z" fill="url(#lighthouse-beam-right)" />
                </g>
                <circle key={`lamp${round}`} className={styles.lamp} cx="60" cy="22" r="14" fill="url(#lighthouse-glow)" />
            </svg>
        </div>
    );
};

export default Lighthouse;
