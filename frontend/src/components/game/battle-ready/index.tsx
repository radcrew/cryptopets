import React, { useEffect, useState, useSyncExternalStore } from 'react';
import clsx from 'clsx';
import {
    useAuth,
    useBattleConfig,
    useBattleSession,
    useChainCapabilities,
    useDefenseAuthorization,
    useDefenseAuthorizations,
    usePetList,
} from '@shared/core';

import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import Icon, { KeyIcon, ShieldIcon } from '@components/ui/icon';
import { onEntered, readEntered } from '@components/game/title-screen/entered';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { useSuccessAlert } from '@hooks/useNoticeAlert';
import { readSealed, rememberSealed } from './sealed';
import styles from './index.module.css';

/** Offered once a tab, per wallet: a player who said "Not now" is not asked again until a new tab. */
const askedKey = (wallet: string) => `cp.battleReady.asked.${wallet.toLowerCase()}`;
const readAsked = (wallet: string) => {
    try {
        return globalThis.sessionStorage?.getItem(askedKey(wallet)) === 'true';
    } catch {
        return false;
    }
};
const rememberAsked = (wallet: string) => {
    try {
        globalThis.sessionStorage?.setItem(askedKey(wallet), 'true');
    } catch {
        // Storage can be blocked; the step may then be offered again on the next load.
    }
};

type Offer = { consent: boolean; session: boolean };

/**
 * The step after signing in that makes a player ready for battle in one go: every pet of theirs
 * open to challenges, and a battle session approved so a fight starts without a wallet prompt.
 * Both start ticked, and each is a free signature in the wallet, never a transaction.
 *
 * Neither can simply be on by default. The defender's consent is a signature the public verifier
 * checks on every receipt, and the session is the wallet's signature letting the browser's own key
 * sign battles; the operator can make neither. So the step asks for both at the first moment that
 * makes sense, with one key.
 *
 * Offered once a tab, after the title screen, to a signed-in player with pets, for whatever is
 * missing: consent when there is none live (or the rules have moved), and a session when the
 * chain supports one and this tab has none. A player who unticks consent here, or seals the gate
 * on the Defence tab, is not offered it again until they open the gate there (`sealed.ts`).
 */
