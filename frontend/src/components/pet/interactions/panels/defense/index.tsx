import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import NeonButton from '@components/ui/neon-button';
import PetArt from '@components/pet/pet-art';
import {
    getRarityColor,
    useAuth,
    useChainCapabilities,
    useDefenseAuthorization,
    useBattleSession,
    useDefenseAuthorizations,
    usePetList,
} from '@shared/core';
import { AuthActionButton } from '@components/common';
import { useDragScroll } from '@hooks/useDragScroll';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { useSuccessAlert } from '@hooks/useNoticeAlert';
import { useNotifyError } from '@hooks/useNotifyError';
import SealedScroll, { type SealState } from '@components/game/sealed-scroll';
import PetTray, { TrayList } from '@components/layout/pet-tray';
import Icon, { KeyIcon, ShieldIcon } from '@components/ui/icon';
import { rememberSealed } from '@components/game/battle-ready/sealed';
import GateLever from './gate-lever';
import styles from './index.module.css';

export type DefensePanelProps = {
    isStandaloneView?: boolean;
};

/** Up to three names in full, then a count: "Rex", "Rex and Blaze", "Rex, Blaze and 4 more". */
const listNames = (names: readonly string[]): string => {
    if (names.length <= 1) return names[0] ?? '';
    if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
};

/** A grant's terms as one comparable key: every pet, or the chosen pets' ids in order. */
const termsOf = (allPets: boolean, petIds: readonly string[]) => (allPets ? '*' : [...petIds].sort().join(','));

