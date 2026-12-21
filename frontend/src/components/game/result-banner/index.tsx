import React, { useEffect } from 'react';
import clsx from 'clsx';
import { useSound } from '@contexts/sound';
import styles from './index.module.css';

type ResultBannerProps = {
    /** The verdict: true for a win, false for a loss, null while the result is still coming. */
    won: boolean | null;
    /** The plaque's words: VICTORY!, DEFEATED, or what is happening while there is no verdict. */
    title: React.ReactNode;
    /** What happened, on the ribbon under the plaque. */
    sub?: React.ReactNode;
    /** A quieter line under the ribbon: who the fight was against. */
    caption?: React.ReactNode;
    as?: 'div' | 'h2' | 'h3';
};

/**
 * A battle's verdict, as the result mockup carves it: a gold plaque slammed onto the scene for a
 * win, with light turning behind it, or a slate one for a loss, and a ribbon unfurling under it
 * with what happened. Each verdict sounds its own jingle as it lands; a result still coming has a
 * plain plaque and no sound.
 */
const ResultBanner: React.FC<ResultBannerProps> = ({ won, title, sub, caption, as: Tag = 'h3' }) => {
    const { play } = useSound();
    useEffect(() => {
        if (won !== null) play(won ? 'victory' : 'defeat');
    }, [won, play]);

    return (
        <div className={clsx(styles.banner, won === true && styles.won, won === false && styles.lost, won === null && styles.pending)}>
            {won === true && <span className={styles.rays} aria-hidden />}
            <div className={styles.plaque}>
                <Tag className={styles.title}>{title}</Tag>
            </div>
            {sub && (
                <p className={styles.ribbon} role="status">
                    <span>{sub}</span>
                </p>
            )}
            {caption && <p className={styles.caption}>{caption}</p>}
        </div>
    );
};

export default ResultBanner;
