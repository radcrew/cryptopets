import React, { useEffect, useRef, useState } from 'react';
import type { ItemDefinition } from '@shared/core';

import NeonModal from '@components/ui/neon-modal';
import Pager from '@components/ui/pager';

import ItemChoice from './item-choice';
import styles from './item-chooser.module.css';

/** One item offered: how many are held, and why it cannot be chosen, if it cannot. */
export type ItemOption = {
    item: ItemDefinition;
    quantity?: string;
    blockedBy?: string | null;
};

type ItemChooserProps = {
    isOpen: boolean;
    onClose: () => void;
    /** What is being chosen, as the dialog's title: "Choose a weapon". */
    title: string;
    options: readonly ItemOption[];
    /** The item chosen now, lit gold. */
    selected?: string | null;
    onPick: (item: ItemDefinition) => void;
};

/** Tiles a page: two rows of four, which a laptop's short window and a phone both hold. */
const PAGE_SIZE = 8;

/**
 * A dialog of items to choose from, each a tile with its picture and name in its tier's frame
 * (`ItemChoice`), a page at a time rather than scrolling. Picking one closes it; what is done
 * with the pick (staging it for a confirm) is the caller's.
 */
const ItemChooser: React.FC<ItemChooserProps> = ({ isOpen, onClose, title, options, selected = null, onPick }) => {
    const pages = Math.max(1, Math.ceil(options.length / PAGE_SIZE));
    const [page, setPage] = useState(0);
    // Opened on the page holding the chosen item, or the first. Only on opening: a caller may
    // rebuild its options on every render (the Equipment tab does while it polls), and turning
    // back to that page each time would undo the player's paging.
    const latest = useRef({ options, selected });
    latest.current = { options, selected };
    useEffect(() => {
        if (!isOpen) return;
        const at = latest.current.options.findIndex((o) => o.item.itemType === latest.current.selected);
        setPage(at < 0 ? 0 : Math.floor(at / PAGE_SIZE));
    }, [isOpen]);
    const shown = options.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

    return (
        <NeonModal isOpen={isOpen} onRequestClose={onClose} title={title} className={styles.dialog} contentClassName={styles.body}>
            {options.length === 0 ? (
                <p className={styles.empty}>Nothing in your bag fits here.</p>
            ) : (
                <>
                    <ul className={styles.grid}>
                        {shown.map((option) => (
                            <li key={option.item.itemType}>
                                <ItemChoice
                                    item={option.item}
                                    quantity={option.quantity}
                                    selected={option.item.itemType === selected}
                                    blockedBy={option.blockedBy ?? null}
                                    onPick={() => {
                                        onPick(option.item);
                                        onClose();
                                    }}
                                />
                            </li>
                        ))}
                    </ul>
                    <Pager page={page} pages={pages} onChange={setPage} label="items" />
                </>
            )}
        </NeonModal>
    );
};

export default ItemChooser;
