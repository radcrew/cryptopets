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

/** How often the light is read again: a change of phase is never more than this late. */
const CHECK_MS = 60_000;

/** The island's light now, by the player's own clock, kept current while the page is open. */
export const useTimeOfDay = (): TimeOfDay => {
    const [time, setTime] = useState(() => timeOfDay(new Date().getHours()));

    useEffect(() => {
        const timer = setInterval(() => setTime(timeOfDay(new Date().getHours())), CHECK_MS);
        return () => clearInterval(timer);
    }, []);

    return time;
};
