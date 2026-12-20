import { useEffect, useState } from 'react';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

/**
 * The islands' light for an hour of the player's day, on the same clock as their paintings
 * (`skyLight`): night from eight in the evening to six in the morning, the day pictures between,
 * their first two hours dawn and their last two dusk. The old moonlit island counted every hour
 * outside dawn and dusk as night, midday included, which on the daylit islands left the pages bright
 * at midnight and tinted the home screen's night painting as dusk.
 */
export const timeOfDay = (hour: number): TimeOfDay => {
    if (hour < 6 || hour >= 20) return 'night';
    if (hour < 8) return 'dawn';
    if (hour >= 18) return 'dusk';
    return 'day';
};

export type SkyLight = 'day' | 'night';

/**
 * The Sky Islands' light for an hour of the player's day (docs/plan-sky-islands.md, Time of day):
 * the day pictures from six in the morning until eight in the evening, the night ones otherwise.
 * Dawn and dusk are still tinted over them (`timeOfDay`).
 */
export const skyLight = (hour: number): SkyLight => (hour >= 6 && hour < 20 ? 'day' : 'night');

/** How often the light is read again: a change of phase is never more than this late. */
const CHECK_MS = 60_000;

/** A reading of the player's clock by the hour, kept current while the page is open. */
const useHour = <T>(read: (hour: number) => T): T => {
    const [value, setValue] = useState(() => read(new Date().getHours()));

    useEffect(() => {
        const timer = setInterval(() => setValue(read(new Date().getHours())), CHECK_MS);
        return () => clearInterval(timer);
    }, [read]);

    return value;
};

/** The island's light now, by the player's own clock, kept current while the page is open. */
export const useTimeOfDay = (): TimeOfDay => useHour(timeOfDay);

/** The Sky Islands' light now, by the player's own clock, kept current while the page is open. */
export const useSkyLight = (): SkyLight => useHour(skyLight);
