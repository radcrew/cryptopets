import React from 'react';
import clsx from 'clsx';

import { PLACE_PATHS, type PlaceId, placeTransitionName } from '@constants/places';
import { useArenaPath } from '@components/game/arena-modes/entry';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { boxStyle, type Layout } from '../layout';
import styles from './islands.module.css';

type Island = {
    id: PlaceId;
    label: string;
    /** What the island opens, for screen readers; the painting carries no text. */
    opens: string;
};

/** Each island is a door to a page that already exists. The Tower is still to come and opens its
 *  preview; the Market's stall is the shop the painting shows, open now as the game's stall, so it
 *  is not the Bag, which has its key on the dock. Team battles have no island of their own: they are the
 *  Arena's second mode (game/arena-modes). */
const ISLANDS: readonly Island[] = [
    { id: 'tower', label: 'Tower · soon', opens: 'a preview of the Tower' },
    { id: 'hall', label: 'Hall of Champions', opens: 'the leaderboard' },
    { id: 'training', label: 'Training', opens: 'the Training Ground' },
    { id: 'stones', label: 'Ledger Stones', opens: 'the stones of your battles' },
    { id: 'market', label: 'Sky Market', opens: "the Sky Market and the game's stall" },
    { id: 'nest', label: 'Nest', opens: 'the Nest, where pets breed' },
    { id: 'arena', label: 'Arena', opens: 'the Battle Arena: duels and team battles' },
];

/**
 * The islands of the painting as buttons (docs/plan-sky-islands.md, Scene architecture): each is an
 * oval over its island with a plank sign of real text, and a glow under it that lights the island
 * on hover and focus. An island lower down the painting is nearer, so its button lies over the
 * ones behind it. An island keeps its place's view transition name, so the page grows out of it
 * when it opens (useIsleNavigate): as it leaves, the button shows its own piece of the painting for
 * the snapshot the transition takes. The glow is a sibling rather than a part of the button because
 * a view transition name makes the button a backdrop root, so a filter inside it would see nothing
 * of the painting.
 */
const Islands: React.FC<{ layout: Layout; painting: string }> = ({ layout, painting }) => {
    const navigate = useIsleNavigate();
    // The arena opens on the mode the player last chose, or Team 3v3 for a squad.
    const arenaPath = useArenaPath();
    const { frame, places } = layout;
    const depth = [...ISLANDS].sort((a, b) => places[a.id].island.y - places[b.id].island.y).map((island) => island.id);

    return (
        <>
            {ISLANDS.map(({ id, label, opens }) => {
                const { island, sign } = places[id];
                const left = island.x - island.w / 2;
                const top = island.y - island.h / 2;
                return (
                    <React.Fragment key={id}>
                        <button
                            type="button"
                            className={clsx(styles.island, styles[id])}
                            onClick={(e) => {
                                e.currentTarget.dataset.leaving = 'true';
                                navigate(id === 'arena' ? arenaPath : PLACE_PATHS[id]);
                            }}
                            style={
                                {
                                    ...boxStyle(layout, island),
                                    zIndex: 1 + depth.indexOf(id),
                                    viewTransitionName: placeTransitionName(id),
                                    '--sign-x': `${((sign[0] - left) / island.w) * 100}%`,
                                    '--sign-y': `${((sign[1] - top) / island.h) * 100}%`,
                                    // Its own piece of the painting, lined up with the painting itself.
                                    '--painting': `url(${painting})`,
                                    '--piece-size': `${(frame.width / island.w) * 100}% ${(frame.height / island.h) * 100}%`,
                                    '--piece-at': `${(left / (frame.width - island.w)) * 100}% ${(top / (frame.height - island.h)) * 100}%`,
                                } as React.CSSProperties
                            }
                            aria-label={`${label}: open ${opens}`}
                        >
                            <span className={styles.sign}>{label}</span>
                        </button>
                        <span className={clsx(styles.glow, styles[id])} style={boxStyle(layout, island)} aria-hidden />
                    </React.Fragment>
                );
            })}
        </>
    );
};

export default Islands;
