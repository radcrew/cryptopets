import React from 'react';
import styles from './index.module.css';

/** Fixed rather than random, so the fall looks the same on every win and in every test. */
const PIECES = Array.from({ length: 90 }, (_, i) => ({
    left: (i * 61 + Math.floor(i / 9) * 4) % 100,
    delay: ((i * 13) % 40) / 10,
    duration: 3.2 + ((i * 7) % 10) / 5,
    hue: ['#ffd25a', '#ff7bcb', '#7dd6ff', '#7be08a', '#ffffff', '#ff9f3a'][i % 6],
    spin: (i * 53) % 360,
    wide: i % 3 === 0,
}));

/**
 * Confetti falling over the whole scene after a win, as the result mockup scatters it: behind the
 * verdict and the keys, never in the way of a tap, and still under reduced motion.
 */
const ResultConfetti: React.FC = () => (
    <div className={styles.fall} aria-hidden>
        {PIECES.map((p, i) => (
            <i
                key={i}
                className={p.wide ? styles.wide : undefined}
                style={
                    {
                        left: `${p.left}%`,
                        background: p.hue,
                        animationDelay: `${p.delay}s`,
                        animationDuration: `${p.duration}s`,
                        '--spin': `${p.spin}deg`,
                    } as React.CSSProperties
                }
            />
        ))}
    </div>
);

export default ResultConfetti;
