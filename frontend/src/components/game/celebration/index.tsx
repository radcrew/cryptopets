import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

import NeonButton from '@components/ui/neon-button';
import { useSound, type SoundName } from '@contexts/sound';
import { useDialogFocus } from '@hooks/useDialogFocus';
import styles from './index.module.css';

/** Taps it takes to crack an egg: enough to feel earned, few enough not to be a chore. */
const EGG_TAPS = 3;
/** How long the egg bursts or the chest lid flies open before the reveal. */
const OPEN_MS = 650;

type Stage = 'intro' | 'opening' | 'reveal';

type CelebrationProps = {
    /** Stamped across the card on the reveal, and the dialog's accessible name. */
    title: string;
    sub?: React.ReactNode;
    /** The pet or item being celebrated. */
    art?: React.ReactNode;
    /** Glow, rays and frame colour: usually the pet's or the item's rarity colour. */
    tone?: string;
    /** Played on the reveal. */
    sound: SoundName;
    /** A tap-to-open moment before the reveal: crack an egg, or open a chest. */
    intro?: 'egg' | 'chest';
    /** Whether what the intro opens onto has loaded. Until it has, a cracked egg stays shut,
     *  rocking, rather than opening onto a card with nothing in it. Defaults to true. */
    ready?: boolean;
    onClose: () => void;
    /** Anything extra under the subtitle, such as an XP bar. */
    children?: React.ReactNode;
};

/**
 * A reward moment over the page, as the hatch mockup draws it: a parchment card with its title on
 * a wooden ribbon, the pet or item standing in rays of light (a hatchling still in the bottom of
 * its shell), what happened, and the key that closes it; and its sound.
 *
 * Purely a celebration of something that has already happened. Every caller opens it from
 * a success the feature already reported, and closing it changes nothing. Escape closes it
 * at any stage, so the egg and the chest never stand between a player and the page.
 */
