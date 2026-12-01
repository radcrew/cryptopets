import React from 'react';
import clsx from 'clsx';

import styles from './index.module.css';

/**
 * The straw sparring dummy a pet trains against. It stands still, and rocks on its post while
 * a session is on its way (the transaction). Drawn in a 48 by 64 box: a straw head and sack
 * with a target painted on, on a wooden cross-post.
 */
const Dummy: React.FC<{ training: boolean }> = ({ training }) => (
    <svg className={clsx(styles.dummy, training && styles.training)} viewBox="0 0 48 64" aria-hidden>
        <ellipse className={styles.dummyShadow} cx="24" cy="61" rx="13" ry="3" />
        <g className={styles.sway}>
            <rect className={styles.wood} x="22" y="34" width="4" height="27" rx="1" />
            <rect className={styles.wood} x="5" y="24" width="38" height="4" rx="2" />
            <rect className={styles.straw} x="12" y="19" width="24" height="23" rx="10" />
            <path className={styles.rope} d="M13 36 H35" />
            <circle className={styles.target} cx="24" cy="30" r="5" />
            <circle className={styles.bullseye} cx="24" cy="30" r="1.8" />
            <circle className={styles.straw} cx="24" cy="11.5" r="8" />
            <path className={styles.rope} d="M20 9.5 l2.2 2.2 m0 -2.2 l-2.2 2.2 M25.8 9.5 l2.2 2.2 m0 -2.2 l-2.2 2.2" />
            <path className={styles.tuft} d="M21 4.5 l-1 -3.5 M24 4 v-3.5 M27 4.5 l1 -3.5" />
        </g>
    </svg>
);

export default Dummy;
