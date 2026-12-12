import { useEffect, useState } from 'react';

export type TimeOfDay = 'dawn' | 'dusk' | 'night';

/**
 * The island's light for an hour of the player's day (docs/plan-moonlit-isle.md). Dawn and dusk
 * are four hours each; every other hour is night, the middle of the day included, because the
 * moonlit night is the island itself rather than one part of its day.
 */
export const timeOfDay = (hour: number): TimeOfDay => {
    if (hour >= 5 && hour < 9) return 'dawn';
    if (hour >= 17 && hour < 21) return 'dusk';
    return 'night';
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
