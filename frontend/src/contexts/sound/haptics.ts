import type { SoundName } from './synth';

/**
 * A buzz for the cues that land: a blow, a level, a win. Milliseconds, alternating on and off,
 * as `navigator.vibrate` takes them. A tap has none: a buzz on every key would be noise.
 */
const PATTERNS: Partial<Record<SoundName, number[]>> = {
    hit: [12],
    crit: [25, 30, 45],
    magic: [10, 20, 10],
    victory: [30, 60, 30, 60, 90],
    defeat: [90],
    levelUp: [20, 40, 20, 40, 60],
    crack: [15],
    hatch: [20, 40, 20, 40, 80],
    chest: [15, 60, 40],
    error: [50, 40, 50],
};

/**
 * Buzzes for `name` on a device that can: most Android phones. Elsewhere, including every
 * iPhone and every desktop, `navigator.vibrate` is missing or does nothing, and so does this.
 */
export const buzz = (name: SoundName) => {
    const pattern = PATTERNS[name];
    if (!pattern) return;
    try {
        globalThis.navigator?.vibrate?.(pattern);
    } catch {
        // A frame that may not vibrate refuses; the sound still plays.
    }
};
