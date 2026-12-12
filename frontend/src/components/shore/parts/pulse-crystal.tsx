import React from 'react';
import clsx from 'clsx';
import { usePulseRound } from '@shared/core';

import styles from './pulse-crystal.module.css';

/**
 * The Pulse: the beacon crystal floating above the Arena, the drand beat every battle is seeded
 * from (docs/plan-sky-islands.md, The hub). It floats gently; on each round its glow flares and
 * settles, and the round is written faintly beside it. The flare is keyed by the round, so it
 * remounts on the beat and its CSS animation starts over, with no timers here. While the canvas
 * draws the crystal (`live`), only its name and its round remain here. Where there is no room
 * beside it (the tall layout), the round is left to its accessible name.
 */
const PulseCrystal: React.FC<{ src: string; style: React.CSSProperties; live?: boolean; roundShown?: boolean }> = ({
    src,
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
            <img className={styles.crystal} src={src} alt="" draggable={false} />
            {roundShown && (
                <span className={styles.round} aria-hidden>
                    Pulse <b>#{round.toLocaleString('en-US')}</b>
                </span>
            )}
        </div>
    );
};

export default PulseCrystal;
