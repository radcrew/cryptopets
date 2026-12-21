import React from 'react';
import clsx from 'clsx';
import { getPetProperties, type Pet } from '@shared/core';

import styles from './index.module.css';

/** The four DNA stats. AGI has no backing in the data model, so the fourth is VIT (life), as on
 *  a pet's sheet. */
const STATS = [
    { label: 'STR', key: 'attack', tone: styles.str },
    { label: 'INT', key: 'intelligence', tone: styles.int },
    { label: 'DEF', key: 'defense', tone: styles.def },
    { label: 'VIT', key: 'life', tone: styles.vit },
] as const;

/**
 * A pet's stats as a row of chips, each in its own colour, as the page mockups paint them on the
 * arena's signs and under the nest's parents. With no pet each chip holds a short line where its
 * number will go, so choosing one fills a row already drawn.
 */
const StatChips: React.FC<{ pet: Pick<Pet, 'dna'> | null; className?: string }> = ({ pet, className }) => {
    const props = pet ? getPetProperties(pet as Pet) : null;
    return (
        <ul className={clsx(styles.chips, className)} aria-label="Stats">
            {STATS.map((stat) => (
                <li key={stat.label} className={stat.tone}>
                    <small>{stat.label}</small>
                    {props ? <b>{props[stat.key]}</b> : <b className={styles.void} aria-hidden />}
                </li>
            ))}
        </ul>
    );
};

export default StatChips;
