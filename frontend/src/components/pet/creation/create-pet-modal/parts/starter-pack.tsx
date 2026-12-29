import React, { useEffect, useState } from 'react';
import { PET_NAME_MAX_CHARS, petNameProblem, useFees, type UseStarterPackResult } from '@shared/core';

import FeeCoins from '@components/game/fee-coins';
import NeonButton from '@components/ui/neon-button';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './starter-pack.module.css';

/** The pack's three names, or the first problem with one of them. */
export const packNamesProblem = (names: readonly string[]): string | null => {
    const trimmed = names.map((n) => n.trim());
    if (trimmed.some((n) => !n)) return 'Name all three pets.';
    for (const name of trimmed) {
        const problem = petNameProblem(name);
        if (problem) return problem;
    }
    return null;
};

/**
 * The starter pack offer in the summoning dialog: three pets for a new trainer, named here and
 * paid for in one transaction. Once the request lands the pack waits for its randomness, and the
 * settle keeper mints the three pets; this offers the player's own settle when none has, and a
 * refund once the 24 hours a request must wait have passed.
 */
const StarterPack: React.FC<{ pack: UseStarterPackResult; onDone: () => void }> = ({ pack, onDone }) => {
    const fees = useFees();
    const [names, setNames] = useState(['', '', '']);
    const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
    useErrorAlert(pack.error, 'starter-pack', 'The starter pack did not go through. Please try again.');

    // The cancel key appears once its time has come, so the clock moves while a pack waits.
    useEffect(() => {
        if (pack.status !== 'pending') return undefined;
        const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
        return () => clearInterval(timer);
    }, [pack.status]);

    const problem = packNamesProblem(names);
    const cost = pack.cost !== undefined ? fees.formatAmount(pack.cost) : null;

    if (pack.status === 'settled') {
        return (
            <div className={styles.pack}>
                <p className={styles.lead}>Your three pets have hatched. Find them in your party.</p>
                <NeonButton tone="amber" onClick={onDone}>
                    Meet them
                </NeonButton>
            </div>
        );
    }

    if (pack.status === 'pending' || pack.status === 'requesting') {
        const canCancel = pack.cancelAt !== null && now >= pack.cancelAt;
        return (
            <div className={styles.pack} aria-live="polite">
                <p className={styles.lead}>
                    {pack.status === 'requesting'
                        ? 'Sending your starter pack…'
                        : 'Your starter pack is waiting for its randomness. The three pets usually hatch within a minute.'}
                </p>
                {pack.status === 'pending' && (
                    <div className={styles.keys}>
                        {pack.knowsRequest && (
                            <NeonButton tone="ghost" size="sm" disabled={pack.busy !== null} onClick={() => void pack.settle().catch(() => undefined)}>
                                {pack.busy === 'settle' ? 'Hatching…' : 'Hatch them now'}
                            </NeonButton>
                        )}
                        {canCancel && (
                            <NeonButton tone="ghost" size="sm" disabled={pack.busy !== null} onClick={() => void pack.cancel().catch(() => undefined)}>
                                {pack.busy === 'cancel' ? 'Cancelling…' : 'Cancel and refund'}
                            </NeonButton>
                        )}
                    </div>
                )}
                {pack.status === 'pending' && pack.cancelAt !== null && !canCancel && (
                    <p className={styles.note}>
                        If it never hatches, you can cancel it for a refund from{' '}
                        {new Date(pack.cancelAt * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.
                    </p>
                )}
            </div>
        );
    }

    return (
        <div className={styles.pack}>
            <p className={styles.lead}>
                A welcome for new trainers: three pets at once, for one price. You can only get it before your first pet.
            </p>
            <div className={styles.names}>
                {names.map((name, i) => (
                    <label key={i} className={styles.field}>
                        <span>Pet {i + 1}</span>
                        <input
                            type="text"
                            value={name}
                            maxLength={PET_NAME_MAX_CHARS}
                            placeholder="Name…"
                            disabled={pack.busy !== null}
                            onChange={(e) => setNames((current) => current.map((n, j) => (j === i ? e.target.value : n)))}
                        />
                    </label>
                ))}
            </div>
            {names.some((n) => n.trim()) && problem && (
                <span className={styles.problem} role="alert">
                    {problem}
                </span>
            )}
            {cost && <FeeCoins amount={cost} spending={pack.busy === 'request'} className={styles.fee} />}
            {pack.packFee !== undefined && pack.entropyFee !== undefined && (
                <p className={styles.note}>
                    {fees.formatAmount(pack.packFee)} for the pack, plus {fees.formatAmount(pack.entropyFee)} for the
                    randomness that decides their looks.
                </p>
            )}
            <NeonButton
                tone="amber"
                disabled={problem !== null || pack.cost === undefined || pack.busy !== null}
                onClick={() => void pack.request(names.map((n) => n.trim()) as [string, string, string]).catch(() => undefined)}
            >
                {pack.cost === undefined ? 'Loading the price…' : 'Get the starter pack'}
            </NeonButton>
        </div>
    );
};

export default StarterPack;
