import React from 'react';
import clsx from 'clsx';

import { useTimeOfDay } from '@hooks/useTimeOfDay';
import styles from './index.module.css';

/**
 * The islands' light at this hour, laid over a place's scenery: a rose and amber glow at dusk, a
 * pink and gold horizon under a paler sky at dawn, nothing by day, and a deep blue wash at night.
 * It sits above the art and below everything the player touches, and fades from one phase to the
 * next. `paintedNight` is for a scene whose painting already shows the night (the Sky Islands
 * swap to their night painting), which takes no wash over it.
 */
const TimeTint: React.FC<{ paintedNight?: boolean }> = ({ paintedNight = false }) => {
    const time = useTimeOfDay();

    return (
        <div
            className={clsx(styles.tint, styles[time], paintedNight && styles.paintedNight)}
            data-time={time}
            aria-hidden
        />
    );
};

export default TimeTint;
