import React from 'react';
import clsx from 'clsx';

import styles from './index.module.css';

export type GateState = 'active' | 'stale' | 'none';

const POSE: Record<GateState, string> = {
    active: styles.leverOpen,
    stale: styles.leverStuck,
    none: styles.leverShut,
};

/**
 * The gate's lever, standing in its stone block: thrown to the right while challenges are
 * allowed, back to the left while they are not, and stuck upright when a rules change left the
 * consent behind. It moves when the state does, so allowing challenges throws it. Its knob and
 * lamp take the sign's colour. Drawn in a 56 by 64 box; the sign beside it says the same in
 * words.
 */
const GateLever: React.FC<{ state: GateState }> = ({ state }) => (
    <svg className={clsx(styles.lever, POSE[state])} viewBox="0 0 56 64" aria-hidden>
        <g className={styles.arm}>
            <rect className={styles.shaft} x="25.5" y="12" width="5" height="34" rx="2.5" />
            <circle className={styles.knob} cx="28" cy="11" r="6.5" />
            <circle className={styles.glint} cx="26" cy="9" r="2" />
        </g>
        <rect className={styles.block} x="8" y="40" width="40" height="20" rx="5" />
        <rect className={styles.blockTop} x="10" y="41" width="36" height="3" rx="1.5" />
        <rect className={styles.slot} x="15" y="44" width="26" height="4" rx="2" />
        <circle className={styles.pivot} cx="28" cy="46" r="4" />
        <circle className={styles.lamp} cx="28" cy="54.5" r="2.6" />
    </svg>
);

export default GateLever;
