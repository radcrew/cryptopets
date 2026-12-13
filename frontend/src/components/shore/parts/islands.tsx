import React from 'react';
import clsx from 'clsx';

import { PLACE_PATHS, type PlaceId, placeTransitionName } from '@constants/places';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { islandBox, type Layout } from '../layout';
import type { IslandArt } from '../theme';
import styles from './islands.module.css';

type Island = {
    id: PlaceId;
    label: string;
    /** What the island opens, for screen readers; its picture carries no text. */
    opens: string;
};

/** Each island is a door to a page that already exists. The Tower is still to come: it stands
 *  half in cloud and opens its preview. Team battles have no island of their own: they are the
 *  Arena's second mode (game/arena-modes). */
const ISLANDS: readonly Island[] = [
    { id: 'tower', label: 'Tower · soon', opens: 'a preview of the Tower' },
    { id: 'hall', label: 'Hall of Champions', opens: 'the leaderboard' },
    { id: 'training', label: 'Training', opens: 'the Training Ground' },
    { id: 'stones', label: 'Ledger Stones', opens: 'the stones of your battles' },
    { id: 'bag', label: 'Shop', opens: 'your inventory' },
    { id: 'nest', label: 'Nest', opens: 'the Breeding Lab' },
    { id: 'arena', label: 'Arena', opens: 'the Battle Arena: duels and team battles' },
];

/**
 * The islands, each a button holding its picture and a plank sign with real text
 * (docs/plan-sky-islands.md, Scene architecture). Each floats gently, out of step with the
 * others; hover and focus lift and brighten it. An island lower down the frame is nearer, so it is
 * drawn over the ones behind it. An island keeps its place's view transition name, so the page
 * grows out of it when it opens (useIsleNavigate).
 */
type IslandsProps = {
    layout: Layout;
    art: Readonly<Record<PlaceId, IslandArt>>;
    /** The scene is drawn by the canvas under them: the buttons keep their size and signs, and
     *  their pictures hide. */
    live?: boolean;
    /** Says which island the pointer or the keyboard is on, so the canvas can light it. */
    onHighlight?: (id: PlaceId | null) => void;
};

const Islands: React.FC<IslandsProps> = ({ layout, art, live = false, onHighlight }) => {
    const navigate = useIsleNavigate();
    const depth = [...ISLANDS].sort((a, b) => layout.islands[a.id].y - layout.islands[b.id].y).map((island) => island.id);

    return (
        <>
            {ISLANDS.map(({ id, label, opens }, i) => (
                <button
                    key={id}
                    type="button"
                    className={clsx(styles.island, styles[id], live && styles.live)}
                    onClick={(e) => {
                        // The page grows out of the island's own picture, so a picture the canvas
                        // stands in for is shown again for the snapshot the transition takes.
                        e.currentTarget.dataset.leaving = 'true';
                        navigate(PLACE_PATHS[id]);
                    }}
                    onPointerEnter={() => onHighlight?.(id)}
                    onPointerLeave={() => onHighlight?.(null)}
                    onFocus={() => onHighlight?.(id)}
                    onBlur={() => onHighlight?.(null)}
                    style={
                        {
                            ...islandBox(layout, id),
                            zIndex: 1 + depth.indexOf(id),
                            viewTransitionName: placeTransitionName(id),
                            '--bob-delay': `${-i * 1.7}s`,
                            '--sign-at': `${art[id].sign * 100}%`,
                        } as React.CSSProperties
                    }
                    aria-label={`${label}: open ${opens}`}
                >
                    <img className={styles.art} src={art[id].src} alt="" draggable={false} />
                    <span className={styles.sign}>{label}</span>
                </button>
            ))}
        </>
    );
};

export default Islands;
