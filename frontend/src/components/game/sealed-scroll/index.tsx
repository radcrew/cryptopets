import React from 'react';
import clsx from 'clsx';

import styles from './index.module.css';

export type SealState = 'open' | 'sealing' | 'sealed';

/** A pool of wax with soft lobes at its rim, in the seal's 40 by 40 box. */
const WAX =
    'M37.8 20.0 36.8 21.5 35.3 22.8 34.8 24.1 35.4 25.8 35.5 27.4 34.0 28.4 32.2 28.8 31.3 29.9 31.2 31.8 30.6 33.3 29.0 33.7 27.2 33.5 26.1 34.2 25.2 35.9 23.9 37.2 22.3 36.9 20.7 35.9 19.3 35.9 17.7 37.1 16.0 37.5 14.7 36.4 13.7 34.6 12.5 33.9 10.7 34.1 9.1 33.7 8.5 32.0 8.5 30.1 7.7 28.9 6.0 28.4 4.7 27.4 4.8 25.7 5.5 24.0 5.2 22.7 3.7 21.5 2.8 20.0 3.5 18.5 4.8 17.2 4.9 15.8 4.1 14.0 3.9 12.3 5.3 11.2 7.1 10.6 7.9 9.5 8.1 7.6 8.8 6.0 10.6 5.7 12.5 6.1 13.9 5.6 14.8 4.1 16.1 3.1 17.8 3.7 19.3 4.9 20.7 5.0 22.2 3.9 23.8 3.4 25.0 4.5 25.9 6.1 27.2 6.6 29.1 6.2 30.9 6.4 31.6 7.8 31.8 9.7 32.8 10.7 34.7 11.2 36.2 12.2 36.1 13.9 35.4 15.7 35.7 17.2 37.0 18.5Z';

/** The island's crescent moon, pressed into the wax. */
const CRESCENT = 'M22.6 14.6 A6 6 0 1 0 22.6 25.4 A6.5 6.5 0 0 1 22.6 14.6 Z';

const SEAL_SAYS: Record<SealState, string> = {
    open: 'Not sealed yet',
    sealing: 'Sealing: confirm the signature in your wallet',
    sealed: 'Sealed with your signature',
};

type SealedScrollProps = {
    /** Open until signed; sealing while the wallet is asked; sealed once the signature lands. */
    state: SealState;
    /** Exactly what the signature agrees to, in plain words. */
    children: React.ReactNode;
    className?: string;
};

/**
 * Something the player is asked to sign, drawn as a parchment scroll with its terms written
 * on it and a wax seal at its end. The seal is an empty ring until the player signs, drips
 * while the wallet asks, and is pressed with the island's crescent once the signature lands.
 * The terms are always the text itself, never hidden behind the seal, so a signature's prompt
 * always says what is signed.
 */
const SealedScroll: React.FC<SealedScrollProps> = ({ state, children, className }) => (
    <div className={clsx(styles.scroll, styles[state], className)}>
        <span className={styles.roll} aria-hidden />
        <div className={styles.sheet}>{children}</div>
        <span className={styles.roll} aria-hidden />
        <svg className={styles.seal} viewBox="0 0 40 40" role="img" aria-label={SEAL_SAYS[state]}>
            <circle className={styles.ring} cx="20" cy="20" r="14" />
            <g className={styles.wax}>
                <path className={styles.pool} d={WAX} />
                <circle className={styles.stamp} cx="20" cy="20" r="10.5" />
                <path className={styles.mark} d={CRESCENT} />
            </g>
        </svg>
    </div>
);

export default SealedScroll;
