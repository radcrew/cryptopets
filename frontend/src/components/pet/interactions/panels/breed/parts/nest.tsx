import React from 'react';
import clsx from 'clsx';
import { getGeneration, type Pet } from '@shared/core';

import FeeCoins from '@components/game/fee-coins';
import type { BreedFee } from '@hooks/breed/useBreedPanel';
import nestArt from '@assets/sky/lab/nest.webp';
import styles from '../nest.module.css';

type NestProps = {
    petA: Pet | null;
    petB: Pet | null;
    /** Said in place of the generation while it cannot be known. */
    waiting?: string;
    /** Whether the egg glows, ready to be made. Defaults to both parents being chosen. */
    ready?: boolean;
    /** The name field and the breed key, on a row under the nest, and anything said about them. */
    children?: React.ReactNode;
    /** What laying the egg costs, shown once every part of it has loaded. */
    fee?: BreedFee | null;
    /** While the payment is on its way, the coins lift. */
    spending?: boolean;
    /** What stops the egg being laid, said in place of its cost and the rarity note: the nest is
     *  sized to the window, and a warning under them pushed the parents out of the panel. */
    warning?: React.ReactNode;
    /** The egg is laid and waiting on its randomness: it rocks in the nest, glowing warmer, and
     *  the tag says it is hatching (the tag is all a phone shows of the nest). */
    hatching?: boolean;
};

/**
 * The nest between the two parents, as the breeding lab's mockup paints it: a straw nest with
 * the egg glowing in it, its generation on a wooden tag hung from its rim, the egg's name and the
 * key that lays it on a row beneath, and a line saying what is not known yet.
 *
 * Only what is known is shown. The generation follows from the parents; the rarity does
 * not, because the chain decides it from randomness when the egg is settled, so the egg
 * says so rather than guessing one.
 */
const Nest: React.FC<NestProps> = ({
    petA,
    petB,
    waiting = 'Choose two parents',
    ready = Boolean(petA && petB),
    children,
    fee,
    spending = false,
    warning,
    hatching = false,
}) => {
    const generation =
        petA && petB ? Math.max(petA.generation ?? getGeneration(petA.dna), petB.generation ?? getGeneration(petB.dna)) + 1 : null;

    return (
        <div className={styles.nest}>
            <div className={clsx(styles.eggSpot, !ready && !hatching && styles.eggWaiting, hatching && styles.eggHatching)}>
                <span className={styles.glow} aria-hidden />
                <img className={styles.nestArt} src={nestArt} alt="" draggable={false} />
                <span className={styles.gen} role={hatching ? 'status' : undefined}>
                    {hatching ? 'Hatching…' : generation ? `Gen ${generation}` : waiting}
                </span>
            </div>
            {children}
            {warning ?? (
                <>
                    {fee && ready && (
                        <div className={styles.fee}>
                            <FeeCoins amount={fee.total} spending={spending} />
                            {fee.parts && <p className={styles.note}>{fee.parts}</p>}
                        </div>
                    )}
                    <p className={styles.note}>Its rarity is decided when it hatches.</p>
                </>
            )}
        </div>
    );
};

export default Nest;