const dateOf = (unixSeconds: number) =>
    new Date(unixSeconds * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Standing defence consent (§D).
 *
 * Without a grant here a pet cannot be challenged at all — the backend refuses every
 * battle whose defender has no covering authorization. It is signed once rather than
 * per battle so opponents do not have to be online, and it is bound to the current
 * ruleset, so a balance patch invalidates it and asks again.
 *
 * It covers duels. A team battle's defenders are the defence team the player saves under
 * Team 3v3, which is signed on its own.
 */
const DefensePanel: React.FC<DefensePanelProps> = ({ isStandaloneView = true }) => {
    const { isConnected, walletAddress } = useChainCapabilities();
    // Both the status read and the grant are for a signed-in wallet only: signed out, the
    // status is never asked for, and a grant would be signed and then refused.
    const { isAuthenticated } = useAuth();
    const { pets, isLoading: petsLoading } = usePetList();
    const notifyError = useNotifyError();
    const { grant, revoke, isPending, error } = useDefenseAuthorization();
    // What the panel could not say before: whether consent exists, and whether it still
    // applies. A rules change invalidates every grant by design, and being challenged is
    // passive, so without this a defender's pets go quiet and nothing here admits it.
    const { status, refresh, error: statusError } = useDefenseAuthorizations();
    // Delegated battle signing (§D). Lives here because this is already the screen about
    // what the wallet has authorized, and the two grants are easier to tell apart side by
    // side than scattered across the app.
    const session = useBattleSession();
    useErrorAlert(error, 'defense');
    useErrorAlert(session.error, 'battle-session');

    const [allPets, setAllPets] = useState(true);
    const guardsRef = useDragScroll<HTMLUListElement>();
    const [selected, setSelected] = useState<string[]>([]);
    const [success, setSuccess] = useState<string | null>(null);
    // Told in an alert over the gate rather than a ribbon under it, which moved the page.
    useSuccessAlert(success);
    // The scroll's seal. It drips while the wallet asks, and stays pressed only for the terms
    // that were signed: change which pets, and the scroll is a new, unsealed document.
    const [granting, setGranting] = useState(false);
    const [sealedFor, setSealedFor] = useState<string | null>(null);
    const termsKey = termsOf(allPets, selected);

    // What is granted now, as the server reads it back: every live grant together, the latest
    // expiry among them. The controls start from it and the scroll shows sealed while they
    // still say the same; they used to start on "All my pets", unsealed, whatever was granted.
    const granted = status.kind === 'active' && status.authorizations.length > 0 ? status.authorizations : null;
    const grantedAll = granted?.some((entry) => entry.allPets) ?? false;
    const grantedIds = granted ? [...new Set(granted.flatMap((entry) => entry.petIds))] : [];
    const grantedKey = granted ? termsOf(grantedAll, grantedIds) : null;
    const grantedUntil = granted ? Math.max(...granted.map((entry) => entry.expiresAt)) : null;

    // Once, when the grant is first read, unless the player has already started choosing.
    const touched = useRef(false);
    const seeded = useRef(false);
    useEffect(() => {
        if (seeded.current || touched.current || grantedKey === null) return;
        seeded.current = true;
        setAllPets(grantedKey === '*');
        setSelected(grantedKey === '*' ? [] : grantedKey.split(',').filter(Boolean));
    }, [grantedKey]);

    const seal: SealState = granting
        ? 'sealing'
        : sealedFor === termsKey || grantedKey === termsKey
          ? 'sealed'
          : 'open';

    const choose = (all: boolean) => {
        touched.current = true;
        setAllPets(all);
    };
    const toggle = (id: string) => {
        touched.current = true;
        setSelected((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
    };

    const handleGrant = async () => {
        if (!isConnected) {
            notifyError('Please connect your wallet first', undefined, 'defense-validation');
            return;
        }
        setSuccess(null);
        setGranting(true);
        const hash = await grant(allPets ? { allPets: true } : { petIds: selected }).finally(() => setGranting(false));
        if (hash) {
            // Opened by the player: the step after signing in may offer it again later.
            if (walletAddress) rememberSealed(walletAddress, false);
            setSealedFor(termsKey);
            // Both writes re-read: the status banner is the only thing that says whether the
            // grant took, so leaving it on a cached answer would contradict the success line
            // directly underneath it.
            refresh();
            setSuccess(
                allPets
                    ? 'Every pet you own can now be challenged.'
                    : `${selected.length} pet${selected.length === 1 ? '' : 's'} can now be challenged.`,
            );
        }
    };

    const handleRevoke = async () => {
        setSuccess(null);
        if (await revoke()) {
            // Sealed on purpose: the step after signing in stops offering challenges.
            if (walletAddress) rememberSealed(walletAddress, true);
            setSealedFor(null);
            refresh();
            setSuccess('Consent withdrawn. Your pets can no longer be challenged.');
        }
    };

    const nothingChosen = !allPets && selected.length === 0;
    const chosenNames = pets.filter((pet) => selected.includes(pet.id)).map((pet) => pet.name);
    const nameOf = (id: string) => pets.find((pet) => pet.id === id)?.name ?? `Pet #${id}`;
    // Who the live grant covers and until when, on the gate's sign.
    const coverage =
        granted && grantedUntil !== null
            ? `${grantedAll ? 'Every pet you own' : listNames(grantedIds.map(nameOf))} can be challenged under the current rules until ${dateOf(grantedUntil)}.`
            : 'Your pets can be challenged under the current rules.';

    return (
        <>
            <div className={clsx('interface', styles.post, !allPets && styles.choosing)}>
                {!isStandaloneView && (
                    <>
                        <h4>
                            <Icon as={ShieldIcon} glow="none" />
                            Allow Challenges
                        </h4>
                        <p>Let other players battle your pets while you are away.</p>
                        <p className={styles.scope}>
                            This covers duels. Team battles use the defence team you save under Team 3v3, in
                            Your team.
                        </p>
                    </>
                )}

                {/* The gate's sign, above the controls because it changes what they mean.
                    Signing again when a grant went stale is a repair, not a duplicate, and a
                    player who cannot see the difference reads the same key two ways. Signed out,
                    or when the read failed, it says that instead of guessing. */}
                {!isAuthenticated ? (
                    <div className={clsx(styles.gate, styles.none)} role="status">
                        <GateLever state="none" />
                        <span className={styles.gateText}>
                            <b>Sign in first</b>
                            <small>Sign in to see whether your pets can be challenged.</small>
                        </span>
                    </div>
                ) : statusError ? (
                    <div className={clsx(styles.gate, styles.stale)} role="alert">
                        <GateLever state="stale" />
                        <span className={styles.gateText}>
                            <b>The gate could not be read</b>
                            <small>We could not check whether your pets can be challenged.</small>
                        </span>
                        <NeonButton tone="ghost" size="sm" onClick={refresh}>
                            Try again
                        </NeonButton>
                    </div>
                ) : (
                    status.kind !== 'unknown' && (
                        <div className={clsx(styles.gate, styles[status.kind])} role="status">
                            <GateLever state={status.kind} />
                            <span className={styles.gateText}>
                                <b>
                                    {status.kind === 'active'
                                        ? 'The gate is open'
                                        : status.kind === 'stale'
                                          ? 'The rules changed'
                                          : 'The gate is closed'}
                                </b>
                                <small>
                                    {status.kind === 'active'
                                        ? coverage
                                        : status.kind === 'stale'
                                          ? 'The battle rules changed since you allowed challenges, so your consent no longer covers anything and your pets cannot be challenged. Allow challenges again to restore it.'
                                          : 'You have not allowed challenges, so nobody can battle your pets.'}
                                </small>
                            </span>
                        </div>
                    )
                )}

                {/* Who may be challenged: every pet, or the ones tapped below. */}
                <div className={styles.choice} role="radiogroup" aria-label="Which pets can be challenged">
                    <button
                        type="button"
                        role="radio"
                        aria-checked={allPets}
                        className={clsx(styles.choiceKey, allPets && styles.choiceOn)}
                        onClick={() => choose(true)}
                    >
                        <b>All my pets</b>
                        <small>Including ones I get later</small>
                    </button>
                    <button
                        type="button"
                        role="radio"
                        aria-checked={!allPets}
                        className={clsx(styles.choiceKey, !allPets && styles.choiceOn)}
                        onClick={() => choose(false)}
                    >
                        <b>Chosen pets</b>
                        <small>Only the ones I tap below</small>
                    </button>
                </div>

                {/* The pets to tap in, in the pets tray above the dock: the same place on every screen. */}
                {!allPets && (
                    <PetTray label="Pets that can be challenged">
                    <TrayList title="Tap the pets that may be challenged">
                    <ul ref={guardsRef} className={styles.guards} aria-label="Pets that can be challenged">
                        {pets.map((pet) => {
                            const on = selected.includes(pet.id);
                            return (
                                <li key={pet.id}>
                                    <button
                                        type="button"
                                        className={clsx(styles.guard, on && styles.guardOn)}
                                        style={{ '--rc': getRarityColor(pet.rarity, pet.chain) } as React.CSSProperties}
                                        aria-pressed={on}
                                        onClick={() => toggle(pet.id)}
                                    >
                                        <span className={styles.guardFace}>
                                            <PetArt pet={pet} fill />
                                            {on && (
                                                <span className={styles.guardTick} aria-hidden>
                                                    ✓
                                                </span>
                                            )}
                                        </span>
                                        <span className={styles.guardName}>{pet.name}</span>
                                        <small>Level {pet.level}</small>
                                    </button>
                                </li>
                            );
                        })}
                        {pets.length === 0 && (
                            <li className={styles.empty}>{petsLoading ? 'Loading your pets…' : 'No pets to authorize yet.'}</li>
                        )}
                    </ul>
                    </TrayList>
                    </PetTray>
                )}

                {/* What signing agrees to, written out on the scroll the signature seals. The
                    window and cap are fixed rather than editable: this is the one prompt where the
                    owner decides who may challenge them, so it states the terms plainly instead of
                    offering knobs nobody asked for. */}
                <SealedScroll state={seal}>
                    <p>
                        {allPets ? (
                            <>
                                <b>Every pet I own</b>, now and later, may be challenged under the current
                                rules.
                            </>
                        ) : chosenNames.length > 0 ? (
                            <>
                                <b>{listNames(chosenNames)}</b> may be challenged under the current rules.
                            </>
                        ) : (
                            <>
                                <b>No pets chosen yet.</b> Tap the pets that may be challenged.
                            </>
                        )}
                    </p>
                    <p>
                        {seal === 'sealed' && grantedKey === termsKey && grantedUntil !== null
                            ? `Signed until ${dateOf(grantedUntil)}, up to 50 battles a day. Withdraw any time. A rules change ends it.`
                            : 'For 30 days, up to 50 battles a day. Withdraw any time. A rules change ends it.'}
                    </p>
                </SealedScroll>

                <div className="action-controls">
                    <AuthActionButton
                        tone="emerald"
                        signInLabel="Sign in"
                        onClick={handleGrant}
                        disabled={isPending || nothingChosen || !isConnected}
                    >
                        {isPending ? 'Signing...' : 'Allow Challenges'}
                    </AuthActionButton>
                    {/* Only when there is consent to withdraw: an active grant, or a stale one
                        left behind by a rules change. With none, the key would sign for nothing. */}
                    <NeonButton
                        tone="ghost"
                        onClick={handleRevoke}
                        disabled={isPending || !isConnected || (status.kind !== 'active' && status.kind !== 'stale')}
                    >
                        Withdraw
                    </NeonButton>
                </div>


                {/* Delegated battle signing (§D). Separate from consent above, and the two
                    are easy to confuse: that one lets *others* challenge you, this one
                    lets you start battles without a wallet prompt each time. */}
                {session.supported && (
                    <div className={styles.session}>
                        <span className={styles.sessionIcon} aria-hidden>
                            <Icon as={KeyIcon} glow="none" noGap />
                        </span>
                        <span className={styles.sessionLabel}>
                            <b>Battle session</b>
                            {session.key
                                ? 'Battles are signed for this tab, so no wallet prompt each time.'
                                : 'Approve a battle session to stop confirming every fight in your wallet.'}
                        </span>
                        <NeonButton
                            tone={session.key ? 'ghost' : 'cyan'}
                            size="sm"
                            disabled={session.isPending || !isConnected || !isAuthenticated}
                            onClick={() => {
                                setSuccess(null);
                                if (session.key) {
                                    void session.revoke();
                                    return;
                                }
                                void session.approve().then((key) => {
                                    if (key) setSuccess('Battle session approved for the next 24 hours.');
                                });
                            }}
                        >
                            {session.isPending ? 'Signing…' : session.key ? 'End session' : 'Approve session'}
                        </NeonButton>
                    </div>
                )}
            </div>
        </>
    );
};

export default DefensePanel;
