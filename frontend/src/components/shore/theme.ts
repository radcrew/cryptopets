import type { PlaceId } from '@constants/places';
import type { SkyLight } from '@hooks/useTimeOfDay';
import skyDay from '@assets/sky/sky-day.webp';
import skyNight from '@assets/sky/sky-night.webp';
import pulse from '@assets/sky/pulse.webp';
import cloud1 from '@assets/sky/cloud-1.webp';
import cloud2 from '@assets/sky/cloud-2.webp';
import arenaDay from '@assets/sky/day/arena.webp';
import hallDay from '@assets/sky/day/hall.webp';
import ledgerDay from '@assets/sky/day/ledger.webp';
import nestDay from '@assets/sky/day/nest.webp';
import shopDay from '@assets/sky/day/shop.webp';
import towerDay from '@assets/sky/day/tower.webp';
import trainingDay from '@assets/sky/day/training.webp';
import arenaNight from '@assets/sky/night/arena.webp';
import hallNight from '@assets/sky/night/hall.webp';
import ledgerNight from '@assets/sky/night/ledger.webp';
import nestNight from '@assets/sky/night/nest.webp';
import shopNight from '@assets/sky/night/shop.webp';
import towerNight from '@assets/sky/night/tower.webp';
import trainingNight from '@assets/sky/night/training.webp';
import type { Cloud } from './parts/clouds';

/**
 * The default theme of the Sky Islands (docs/plan-sky-islands.md, Scene architecture): the
 * pictures put in the layout's slots, by day and by night. A season is another theme in the same
 * slots. The pictures are made by `scripts/sky-art/` (assets.json lists each one).
 */

/** An island's picture, with what was measured off it: its height over its width, where its sign
 *  hangs (a fraction of its height, at its front edge) and the open lawn pets may walk on (fractions
 *  of its width and height), if it has one. A picture painted again in another shape has to be
 *  measured again. */
export type IslandArt = {
    src: string;
    aspect: number;
    sign: number;
    lawn?: { x: readonly [number, number]; y: readonly [number, number] };
};

type Shape = Omit<IslandArt, 'src'>;

/** Measured off the day pictures; each night picture is painted from its day picture, in its shape. */
const SHAPES: Readonly<Record<PlaceId, Shape>> = {
    arena: { aspect: 734 / 900, sign: 0.62, lawn: { x: [0.27, 0.73], y: [0.5, 0.6] } },
    training: { aspect: 563 / 640, sign: 0.47, lawn: { x: [0.2, 0.8], y: [0.34, 0.44] } },
    nest: { aspect: 571 / 640, sign: 0.5, lawn: { x: [0.56, 0.86], y: [0.36, 0.46] } },
    hall: { aspect: 616 / 640, sign: 0.53, lawn: { x: [0.15, 0.85], y: [0.44, 0.52] } },
    bag: { aspect: 594 / 640, sign: 0.62, lawn: { x: [0.1, 0.55], y: [0.52, 0.62] } },
    stones: { aspect: 449 / 640, sign: 0.42, lawn: { x: [0.15, 0.85], y: [0.31, 0.39] } },
    tower: { aspect: 640 / 596, sign: 0.64 },
};

const islands = (src: Readonly<Record<PlaceId, string>>): Readonly<Record<PlaceId, IslandArt>> =>
    Object.fromEntries((Object.keys(SHAPES) as PlaceId[]).map((id) => [id, { src: src[id], ...SHAPES[id] }])) as Record<
        PlaceId,
        IslandArt
    >;

export const THEME: {
    sky: Readonly<Record<SkyLight, string>>;
    islands: Readonly<Record<SkyLight, Readonly<Record<PlaceId, IslandArt>>>>;
    pulse: string;
    clouds: readonly Cloud[];
} = {
    sky: { day: skyDay, night: skyNight },
    islands: {
        day: islands({ arena: arenaDay, training: trainingDay, nest: nestDay, hall: hallDay, bag: shopDay, stones: ledgerDay, tower: towerDay }),
        night: islands({
            arena: arenaNight,
            training: trainingNight,
            nest: nestNight,
            hall: hallNight,
            bag: shopNight,
            stones: ledgerNight,
            tower: towerNight,
        }),
    },
    pulse,
    clouds: [
        { src: cloud1, top: 9, width: 20, seconds: 150, start: 0.15, opacity: 0.9 },
        { src: cloud2, top: 22, width: 13, seconds: 110, start: 0.55, opacity: 0.85 },
        { src: cloud1, top: 4, width: 14, seconds: 190, start: 0.75, opacity: 0.7 },
        { src: cloud2, top: 34, width: 10, seconds: 130, start: 0.35, opacity: 0.6 },
        { src: cloud1, top: 82, width: 26, seconds: 95, start: 0.2, opacity: 0.4, front: true },
        { src: cloud2, top: 90, width: 18, seconds: 80, start: 0.7, opacity: 0.35, front: true },
    ],
};
