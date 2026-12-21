import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

import styles from './index.module.css';

/** The place the app shell keeps for the pets tray, or null outside the shell. */
export const PetTraySlot = createContext<HTMLElement | null>(null);

type PetTrayProps = {
    /** Names the tray for assistive technology. */
    label: string;
    /** One `TrayList`, or two side by side (Battle's fighter and rival, Breed's two parents). */
    children: React.ReactNode;
    /** Shown on a phone only, above the lists: a switch for a page whose two lists take turns. */
    phoneSwitch?: React.ReactNode;
};

/**
 * A screen's pets, in the pets tray: the band just above the dock where every screen keeps its
 * pets, at the same height and size wherever the player is, so choosing a pet always happens
 * in the same place. The app shell owns the slot (`PetTraySlot`) and keeps room for the tray
 * under the page; the page decides what is in it. Outside the shell (a panel rendered on its
 * own, in a test) the tray stays where it is written.
 */
const PetTray: React.FC<PetTrayProps> = ({ label, children, phoneSwitch }) => {
    const slot = useContext(PetTraySlot);
    const tray = (
        <section className={styles.tray} aria-label={label}>
            {phoneSwitch && <div className={styles.phoneSwitch}>{phoneSwitch}</div>}
            <div className={styles.lists}>{children}</div>
        </section>
    );
    return slot ? createPortal(tray, slot) : tray;
};

type TrayListProps = {
    title: React.ReactNode;
    /** Keys that act on this list, beside its title (a rival list's Random and Refresh). */
    actions?: React.ReactNode;
    /** Hidden on a phone while the page's switch shows the other list. */
    phoneHidden?: boolean;
    children: React.ReactNode;
    /** A class of the page's own, for a page that styles one of its lists (which shows on a
     *  phone, say) from its own stylesheet. */
    className?: string;
};

/** One list in the tray: its title, any keys, and the pets. */
export const TrayList: React.FC<TrayListProps> = ({ title, actions, phoneHidden = false, className, children }) => (
    <div className={clsx(styles.list, phoneHidden && styles.phoneHidden, className)}>
        <div className={styles.head}>
            <span>{title}</span>
            {actions}
        </div>
        {children}
    </div>
);

export default PetTray;
