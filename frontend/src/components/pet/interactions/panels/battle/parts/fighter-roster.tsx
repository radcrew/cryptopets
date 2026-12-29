import React, { useCallback, useRef } from 'react';
import clsx from 'clsx';
import { getRarityColor, type Pet, type ReadyPet } from '@shared/core';

import PetArt from '@components/pet/pet-art';
import { useDragScroll } from '@hooks/useDragScroll';
// The pet picker's own tiles, so the fighters read as every other roster in the tray does.
import picker from '@components/ui/pet-picker/index.module.css';
import styles from '../index.module.css';

/** A pet still resting from its last fight, and how long until it is ready, as "12m 30s". */
export type RestingPet = { pet: Pet; label: string };

type FighterRosterProps = {
    ready: ReadyPet[];
    resting: RestingPet[];
    value: string;
    onChange: (petId: string) => void;
    /** Shown when the player has no pets to show at all. */
    emptyHint: string;
};

/**
 * The duel's fighters in the pets tray: every pet the player has, the ready ones to pick and the
 * resting ones after them, greyed with the time left on their rest. A resting pet used to be
 * left out altogether, so a player looking for it could not tell whether it was resting or gone,
 * and nothing brought it back when its rest ended. The countdown ticks with the panel's
 * cooldown clock, and a pet whose rest ends moves to the ready ones on its own.
 *
 * `PetPicker`'s radio group, with what it cannot do: a choice that is shown but cannot be taken.
 * Arrows move between the ready pets only.
 */
const FighterRoster: React.FC<FighterRosterProps> = ({ ready, resting, value, onChange, emptyHint }) => {
    const groupRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useDragScroll<HTMLDivElement>();
    const setGroup = useCallback(
        (el: HTMLDivElement | null) => {
            groupRef.current = el;
            return dragRef(el);
        },
        [dragRef],
    );

    // Roving focus, as a native radio group: arrows move between the ready tiles and select as
    // they go.
    const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
        if (!keys.includes(event.key) || ready.length === 0) return;
        event.preventDefault();
        const current = ready.findIndex((option) => option.id === value);
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        const next =
            event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? ready.length - 1
                  : current < 0
                    ? 0
                    : (current + (forward ? 1 : -1) + ready.length) % ready.length;
        const option = ready[next];
        if (!option) return;
        onChange(option.id);
        groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')[next]?.focus();
    };

    if (ready.length === 0 && resting.length === 0) {
        return <p className={picker.empty}>{emptyHint}</p>;
    }

    const tile = (pet: Pet) => (
        <>
            <span className={picker.art} aria-hidden>
                <PetArt pet={pet} />
            </span>
            <span className={picker.name}>{pet.name}</span>
            <span className={picker.level}>Lv {pet.level}</span>
        </>
    );

    return (
        <div ref={setGroup} className={clsx(picker.grid, picker.strip)} role="radiogroup" aria-label="Choose your fighter">
            {ready.map((option) => {
                const isSelected = option.id === value;
                return (
                    <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        tabIndex={isSelected || (!value && option === ready[0]) ? 0 : -1}
                        className={clsx(picker.tile, isSelected && picker.isSelected)}
                        data-rarity={option.pet.rarity}
                        style={{ '--rc': getRarityColor(option.pet.rarity, option.pet.chain) } as React.CSSProperties}
                        onClick={() => onChange(option.id)}
                        onKeyDown={onKeyDown}
                    >
                        {tile(option.pet)}
                    </button>
                );
            })}
            {resting.map(({ pet, label }) => (
                <button
                    key={pet.id}
                    type="button"
                    role="radio"
                    aria-checked={false}
                    aria-label={`${pet.name}, level ${pet.level}, resting, ready in ${label}`}
                    className={clsx(picker.tile, styles.restingTile)}
                    data-rarity={pet.rarity}
                    style={{ '--rc': getRarityColor(pet.rarity, pet.chain) } as React.CSSProperties}
                    disabled
                >
                    {tile(pet)}
                    <span className={styles.restingLabel}>{label}</span>
                </button>
            ))}
        </div>
    );
};

export default FighterRoster;
