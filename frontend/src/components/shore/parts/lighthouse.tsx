import React from 'react';
import { usePulseRound } from '@shared/core';

import styles from './lighthouse.module.css';

/**
 * A lighthouse on an islet at the horizon, its lamp flashing on every drand round: the same
 * beat the Pulse shows, and the one every battle is seeded from (docs/plan-moonlit-isle.md).
 *
 * The lamp and its beams are keyed by the round, so they remount on the beat and their CSS
 * animation starts over, with no timers here. Decoration: the Pulse already names the round
 * for screen readers.
 */
const Lighthouse: React.FC = () => {
    const { round } = usePulseRound();

    return (
        <svg className={styles.lighthouse} viewBox="0 0 120 100" aria-hidden>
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
                <path d="M60 25L0 15V37Z" fill="url(#lighthouse-beam-left)" />
                <path d="M60 25L120 15V37Z" fill="url(#lighthouse-beam-right)" />
            </g>
            {/* The islet, and the tower in cream and rose bands. */}
            <path d="M36 92C40 84 48 80 58 80S78 83 84 92Z" fill="#1a1f4a" />
            <path d="M44 92C47 88 52 86 58 86S70 88 74 92Z" fill="#232a5e" />
            <path d="M53 82L55 38H65L67 82Z" fill="#e9e4f6" />
            <path d="M54.2 72H65.8L66.3 79H53.7Z" fill="#b94a6e" />
            <path d="M54.8 58H65.2L65.6 64H54.4Z" fill="#b94a6e" />
            <path d="M55.3 45H64.7L65 50H55Z" fill="#b94a6e" />
            <rect x="51.5" y="35" width="17" height="3.5" rx="1" fill="#2a2f66" />
            <rect x="55" y="22" width="10" height="13" rx="1.5" fill="#ffd98a" />
            <path d="M53 22H67L60 14Z" fill="#2a2f66" />
            <circle key={`lamp${round}`} className={styles.lamp} cx="60" cy="28" r="16" fill="url(#lighthouse-glow)" />
        </svg>
    );
};

export default Lighthouse;
