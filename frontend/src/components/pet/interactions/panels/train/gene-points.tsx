import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
    emptyGenes,
    GENE_MAX,
    getRarityName,
    planGeneSpend,
    roomFor,
    STAT_GENES,
    useAllocateGenes,
    type GeneSet,
    type Pet,
    type PetGrowth,
    type StatGene,
} from '@shared/core';

import NeonButton from '@components/ui/neon-button';
import NeonModal from '@components/ui/neon-modal';
import { useDialogFocus } from '@hooks/useDialogFocus';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './gene-points.module.css';

const LABELS: Record<StatGene, { short: string; name: string }> = {
    hp: { short: 'HP', name: 'Health' },
    atk: { short: 'ATK', name: 'Attack' },
    def: { short: 'DEF', name: 'Defence' },
    int: { short: 'INT', name: 'Intelligence' },
    mdef: { short: 'MDEF', name: 'Magic defence' },
    spd: { short: 'SPD', name: 'Speed, which decides who strikes first' },
};

type GenePointsProps = {
    pet: Pet;
    growth: PetGrowth;
    isOpen: boolean;
    onClose: () => void;
};

/**
 * The gene board (Attributes 2.0): a pet earns 3 gene points a level after the first and
 * spends them on any of its six stat genes, each up to 99. Birth plus trained genes set its
 * tier, so spending can raise it. Points are staged with the keys first and sent only after a
 * confirm step, because spending is permanent: the backend keeps no way to take them back.
 */
