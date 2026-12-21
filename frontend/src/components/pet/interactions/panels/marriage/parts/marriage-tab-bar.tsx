import React from 'react';
import clsx from 'clsx';
import type { MarriageTab } from '../types';
import styles from '../index.module.css';
import Icon, { HeartIcon, LetterIcon, RingIcon } from '@components/ui/icon';

export type MarriageTabBarProps = {
    tab: MarriageTab;
    onChange: (tab: MarriageTab) => void;
    proposalCount: number;
};

/**
 * Propose / Proposals / Married switcher, with a badge for proposals waiting on an answer. Its
 * own rather than the shared TabSwitch, which has no room for an icon or a badge on its keys, but
 * with the same tab semantics, so a screen reader hears three tabs and which is chosen.
 */
const MarriageTabBar: React.FC<MarriageTabBarProps> = ({ tab, onChange, proposalCount }) => (
    <div className={styles.tabs} role="tablist" aria-label="Marriage">
        <button
            type="button"
            role="tab"
            aria-selected={tab === 'propose'}
            className={clsx(styles.tab, tab === 'propose' && styles.active)}
            onClick={() => onChange('propose')}
        >
            <Icon as={RingIcon} glow="none" />
            Propose
        </button>
        <button
            type="button"
            role="tab"
            aria-selected={tab === 'accept'}
            className={clsx(styles.tab, tab === 'accept' && styles.active)}
            onClick={() => onChange('accept')}
        >
            <Icon as={LetterIcon} glow="none" />
            Proposals
            {proposalCount > 0 && (
                <span className={styles.tabBadge} aria-label={`${proposalCount} waiting`}>
                    {proposalCount}
                </span>
            )}
        </button>
        <button
            type="button"
            role="tab"
            aria-selected={tab === 'married'}
            className={clsx(styles.tab, tab === 'married' && styles.active)}
            onClick={() => onChange('married')}
        >
            <Icon as={HeartIcon} glow="none" />
            Married
        </button>
    </div>
);

export default MarriageTabBar;
