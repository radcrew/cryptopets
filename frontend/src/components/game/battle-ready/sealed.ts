/**
 * Whether a player sealed their gate on purpose: revoked their challenge consent on the Defence
 * tab, or unticked it in the step after signing in. Kept per wallet in this browser, so the step
 * after signing in stops offering challenges to a player who said no, until they open the gate
 * again themselves.
 */
const keyOf = (wallet: string) => `cp.defence.sealed.${wallet.toLowerCase()}`;

export const readSealed = (wallet: string): boolean => {
    try {
        return globalThis.localStorage?.getItem(keyOf(wallet)) === 'true';
    } catch {
        return false;
    }
};

export const rememberSealed = (wallet: string, sealed: boolean) => {
    try {
        if (sealed) globalThis.localStorage?.setItem(keyOf(wallet), 'true');
        else globalThis.localStorage?.removeItem(keyOf(wallet));
    } catch {
        // Storage can be blocked; the step may then offer the gate again, which a tap declines.
    }
};
