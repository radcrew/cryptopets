import React from 'react';
import clsx from 'clsx';

import { PLACE_PATHS, type PlaceId, placeTransitionName } from '@constants/places';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { type Box, FRAME, PLACE_BOXES, percentBox } from '../village';
import styles from './places.module.css';

type Place = {
    id: PlaceId;
    label: string;
    /** What the place opens, for screen readers; the painting carries no text. */
    opens: string;
    /** Its sign hangs above it rather than at its foot, where something else stands. */
    signAbove?: boolean;
    /** Shown only while the backend accepts team battles, as in the More sheet. */
    requiresTeamBattles?: boolean;
};

/** Each place is a door to a page that already exists. The Tower stands on an island out at sea,
 *  in fog, since its mode is still to come; its sign hangs above it, clear of the Arena. */
const PLACES: readonly Place[] = [
    { id: 'tower', label: 'Tower · soon', opens: 'a preview of the Tower', signAbove: true },
    { id: 'hall', label: 'Hall of Champions', opens: 'the leaderboard' },
    { id: 'nest', label: 'Nest', opens: 'the Breeding Lab' },
    { id: 'training', label: 'Training', opens: 'the Training Ground' },
    { id: 'stones', label: 'Ledger Stones', opens: 'the stones of your battles' },
    { id: 'bag', label: 'Bag', opens: 'your inventory' },
    { id: 'team', label: 'Team 3v3', opens: 'team battles', requiresTeamBattles: true },
    { id: 'arena', label: 'Arena', opens: 'the Battle Arena' },
];

/**
 * The building's own piece of the painting, laid exactly over it: the painting scaled to the
 * village's size and shifted so this box shows what lies beneath it. At rest it matches the
 * painting and cannot be seen; on hover or focus it brightens, so the building lights up where
 * it stands. It is also what the page grows out of when the place opens (useIsleNavigate).
 */
const lightStyle = (painting: string, [x, y, w, h]: Box): React.CSSProperties => ({
    backgroundImage: `url("${painting}")`,
    backgroundSize: `${(FRAME.width / w) * 100}% ${(FRAME.height / h) * 100}%`,
    backgroundPosition: `${(x / (FRAME.width - w)) * 100}% ${(y / (FRAME.height - h)) * 100}%`,
});

/** The places in the village painting, each a button over its building. */
const Places: React.FC<{ teamBattles: boolean; painting: string }> = ({ teamBattles, painting }) => {
    const navigate = useIsleNavigate();

    return (
        <>
            {PLACES.filter((place) => teamBattles || !place.requiresTeamBattles).map(({ id, label, opens, signAbove }) => (
                <button
                    key={id}
                    type="button"
                    className={clsx(styles.place, styles[id])}
                    onClick={() => navigate(PLACE_PATHS[id])}
                    style={{ ...percentBox(PLACE_BOXES[id]), viewTransitionName: placeTransitionName(id) }}
                    aria-label={`${label}: open ${opens}`}
                >
                    <span className={styles.light} style={lightStyle(painting, PLACE_BOXES[id])} />
                    <span className={clsx(styles.sign, signAbove && styles.signAbove)}>{label}</span>
                </button>
            ))}
        </>
    );
};

export default Places;
