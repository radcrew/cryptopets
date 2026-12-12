import React from 'react';
import clsx from 'clsx';

import { PLACE_PATHS, type PlaceId, placeTransitionName } from '@constants/places';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import arena from '@assets/isle/shore/arena.webp';
import bag from '@assets/isle/shore/bag.webp';
import hall from '@assets/isle/shore/hall.webp';
import nest from '@assets/isle/shore/nest.webp';
import stones from '@assets/isle/shore/stones.webp';
import team from '@assets/isle/shore/team.webp';
import tower from '@assets/isle/shore/tower.webp';
import training from '@assets/isle/shore/training.webp';
import styles from './places.module.css';

type Place = {
    id: PlaceId;
    label: string;
    /** What the place opens, for screen readers; the painting carries no text. */
    opens: string;
    /** The place's painting, cut out of its ground (docs/plan-moonlit-isle.md). */
    art: string;
    /** Shown only while the backend accepts team battles, as in the More sheet. */
    requiresTeamBattles?: boolean;
};

/** Each place is a door to a page that already exists. The Tower is listed first so it
 *  stands behind the places on the sand; its page is a preview of a planned mode. */
const PLACES: readonly Place[] = [
    { id: 'tower', label: 'Tower · soon', opens: 'a preview of the Tower', art: tower },
    { id: 'hall', label: 'Hall of Champions', opens: 'the leaderboard', art: hall },
    { id: 'nest', label: 'Nest', opens: 'the Breeding Lab', art: nest },
    { id: 'training', label: 'Training', opens: 'the Training Ground', art: training },
    { id: 'stones', label: 'Ledger Stones', opens: 'the stones of your battles', art: stones },
    { id: 'bag', label: 'Bag', opens: 'your inventory', art: bag },
    { id: 'team', label: 'Team 3v3', opens: 'team battles', art: team, requiresTeamBattles: true },
    { id: 'arena', label: 'Arena', opens: 'the Battle Arena', art: arena },
];

const Places: React.FC<{ teamBattles: boolean }> = ({ teamBattles }) => {
    const navigate = useIsleNavigate();

    return (
        <>
            {PLACES.filter((place) => teamBattles || !place.requiresTeamBattles).map(
                ({ id, label, opens, art }) => (
                    <button
                        key={id}
                        type="button"
                        className={clsx(styles.place, styles[id])}
                        onClick={() => navigate(PLACE_PATHS[id])}
                        style={{ viewTransitionName: placeTransitionName(id) }}
                        aria-label={`${label}: open ${opens}`}
                    >
                        <img className={styles.art} src={art} alt="" draggable={false} decoding="async" />
                        <span className={styles.tag}>{label}</span>
                    </button>
                ),
            )}
        </>
    );
};

export default Places;
