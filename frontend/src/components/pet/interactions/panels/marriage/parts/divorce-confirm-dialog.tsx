import React from 'react';
import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import type { PendingDivorce } from '../types';
import styles from '../index.module.css';

export type DivorceConfirmDialogProps = {
    pending: PendingDivorce;
    /** The player's pet's name, by id. */
    petName: (id: string) => string;
    /** The spouse's name where the chain roster knows it. */
    spouseName?: string;
    busy: boolean;
    isDivorcing: boolean;
    onCancel: () => void;
    onConfirm: () => void;
};

/**
 * Asks before a divorce, which cannot be taken back: both pets wait out a marriage cooldown
 * before either can marry again (on both chains, so a pair cannot divorce and remarry at will),
 * and breeding between them across the two wallets ends.
 */
const DivorceConfirmDialog: React.FC<DivorceConfirmDialogProps> = ({
    pending,
    petName,
    spouseName,
    busy,
    isDivorcing,
    onCancel,
    onConfirm,
}) => (
    <NeonModal isOpen onRequestClose={onCancel} title="Divorce?">
        <p className={styles.confirmBody}>
            Your <strong>{petName(pending.petId)}</strong> (#{pending.petId}) and{' '}
            <strong>{spouseName ?? `#${pending.spouseId}`}</strong> will no longer be married.
        </p>
        <p className={styles.confirmBody}>
            Both pets then wait out a marriage cooldown before either can marry again, and breeding
            between them across the two wallets ends.
        </p>
        <div className={styles.confirmActions}>
            <NeonButton tone="ghost" size="sm" onClick={onCancel} disabled={busy}>
                Cancel
            </NeonButton>
            <NeonButton tone="magenta" size="sm" onClick={onConfirm} disabled={busy}>
                {isDivorcing ? 'Divorcing...' : 'Divorce'}
            </NeonButton>
        </div>
    </NeonModal>
);

export default DivorceConfirmDialog;
