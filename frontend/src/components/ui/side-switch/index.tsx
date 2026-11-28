import React from 'react';

import styles from './index.module.css';

type SideSwitchProps = {
    /** The radio group's name, unique on the page; the page's stylesheet matches it. */
    name: string;
    /** What the switch chooses between, for screen readers. */
    label: string;
    /** The halves, the first showing at the start. */
    options: readonly { id: string; label: string }[];
};

/**
 * A switch for a phone between the halves of a screen that a wider screen shows side by side,
 * such as your squad and the rival team.
 *
 * Plain radio buttons that React does not manage: the page's stylesheet shows the matching
 * half with `:has(input[value="…"]:checked)`. That lets a screen whose state all lives in a
 * controller hook (see CLAUDE.md, "Frontend panels") use it without keeping any of its own.
 * Hidden above a phone's width, where both halves show.
 */
const SideSwitch: React.FC<SideSwitchProps> = ({ name, label, options }) => (
    <div role="radiogroup" aria-label={label} className={styles.switch}>
        {options.map((option, index) => (
            <label key={option.id} className={styles.option}>
                <input
                    type="radio"
                    name={name}
                    value={option.id}
                    defaultChecked={index === 0}
                    className={styles.input}
                />
                <span className={styles.pill}>{option.label}</span>
            </label>
        ))}
    </div>
);

export default SideSwitch;
