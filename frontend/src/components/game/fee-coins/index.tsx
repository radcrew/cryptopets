import React from 'react';
import clsx from 'clsx';

import styles from './index.module.css';

type FeeCoinsProps = {
    /** The exact amount, formatted with its symbol: what the wallet will be asked to pay. */
    amount: string;
    /** Said before the amount. */
    label?: string;
    /** While the payment is on its way, the top coin lifts off the stack. */
    spending?: boolean;
    className?: string;
};

/**
 * A fee as a little stack of coins beside its exact amount. The stack is the same whatever the
 * amount, so it never suggests a fee is bigger or smaller than the number says.
 */
const FeeCoins: React.FC<FeeCoinsProps> = ({ amount, label = 'Cost', spending = false, className }) => (
    <p className={clsx(styles.fee, spending && styles.spending, className)}>
        <svg className={styles.stack} viewBox="0 0 32 32" aria-hidden>
            {[24, 19].map((y) => (
                <g key={y}>
                    <path className={styles.side} d={`M5 ${y} v3 a11 4 0 0 0 22 0 v-3`} />
                    <ellipse className={styles.face} cx="16" cy={y} rx="11" ry="4" />
                </g>
            ))}
            <g className={styles.top}>
                <path className={styles.side} d="M5 14 v3 a11 4 0 0 0 22 0 v-3" />
                <ellipse className={styles.face} cx="16" cy="14" rx="11" ry="4" />
                <ellipse className={styles.mark} cx="16" cy="14" rx="6.5" ry="2.2" />
            </g>
        </svg>
        <span className={styles.label}>{label}:</span>
        <b className={styles.amount}>{amount}</b>
    </p>
);

export default FeeCoins;
