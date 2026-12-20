/** Once a session: a title screen is a welcome, not a gate to pass on every visit home. */
const STORAGE_KEY = 'cp.title.entered';

export const readEntered = (): boolean => {
    try {
        return globalThis.sessionStorage?.getItem(STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
};

/**
 * Marks this session as entered. The title's tap does it, and so does opening any other page: a
 * player who arrived by a link to the arena is already playing, and walking home to the islands
 * must not stop them at "Tap to enter".
 */
export const rememberEntered = () => {
    try {
        globalThis.sessionStorage?.setItem(STORAGE_KEY, 'true');
    } catch {
        // Storage can be blocked. Then the title shows again next visit, which is harmless.
    }
};
