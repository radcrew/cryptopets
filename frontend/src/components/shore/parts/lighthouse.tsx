import React from 'react';
import { usePulseRound } from '@shared/core';

import { FRAME, LAMP } from '../village';
import styles from './lighthouse.module.css';

/**
 * The lighthouse out at sea flashes on every drand round: the same beat the moon shows, and the
 * one every battle is seeded from (docs/plan-moonlit-isle.md).
 *
 * The lighthouse is in the village painting; this draws only the flash and its beams, on the
 * painted lamp. They are keyed by the round, so they remount on the beat and their CSS animation
 * starts over, with no timers here. Decoration: the moon already names the round for screen
 * readers.
 */
const Lighthouse: React.FC = () => {
    const { round } = usePulseRound();

    return (
        <svg
            className={styles.light}
            style={{ left: `${(LAMP.x / FRAME.width) * 100}%`, top: `${(LAMP.y / FRAME.height) * 100}%` }}
            viewBox="0 0 120 44"
            aria-hidden
        >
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
                <path d="M60 22L0 13V31Z" fill="url(#lighthouse-beam-left)" />
                <path d="M60 22L120 13V31Z" fill="url(#lighthouse-beam-right)" />
            </g>
            <circle key={`lamp${round}`} className={styles.lamp} cx="60" cy="22" r="10" fill="url(#lighthouse-glow)" />
        </svg>
    );
};

export default Lighthouse;
