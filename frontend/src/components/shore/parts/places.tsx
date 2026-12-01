import React from 'react';
import clsx from 'clsx';

import { PLACE_PATHS, type PlaceId, placeTransitionName } from '@constants/places';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { ArenaArt, BagArt, HallArt, NestArt, StonesArt, TeamCampArt, TowerArt, TrainingArt } from './place-art';
import styles from './places.module.css';

type Place = {
    id: PlaceId;
    label: string;
    /** What the place opens, for screen readers; the drawn art carries no text. */
    opens: string;
    Art: React.FC;
    /** Shown only while the backend accepts team battles, as in the More sheet. */
    requiresTeamBattles?: boolean;
};

/** Each place is a door to a page that already exists. The Tower is listed first so it
 *  stands behind the places on the sand; its page is a preview of a planned mode. */
const PLACES: readonly Place[] = [
    { id: 'tower', label: 'Tower · soon', opens: 'a preview of the Tower', Art: TowerArt },
    { id: 'hall', label: 'Hall of Champions', opens: 'the leaderboard', Art: HallArt },
    { id: 'nest', label: 'Nest', opens: 'the Breeding Lab', Art: NestArt },
    { id: 'training', label: 'Training', opens: 'the Training Ground', Art: TrainingArt },
    { id: 'stones', label: 'Ledger Stones', opens: 'the stones of your battles', Art: StonesArt },
    { id: 'bag', label: 'Bag', opens: 'your inventory', Art: BagArt },
    { id: 'team', label: 'Team 3v3', opens: 'team battles', Art: TeamCampArt, requiresTeamBattles: true },
    { id: 'arena', label: 'Arena', opens: 'the Battle Arena', Art: ArenaArt },
];

const Places: React.FC<{ teamBattles: boolean }> = ({ teamBattles }) => {
    const navigate = useIsleNavigate();

    return (
        <>
            {PLACES.filter((place) => teamBattles || !place.requiresTeamBattles).map(
                ({ id, label, opens, Art }) => (
                    <button
                        key={id}
                        type="button"
                        className={clsx(styles.place, styles[id])}
                        onClick={() => navigate(PLACE_PATHS[id])}
                        style={{ viewTransitionName: placeTransitionName(id) }}
                        aria-label={`${label}: open ${opens}`}
                    >
                        <span className={styles.art}>
                            <Art />
                        </span>
                        <span className={styles.tag}>{label}</span>
                    </button>
                ),
            )}
        </>
    );
};

export default Places;
