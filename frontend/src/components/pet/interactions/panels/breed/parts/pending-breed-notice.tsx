import React, { useEffect, useRef } from 'react';
import { usePendingBreed, usePendingSolanaBreed } from '@shared/core';
import NeonButton from '@components/ui/neon-button';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './notices.module.css';

type PendingBreedNoticeProps = {
    /** Parent to check for an unresolved breed; null/empty renders nothing. */
    petId?: string;
    /** Friendly label for the pet (e.g. its name); falls back to the id. */
    label?: string;
    /**
     * When true, also checks if the current Solana wallet has a pending breed
     * request. Pass only once per breed panel to avoid duplicate banners.
     */
    checkSolana?: boolean;
    /** Called once its Settle key's transaction confirms, so the page can hatch the egg. */
    onSettled?: (petId: string) => void;
};

/**
 * Recovery banner for an interrupted async breed. v2 breed is request → VRF →
 * settle; if the settle tx never lands, the parents stay pending and can't breed
 * again. EVM: Settle once VRF has fulfilled, or Cancel if it has not within a day
 * (GameLogic.CANCEL_DELAY; a cancel before that reverts).
 * Solana: recovery is automatic on the next breed attempt.
 */
const PendingBreedNotice: React.FC<PendingBreedNoticeProps> = ({
    petId,
    label,
    checkSolana = false,
    onSettled,
}) => {
    const pending = usePendingBreed(petId);
    // Once per settle sent from here: the notice hides as soon as the breed is no longer pending.
    const settledRef = useRef<string | null>(null);
    const settledHash = pending.settle.done ? pending.settle.hash ?? null : null;
    useEffect(() => {
        if (!settledHash || !petId || settledRef.current === settledHash) return;
        settledRef.current = settledHash;
        onSettled?.(petId);
    }, [settledHash, petId, onSettled]);
    const solanaPending = usePendingSolanaBreed(checkSolana);
    useErrorAlert(
        pending.settle.error ?? pending.cancel.error ?? solanaPending.cancel.error,
        'pending-breed',
        'The unfinished breed could not be resolved. Please try again.',
    );

    if (!pending.isPending && !solanaPending.isPending) return null;

    // A rejected run is already in the hook's error, which raises the alert above; caught here
    // only so it is not also an unhandled rejection.
    const send = (run: () => Promise<void>) => () => void run().catch(() => undefined);

    const who = label ?? `#${petId}`;

    if (solanaPending.isPending && !pending.isPending) {
        const busy = solanaPending.cancel.isPending;
        return (
            <div className={styles.board} role="status">
                <p className={styles.text}>
                    You have an unresolved breed on Solana.
                    {solanaPending.canCancel
                        ? ' Randomness has expired — cancel to free the parents for a new breed.'
                        : ' Starting a new breed will resume it and mint the offspring automatically.'}
                </p>
                {solanaPending.canCancel && (
                    <div className={styles.keys}>
                        <NeonButton tone="ghost" size="sm" onClick={send(solanaPending.cancel.run)} disabled={busy}>
                            {busy ? 'Cancelling…' : 'Cancel'}
                        </NeonButton>
                    </div>
                )}
            </div>
        );
    }

    const busy = pending.settle.isPending || pending.cancel.isPending;
    return (
        <div className={styles.board} role="status">
            <p className={styles.text}>
                <strong>{who}</strong> has an unresolved breed. Settle it once the randomness is
                ready (mints the offspring), or cancel it if it still hasn&apos;t arrived a day
                after the request.
            </p>
            <div className={styles.keys}>
                <NeonButton tone="ghost" size="sm" onClick={send(pending.cancel.run)} disabled={busy}>
                    {pending.cancel.isPending ? 'Cancelling…' : 'Cancel'}
                </NeonButton>
                <NeonButton tone="amber" size="sm" onClick={send(pending.settle.run)} disabled={busy}>
                    {pending.settle.isPending ? 'Settling…' : 'Settle'}
                </NeonButton>
            </div>
        </div>
    );
};

export default PendingBreedNotice;
