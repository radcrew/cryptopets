import React from 'react';
import { usePulseRound } from '@shared/core';

import { FRAME, MOON } from '../village';
import styles from './pulse-moon.module.css';

/**
 * The Pulse on the Shore is the village's full moon: the drand beat every battle is seeded from
 * (docs/plan-moonlit-isle.md). On each round the moon's halo flares and settles, and the round
 * is written faintly beneath it.
 *
 * The flare is keyed by the round, so it remounts on the beat and its CSS animation starts over,
 * with no timers here. Placed on the painted moon, in the painting's frame.
 */
const PulseMoon: React.FC = () => {
    const { round } = usePulseRound();

    return (
        <div
            className={styles.moon}
            style={{
                left: `${(MOON.x / FRAME.width) * 100}%`,
                top: `${(MOON.y / FRAME.height) * 100}%`,
                width: `${((MOON.r * 2) / FRAME.width) * 100}%`,
            }}
            role="img"
            aria-label={`The Pulse, drand round ${round}`}
            title="The Pulse: a new beat every three seconds, and nobody knows the next. Every battle is seeded from one."
        >
            <span key={`flare${round}`} className={styles.flare} />
            <span className={styles.round} aria-hidden>
                Pulse <b>#{round.toLocaleString('en-US')}</b>
            </span>
        </div>
    );
};

export default PulseMoon;