const GenePoints: React.FC<GenePointsProps> = ({ pet, growth, isOpen, onClose }) => {
    const [staged, setStaged] = useState<GeneSet>(emptyGenes);
    const [confirming, setConfirming] = useState(false);
    const [spent, setSpent] = useState<number | null>(null);
    const { allocate, isPending, error, reset } = useAllocateGenes();
    useErrorAlert(error, 'gene-points', 'The gene points could not be spent. Please try again.');

    // A different pet, or a fresh opening, starts from nothing staged.
    useEffect(() => {
        setStaged(emptyGenes());
        setConfirming(false);
        setSpent(null);
        reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pet.id, isOpen]);

    const plan = useMemo(() => planGeneSpend(growth, staged), [growth, staged]);
    const nothingToSpend = growth.unspent === 0;

    const step = (stat: StatGene, by: 1 | -1) => {
        setSpent(null);
        setStaged((current) => {
            if (by > 0 && roomFor(growth, current, stat) === 0) return current;
            if (by < 0 && current[stat] === 0) return current;
            return { ...current, [stat]: current[stat] + by };
        });
    };

    const send = async () => {
        try {
            await allocate({ chain: pet.chain, petId: pet.id, points: staged });
            setSpent(plan.spent);
            setStaged(emptyGenes());
            setConfirming(false);
        } catch {
            // The alert above says what went wrong; the staged points stay for another try.
            setConfirming(false);
        }
    };

    const tierName = (tier: number) => getRarityName(tier, pet.chain);

    return (
        <NeonModal isOpen={isOpen} onRequestClose={onClose} title={`${pet.name}'s genes`} contentClassName={styles.body}>
            <div className={styles.summary}>
                <span className={styles.points}>
                    <b>{plan.remaining}</b> gene point
                    {plan.remaining === 1 ? '' : 's'} to spend
                </span>
                <span className={styles.tier}>
                    {tierName(growth.tier)}, gene total {growth.total}
                    {growth.nextCut !== null ? ` (next tier at ${growth.nextCut})` : ' (the top tier)'}
                </span>
            </div>

            <ul className={styles.rows} aria-label="Stat genes">
                {STAT_GENES.map((stat) => {
                    const birth = growth.birth[stat];
                    const trained = growth.trained[stat];
                    const add = staged[stat];
                    const total = birth + trained + add;
                    return (
                        <li key={stat} className={styles.row}>
                            <span className={styles.label} title={LABELS[stat].name}>
                                {LABELS[stat].short}
                            </span>
                            <span className={styles.track} aria-hidden>
                                <span className={styles.birth} style={{ width: `${(birth / GENE_MAX) * 100}%` }} />
                                <span className={styles.trained} style={{ width: `${(trained / GENE_MAX) * 100}%` }} />
                                <span className={styles.staged} style={{ width: `${(add / GENE_MAX) * 100}%` }} />
                            </span>
                            <span className={styles.value}>
                                {total}
                                {add > 0 && <small> +{add}</small>}
                            </span>
                            <span className={styles.keys}>
                                <button
                                    type="button"
                                    className={styles.step}
                                    onClick={() => step(stat, -1)}
                                    disabled={add === 0 || isPending}
                                    aria-label={`One point less on ${LABELS[stat].short}`}
                                >
                                    −
                                </button>
                                <button
                                    type="button"
                                    className={styles.step}
                                    onClick={() => step(stat, 1)}
                                    disabled={roomFor(growth, staged, stat) === 0 || isPending}
                                    aria-label={`One point more on ${LABELS[stat].short}`}
                                >
                                    +
                                </button>
                            </span>
                        </li>
                    );
                })}
            </ul>

            <p className={styles.legend}>
                <span className={clsx(styles.swatch, styles.birth)} /> born with
                <span className={clsx(styles.swatch, styles.trained)} /> trained
                <span className={clsx(styles.swatch, styles.staged)} /> to spend now
            </p>

            {confirming ? (
                <ConfirmSpend pending={isPending} onBack={() => setConfirming(false)} onSpend={() => void send()}>
                    Spend {plan.spent} point{plan.spent === 1 ? '' : 's'} on {pet.name}?
                    {plan.tier > growth.tier && ` It rises to ${tierName(plan.tier)}.`} This cannot be undone.
                </ConfirmSpend>
            ) : (
                <div className={styles.actions}>
                    {spent !== null && (
                        <span className={styles.done} role="status">
                            {spent} point{spent === 1 ? '' : 's'} spent.
                        </span>
                    )}
                    <NeonButton tone="ghost" onClick={() => setStaged(emptyGenes())} disabled={plan.spent === 0 || isPending}>
                        Clear
                    </NeonButton>
                    <NeonButton
                        tone="amber"
                        onClick={() => setConfirming(true)}
                        disabled={nothingToSpend || plan.problem !== null || isPending}
                    >
                        {nothingToSpend ? 'No points yet' : plan.spent > 0 ? `Spend ${plan.spent}` : 'Choose stats'}
                    </NeonButton>
                </div>
            )}

            <p className={styles.note}>
                {pet.name} earns 3 points every level. Each gene goes up to {GENE_MAX}, and a higher gene total can
                raise its tier.
            </p>
        </NeonModal>
    );
};

export default GenePoints;

/**
 * The step before a spend, which is never refunded: an alert dialog that takes focus on Back, the
 * safe answer, keeps it inside until answered, and hands it back afterwards.
 */
const ConfirmSpend: React.FC<{ children: React.ReactNode; pending: boolean; onBack: () => void; onSpend: () => void }> = ({
    children,
    pending,
    onBack,
    onSpend,
}) => {
    const ref = useRef<HTMLDivElement>(null);
    useDialogFocus(ref);
    useEffect(() => {
        ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }, []);
    return (
        <div ref={ref} className={styles.confirm} role="alertdialog" aria-label="Confirm spending gene points">
            <p>{children}</p>
            <div className={styles.actions}>
                <NeonButton tone="ghost" onClick={onBack} disabled={pending}>
                    Back
                </NeonButton>
                <NeonButton tone="amber" onClick={onSpend} disabled={pending}>
                    {pending ? 'Spending…' : 'Spend them'}
                </NeonButton>
            </div>
        </div>
    );
};
