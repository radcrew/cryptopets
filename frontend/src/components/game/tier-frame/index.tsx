import React from 'react';
import clsx from 'clsx';

import styles from './index.module.css';

/** The seven painted tier frames, the same art the image service frames NFT pictures with. */
const FRAMES = import.meta.glob<string>('../../../assets/sky/frames/frame-*.webp', { eager: true, import: 'default' });
const TIER_FILES = ['common', 'uncommon', 'rare', 'epic', 'mythic', 'legendary', 'fable'] as const;

/** The frame picture for a tier, 1 (Common) to 7 (Fable), or undefined outside that range. */
export const tierFrameUrl = (tier: number): string | undefined => {
    const file = TIER_FILES[tier - 1];
    return file ? FRAMES[`../../../assets/sky/frames/frame-${file}.webp`] : undefined;
};

type TierFrameProps = {
    /** The current tier, which the frame follows as the pet trains up. */
    tier: number;
    /** A pet born Fable, which carries a star seal at the foot of its frame. */
    bornFable?: boolean;
    className?: string;
};

/**
 * A 3.0 pet's tier frame over its portrait: the painted frame of its current tier, laid over
 * whatever its container holds. Born and raised Fables share the Fable frame; a born Fable adds
 * the seal, as its NFT picture does. Decorative, so a reader gets the tier from the text beside it.
 */
const TierFrame: React.FC<TierFrameProps> = ({ tier, bornFable = false, className }) => {
    const url = tierFrameUrl(tier);
    if (!url) return null;
    return (
        <span className={clsx(styles.frame, className)} aria-hidden>
            <img className={styles.picture} src={url} alt="" draggable={false} />
            {bornFable && <span className={styles.seal}>★</span>}
        </span>
    );
};

export default TierFrame;
