import React from 'react';
import clsx from 'clsx';

import styles from './clouds.module.css';

/** A cloud drifting across the scene: its picture, its height on the scene (percent from the top),
 *  its width (percent of the scene's width), how long one crossing takes, where in that crossing it
 *  starts, and whether it passes in front of the islands. */
export type Cloud = { src: string; top: number; width: number; seconds: number; start: number; front?: boolean; opacity: number };

/**
 * Clouds drifting slowly across the sky, at two depths: most behind the islands, a few faint ones
 * in front, low down (docs/plan-sky-islands.md, Life). Each starts part of the way through its
 * crossing, so the sky is never empty when the page opens. Still under reduced motion.
 */
const Clouds: React.FC<{ clouds: readonly Cloud[]; front: boolean }> = ({ clouds, front }) => (
    <div className={clsx(styles.clouds, front && styles.front)} aria-hidden>
        {clouds
            .filter((c) => Boolean(c.front) === front)
            .map((c) => (
                <img
                    key={`${c.src}-${c.top}`}
                    className={styles.cloud}
                    src={c.src}
                    alt=""
                    draggable={false}
                    style={
                        {
                            top: `${c.top}%`,
                            width: `${c.width}%`,
                            opacity: c.opacity,
                            animationDuration: `${c.seconds}s`,
                            animationDelay: `${-c.start * c.seconds}s`,
                            '--rest': `${c.start * 100}cqw`,
                        } as React.CSSProperties
                    }
                />
            ))}
    </div>
);

export default Clouds;
