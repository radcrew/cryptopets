import type { SkyLight } from '@hooks/useTimeOfDay';
import wideDay from '@assets/sky/hub/day.webp';
import wideNight from '@assets/sky/hub/night.webp';
import tallDay from '@assets/sky/hub/phone-day.webp';
import tallNight from '@assets/sky/hub/phone-night.webp';
import cloud1 from '@assets/sky/cloud-1.webp';
import cloud2 from '@assets/sky/cloud-2.webp';
import type { Layout } from './layout';

/**
 * The default theme of the Sky Islands (docs/plan-sky-islands.md, Scene architecture): the
 * paintings of the islands, one for each layout by day and by night, and the clouds that drift
 * past in front of them. A season is another theme of paintings in the same layouts. The pictures
 * are made by `scripts/sky-art/` (assets.json lists each one).
 */
export const THEME: {
    paintings: Readonly<Record<Layout['name'], Readonly<Record<SkyLight, string>>>>;
    clouds: readonly string[];
} = {
    paintings: {
        wide: { day: wideDay, night: wideNight },
        tall: { day: tallDay, night: tallNight },
    },
    clouds: [cloud1, cloud2],
};