const Celebration: React.FC<CelebrationProps> = ({ title, sub, art, tone, sound, intro, ready = true, onClose, children }) => {
    const { play } = useSound();
    const [stage, setStage] = useState<Stage>(intro ? 'intro' : 'reveal');
    const [taps, setTaps] = useState(0);
    const card = useRef<HTMLDivElement>(null);
    useDialogFocus(card);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    useEffect(() => {
        if (stage !== 'opening' || !ready) return undefined;
        const timer = setTimeout(() => setStage('reveal'), OPEN_MS);
        return () => clearTimeout(timer);
    }, [stage, ready]);
    const hatching = stage === 'opening' && !ready;

    useEffect(() => {
        if (stage === 'reveal') play(sound);
    }, [stage, sound, play]);

    // Focus follows the stage: the egg or chest first, then the button that closes the card.
    useEffect(() => {
        card.current?.querySelector('button')?.focus();
    }, [stage]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeRef.current();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const tapIntro = () => {
        play('crack');
        if (intro === 'chest') {
            setStage('opening');
            return;
        }
        const next = taps + 1;
        setTaps(next);
        if (next >= EGG_TAPS) setStage('opening');
    };

    return createPortal(
        <div className={styles.veil}>
            <div
                ref={card}
                className={styles.card}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                style={tone ? ({ '--tone': tone } as React.CSSProperties) : undefined}
            >
                {stage === 'reveal' ? (
                    <>
                        <h2 className={styles.title}>{title}</h2>
                        <span className={styles.rays} aria-hidden />
                        {art && (
                            <div className={clsx(styles.art, intro === 'egg' && styles.inShell)}>
                                {intro === 'egg' && <Shell />}
                                {art}
                                {intro === 'egg' && <Shell front />}
                            </div>
                        )}
                        {sub && <p className={styles.sub}>{sub}</p>}
                        {children}
                        <NeonButton tone="amber" className={styles.done} onClick={onClose}>
                            Nice!
                        </NeonButton>
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            className={clsx(styles.intro, stage === 'opening' && (hatching ? styles.hatching : styles.opening))}
                            onClick={tapIntro}
                            disabled={stage === 'opening'}
                            aria-label={
                                intro === 'egg'
                                    ? `Tap the egg to crack it, ${EGG_TAPS - taps} more`
                                    : 'Open the chest'
                            }
                        >
                            {intro === 'egg' ? <Egg cracks={taps} /> : <Chest open={stage === 'opening'} />}
                        </button>
                        <p className={styles.hint} role={hatching ? 'status' : undefined}>
                            {hatching ? 'Hatching…' : intro === 'egg' ? `Tap the egg · ${taps} / ${EGG_TAPS}` : 'Tap to open'}
                        </p>
                    </>
                )}
            </div>
        </div>,
        document.body,
    );
};

/** Crack lines, in the order the taps reveal them. */
const CRACKS = [
    'M50 18 L44 34 L54 44 L46 58',
    'M46 58 L36 66 L42 78 M54 44 L66 52 L60 64',
    'M42 78 L30 88 M60 64 L72 76 L64 90 M36 66 L22 64',
];

/** The egg, wobbling on each tap; keyed by the crack count so every tap replays the wobble. */
const Egg: React.FC<{ cracks: number }> = ({ cracks }) => (
    <svg key={cracks} className={styles.egg} viewBox="0 0 100 128" aria-hidden>
        <path
            d="M50 4 C76 4 94 52 94 82 A44 44 0 0 1 6 82 C6 52 24 4 50 4 Z"
            fill="url(#celebration-egg)"
            stroke="#ffcf70"
            strokeWidth="2"
        />
        <defs>
            <radialGradient id="celebration-egg" cx="36%" cy="30%" r="75%">
                <stop offset="0" stopColor="#ffffff" />
                <stop offset=".3" stopColor="#fff4d6" />
                <stop offset="1" stopColor="#ffb347" />
            </radialGradient>
        </defs>
        <ellipse cx="38" cy="40" rx="6" ry="9" fill="#fff" opacity=".7" />
        <circle cx="62" cy="70" r="6" fill="#ff9f3a" opacity=".45" />
        <circle cx="40" cy="92" r="4" fill="#ff9f3a" opacity=".45" />
        {CRACKS.slice(0, cracks).map((d) => (
            <path key={d} d={d} fill="none" stroke="#5a2a10" strokeWidth="2.6" strokeLinecap="round" />
        ))}
    </svg>
);

/** The bottom of the cracked egg, in front of the hatchling standing in it. */
/** The shell's bottom half, its rim broken where the hatchling came out. */
const SHELL = 'M4 14 L14 4 L24 15 L35 2 L46 14 L57 3 L67 15 L78 4 L88 15 L96 8 C99 38 80 58 50 58 C20 58 1 38 4 14 Z';
/** Its front lip: the part in front of the hatchling's feet, broken off jaggedly. */
const LIP = 'M0 46 L9 40 L18 47 L28 39 L38 46 L48 38 L58 46 L68 39 L78 47 L88 40 L100 45 L100 60 L0 60 Z';

/**
 * The shell a hatchling stands in: its inside, shaded, behind the pet, and only its front lip in
 * front, over the feet. The whole shell drawn in front hid a low animal, a snail or a crab,
 * almost entirely.
 */
const Shell: React.FC<{ front?: boolean }> = ({ front = false }) => (
    <svg className={clsx(styles.shell, front && styles.shellFront)} viewBox="0 0 100 60" aria-hidden>
        <defs>
            {front ? (
                <>
                    <linearGradient id="celebration-shell" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#fffaf0" />
                        <stop offset="1" stopColor="#ecd3a0" />
                    </linearGradient>
                    <clipPath id="celebration-shell-lip">
                        <path d={LIP} />
                    </clipPath>
                </>
            ) : (
                <linearGradient id="celebration-shell-inside" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#f3dfb4" />
                    <stop offset="1" stopColor="#c99f62" />
                </linearGradient>
            )}
        </defs>
        <g clipPath={front ? 'url(#celebration-shell-lip)' : undefined}>
            <path
                d={SHELL}
                fill={front ? 'url(#celebration-shell)' : 'url(#celebration-shell-inside)'}
                stroke="#b98a4c"
                strokeWidth="2"
                strokeLinejoin="round"
            />
            {front && (
                <path d="M14 30 C22 44 36 50 50 51" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".6" />
            )}
        </g>
    </svg>
);

const Chest: React.FC<{ open: boolean }> = ({ open }) => (
    <span className={clsx(styles.chest, open && styles.chestOpen)} aria-hidden>
        <span className={styles.beam} />
        <span className={styles.box} />
        <span className={styles.lid} />
        <span className={styles.lock} />
    </span>
);

export default Celebration;
