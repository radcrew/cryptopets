import React from 'react';
import clsx from 'clsx';
import styles from './index.module.css';

export type Reward = {
    key: string;
    /** What was earned, in a word or two: "+42 XP", "Level up!", an item's name. */
    label: React.ReactNode;
    /** A small picture before the words: an item's art, an icon. */
    art?: React.ReactNode;
    /** A colour of its own for its rim, such as a drop's rarity. */
    colour?: string;
    /** Gold, for the reward that matters most (a level up, the MVP). */
    gold?: boolean;
};

/**
 * What a battle paid, as chips on a row under the fighters, the way the result mockup lays them
 * out: the XP each blow earned, a level up, an item dropped. Only what the signed receipt and the
 * battle's own drop say; a fight that paid nothing shows no row.
 */
const RewardRow: React.FC<{ rewards: Reward[]; label?: string }> = ({ rewards, label = 'Rewards' }) =>
    rewards.length === 0 ? null : (
        <ul className={styles.row} aria-label={label}>
            {rewards.map((r) => (
                <li
                    key={r.key}
                    className={clsx(styles.chip, r.gold && styles.gold)}
                    style={r.colour ? ({ '--chip-rim': r.colour } as React.CSSProperties) : undefined}
                >
                    {r.art && (
                        <span className={styles.art} aria-hidden>
                            {r.art}
                        </span>
                    )}
                    <span className={styles.label}>{r.label}</span>
                </li>
            ))}
        </ul>
    );

export default RewardRow;
