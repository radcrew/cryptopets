import React from 'react';
import clsx from 'clsx';
import { usePulseRound } from '@shared/core';

import styles from './pulse-crystal.module.css';

/**
 * The Pulse: the beacon crystal painted above the Arena, the drand beat every battle is seeded from
 * (docs/plan-sky-islands.md, The hub). This lies over the painted crystal: on each round a glow
 * flares round it and settles, and the round is written faintly beside it. The flare is keyed by
 * the round, so it remounts on the beat and its CSS animation starts over, with no timers here.
 * While the canvas glows round the crystal (`live`), only its name and its round remain here.
 * Where there is no room beside it (the tall layout), the round is left to its accessible name.
 */
const PulseCrystal: React.FC<{ style: React.CSSProperties; live?: boolean; roundShown?: boolean }> = ({
    style,
    live = false,
    roundShown = true,
}) => {
    const { round } = usePulseRound();

    return (
        <div
            className={clsx(styles.pulse, live && styles.live)}
            style={style}
            role="img"
            aria-label={`The Pulse, drand round ${round}`}
            title="The Pulse: a new beat every three seconds, and nobody knows the next. Every battle is seeded from one."
        >
            <span key={`flare${round}`} className={styles.flare} />
            {roundShown && (
                <span className={styles.round} aria-hidden>
                    Pulse <b>#{round.toLocaleString('en-US')}</b>
                </span>
            )}
        </div>
    );
};

export default PulseCrystal;
