import React from 'react';
import clsx from 'clsx';

import { useTimeOfDay } from '@hooks/useTimeOfDay';
import styles from './index.module.css';

/**
 * The island's light at this hour, laid over a place's scenery (docs/plan-moonlit-isle.md): a
 * rose and amber glow at dusk, a pink and gold horizon under a paler sky at dawn, nothing at
 * night. It sits above the art and below everything the player touches, and fades from one
 * phase to the next.
 */
const TimeTint: React.FC = () => {
    const time = useTimeOfDay();

    return <div className={clsx(styles.tint, styles[time])} data-time={time} aria-hidden />;
};

export default TimeTint;