const BattleReady: React.FC = () => {
    const { isAuthenticated } = useAuth();
    const { isConnected, walletAddress } = useChainCapabilities();
    const { data: config } = useBattleConfig();
    const { pets } = usePetList();
    const { status, refresh } = useDefenseAuthorizations();
    const consent = useDefenseAuthorization();
    const session = useBattleSession();
    const entered = useSyncExternalStore(onEntered, readEntered, () => false);
    useErrorAlert(consent.error, 'battle-ready-consent');
    useErrorAlert(session.error, 'battle-ready-session');

    const wallet = walletAddress ?? '';
    const [offer, setOffer] = useState<Offer | null>(null);
    const [consentTicked, setConsentTicked] = useState(true);
    const [sessionTicked, setSessionTicked] = useState(true);
    const [step, setStep] = useState<'idle' | 'consent' | 'session'>('idle');
    const [done, setDone] = useState<string | null>(null);
    useSuccessAlert(done, 'Ready for battle');

    // Decided once the consent's status is known, and then held while the dialog is open, so a
    // grant landing mid-way does not take its own row away.
    const needsConsent = (status.kind === 'none' || status.kind === 'stale') && !readSealed(wallet);
    const needsSession = session.supported && !session.key;
    const knowable = isAuthenticated && isConnected && Boolean(wallet) && Boolean(config?.enabled) && pets.length > 0 && status.kind !== 'unknown';
    useEffect(() => {
        if (offer || !entered || !knowable || readAsked(wallet)) return;
        if (!needsConsent && !needsSession) return;
        setConsentTicked(needsConsent);
        setSessionTicked(needsSession);
        setOffer({ consent: needsConsent, session: needsSession });
    }, [offer, entered, knowable, wallet, needsConsent, needsSession]);

    // Signed out while it was open (a refused request ends the session, and a switch to another
    // wallet drops it): it closes, and is offered again once the player signs back in. Left open,
    // every press failed the same way with nothing to sign in with.
    useEffect(() => {
        if (offer && !isAuthenticated) {
            setOffer(null);
            setStep('idle');
        }
    }, [offer, isAuthenticated]);

    if (!offer) return null;

    const close = () => {
        rememberAsked(wallet);
        setOffer(null);
        setStep('idle');
    };

    const signAndPlay = async () => {
        const said: string[] = [];
        // Unticked: the player chose to keep the gate sealed, which is remembered.
        if (offer.consent && !consentTicked) rememberSealed(wallet, true);
        if (offer.consent && consentTicked) {
            setStep('consent');
            const hash = await consent.grant({ allPets: true });
            if (!hash) {
                setStep('idle');
                return;
            }
            rememberSealed(wallet, false);
            refresh();
            said.push('every pet of yours can be challenged');
        }
        if (offer.session && sessionTicked) {
            setStep('session');
            const key = await session.approve();
            if (!key) {
                setStep('idle');
                // Consent may already be signed; only the session is offered again.
                setOffer({ consent: false, session: true });
                if (said.length) setDone(`Done: ${said.join(' and ')}.`);
                return;
            }
            said.push('your battles start without a wallet prompt');
        }
        if (said.length) setDone(`Done: ${said.join(' and ')}.`);
        close();
    };

    const signatures = (offer.consent && consentTicked ? 1 : 0) + (offer.session && sessionTicked ? 1 : 0);
    const busy = step !== 'idle';
    const keyLabel =
        step === 'consent'
            ? `Check your wallet (1 of ${signatures})`
            : step === 'session'
              ? `Check your wallet (${signatures} of ${signatures})`
              : signatures === 0
                ? 'Continue'
                : 'Sign and play';

    return (
        <NeonModal
            isOpen
            onRequestClose={busy ? () => undefined : close}
            title={
                <>
                    <Icon as={ShieldIcon} glow="none" />
                    Ready for battle
                </>
            }
            contentClassName={styles.body}
        >
            <p className={styles.lead}>
                {signatures === 0
                    ? 'Nothing to sign: you can change both any time on the Battle Arena’s Defence tab.'
                    : `${signatures === 1 ? 'One free signature' : 'Two free signatures'} in your wallet, and you are ready. No transaction, no fee.`}
            </p>
            <ul className={styles.rows}>
                {offer.consent && (
                    <li>
                        <label className={clsx(styles.row, consentTicked && styles.ticked)}>
                            <input
                                type="checkbox"
                                checked={consentTicked}
                                onChange={(e) => setConsentTicked(e.target.checked)}
                                disabled={busy}
                            />
                            <span className={styles.box} aria-hidden />
                            <span className={styles.medal} aria-hidden>
                                <Icon as={ShieldIcon} glow="none" noGap />
                            </span>
                            <span className={styles.text}>
                                <b>Open all my pets to challenges</b>
                                <small>
                                    Other trainers can challenge your pets in duels. Seal the gate again any time
                                    on the Defence tab.
                                </small>
                            </span>
                        </label>
                    </li>
                )}
                {offer.session && (
                    <li>
                        <label className={clsx(styles.row, sessionTicked && styles.ticked)}>
                            <input
                                type="checkbox"
                                checked={sessionTicked}
                                onChange={(e) => setSessionTicked(e.target.checked)}
                                disabled={busy}
                            />
                            <span className={styles.box} aria-hidden />
                            <span className={styles.medal} aria-hidden>
                                <Icon as={KeyIcon} glow="none" noGap />
                            </span>
                            <span className={styles.text}>
                                <b>Start battles without a wallet prompt</b>
                                <small>
                                    Lets this tab sign your battles for up to a day, with a key that never leaves your
                                    browser. End it any time on the Defence tab.
                                </small>
                            </span>
                        </label>
                    </li>
                )}
            </ul>
            <div className={styles.keys}>
                <NeonButton tone="amber" onClick={() => void signAndPlay()} disabled={busy}>
                    {keyLabel}
                </NeonButton>
                <NeonButton tone="ghost" onClick={close} disabled={busy}>
                    Not now
                </NeonButton>
            </div>
        </NeonModal>
    );
};

export default BattleReady;
