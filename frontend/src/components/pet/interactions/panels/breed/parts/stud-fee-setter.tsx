import React, { useEffect, useMemo, useState } from 'react';
import { formatEther, parseEther } from 'viem';
import { useChainCapabilities, useFees, usePetList, useSetStudFee, useStudFeeFor, type Pet } from '@shared/core';

import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './notices.module.css';

/** An ether amount a player typed, or null when it is not one (empty, negative, too precise). */
export const parseFeeInput = (text: string): bigint | null => {
    const trimmed = text.trim();
    if (!/^[0-9]+(\.[0-9]{1,18})?$/.test(trimmed)) return null;
    try {
        return parseEther(trimmed);
    } catch {
        return null;
    }
};

/**
 * Setting the stud fee another owner pays to breed with one of your pets (EVM only:
 * `GameLogic.setStudFee`). The choice lasts while you own the pet; after a sale the new owner
 * charges the game's default until they set their own. The Solana program charges one global
 * fee, so this stays hidden there. The fees are read only while the dialog is open.
 */
const StudFeeSetter: React.FC = () => {
    const { activeKind } = useChainCapabilities();
    const { pets } = usePetList();
    const own = useMemo(() => pets.filter((p) => p.chain === 'evm'), [pets]);
    const [open, setOpen] = useState(false);

    if (activeKind !== 'evm' || own.length === 0) return null;

    return (
        <>
            <div className={styles.board}>
                <p className={styles.text}>Set what other trainers pay to breed with your pets.</p>
                <div className={styles.keys}>
                    <NeonButton tone="ghost" size="sm" onClick={() => setOpen(true)}>
                        Stud fees
                    </NeonButton>
                </div>
            </div>
            {open && <StudFeeDialog pets={own} onClose={() => setOpen(false)} />}
        </>
    );
};

const StudFeeDialog: React.FC<{ pets: Pet[]; onClose: () => void }> = ({ pets, onClose }) => {
    const fees = useFees();
    const [petId, setPetId] = useState<string>(pets[0]?.id ?? '');
    const [text, setText] = useState('');
    const [saved, setSaved] = useState(false);
    const current = useStudFeeFor(petId || null);
    const { setFee, isPending, error, reset } = useSetStudFee();
    useErrorAlert(error, 'stud-fee', 'The stud fee could not be set. Please try again.');

    // Another pet starts afresh. A save refreshes the fee read, so that alone must not clear
    // "Saved." as the new fee arrives.
    useEffect(() => {
        setSaved(false);
        reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [petId]);

    // Each pet's field shows its current fee, and the new one once a save lands.
    useEffect(() => {
        setText(current !== undefined ? formatEther(current) : '');
    }, [current]);

    const fee = parseFeeInput(text);
    const unchanged = fee !== null && current !== undefined && fee === current;

    const save = async () => {
        if (fee === null || !petId) return;
        try {
            await setFee(petId, fee);
            setSaved(true);
        } catch {
            // The alert above says what went wrong.
        }
    };

    return (
        <NeonModal isOpen onRequestClose={onClose} title="Your stud fees" contentClassName={styles.feeBody}>
            <p className={styles.feeNote}>
                When another trainer&rsquo;s pet breeds with yours, they pay this fee to you. It stays while you own the
                pet; a new owner starts from the game&rsquo;s default.
            </p>
            <label className={styles.feeField}>
                <span>Pet</span>
                <select value={petId} onChange={(e) => setPetId(e.target.value)} disabled={isPending}>
                    {pets.map((p) => (
                        <option key={p.id} value={p.id}>
                            {p.name} (#{p.id})
                        </option>
                    ))}
                </select>
            </label>
            <p className={styles.feeNote}>
                Now: <strong>{current !== undefined ? fees.formatAmount(current) : '…'}</strong>
            </p>
            <label className={styles.feeField}>
                <span>New fee in ETH</span>
                <input
                    type="text"
                    inputMode="decimal"
                    value={text}
                    onChange={(e) => {
                        setSaved(false);
                        setText(e.target.value);
                    }}
                    placeholder="0.001"
                    disabled={isPending}
                    aria-invalid={text.trim() !== '' && fee === null}
                />
            </label>
            {text.trim() !== '' && fee === null && (
                <span className={styles.feeProblem} role="alert">
                    Enter an amount such as 0.001, or 0 to let others breed for free.
                </span>
            )}
            <div className={styles.feeKeys}>
                {saved && (
                    <span className={styles.feeSaved} role="status">
                        Saved.
                    </span>
                )}
                <NeonButton tone="ghost" onClick={onClose} disabled={isPending}>
                    Close
                </NeonButton>
                <NeonButton tone="amber" onClick={() => void save()} disabled={fee === null || unchanged || isPending}>
                    {isPending ? 'Saving…' : 'Save fee'}
                </NeonButton>
            </div>
        </NeonModal>
    );
};

export default StudFeeSetter;
