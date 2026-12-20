import React from 'react';
import clsx from 'clsx';
import type { BreedTab } from '../types';
import styles from '../index.module.css';
import Icon, { PawIcon, RingIcon } from '@components/ui/icon';

type BreedTabBarProps = {
    tab: BreedTab;
    onChange: (tab: BreedTab) => void;
};

/**
 * My Pets / With Spouse switcher. Its own rather than the shared TabSwitch, which has no room for
 * an icon on its keys, but with the same tab semantics, so a screen reader hears two tabs and
 * which is chosen.
 */
const BreedTabBar: React.FC<BreedTabBarProps> = ({ tab, onChange }) => (
    <div className={styles.tabs} role="tablist" aria-label="Breed with">
        <button
            type="button"
            role="tab"
            aria-selected={tab === 'own'}
            className={clsx(styles.tab, tab === 'own' && styles.active)}
            onClick={() => onChange('own')}
        >
            <Icon as={PawIcon} glow="none" />
            My Pets
        </button>
        <button
            type="button"
            role="tab"
            aria-selected={tab === 'spouse'}
            className={clsx(styles.tab, styles.spouseTab, tab === 'spouse' && styles.active)}
            onClick={() => onChange('spouse')}
        >
            <Icon as={RingIcon} glow="none" />
            With Spouse
        </button>
    </div>
);

export default BreedTabBar;
