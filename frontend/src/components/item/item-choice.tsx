import React from 'react';
import clsx from 'clsx';
import { describeItemEffect, getItemRarityColor, getItemRarityName, type ItemDefinition } from '@shared/core';

import ItemArt from './item-art';
import styles from './item-choice.module.css';

type ItemChoiceProps = {
    item: ItemDefinition;
    /** How many are held, in the corner; left out when it is not worth saying. */
    quantity?: string;
    /** The one chosen now, lit gold. */
    selected?: boolean;
    /** Why it cannot be chosen (the pet already wears its effect); the tile says so and is off. */
    blockedBy?: string | null;
    onPick: () => void;
};

/**
 * One item to choose: its picture and its name, in a frame of its tier's colour, with its
 * effect's short name under it. Told apart at a glance, which a list of names in a dropdown
 * never managed with 123 items, and a tile that cannot be chosen says why rather than going
 * quiet.
 */
const ItemChoice: React.FC<ItemChoiceProps> = ({ item, quantity, selected = false, blockedBy = null, onPick }) => (
    <button
        type="button"
        className={clsx(styles.choice, selected && styles.selected)}
        style={{ '--rarity': getItemRarityColor(item.rarity) } as React.CSSProperties}
        disabled={blockedBy !== null}
        aria-pressed={selected}
        aria-label={`${item.name}, ${getItemRarityName(item.rarity)}${blockedBy ? `: ${blockedBy}` : ''}`}
        title={blockedBy ?? item.description}
        onClick={onPick}
    >
        <span className={styles.art}>
            <ItemArt item={item} />
            <span className={styles.rarity}>{getItemRarityName(item.rarity)}</span>
            {quantity && <span className={styles.count}>×{quantity}</span>}
        </span>
        <span className={styles.name}>{item.name}</span>
        <span className={styles.effect}>{blockedBy ?? describeItemEffect(item.effect) ?? item.description}</span>
    </button>
);

export default ItemChoice;
