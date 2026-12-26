import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

import { useSound } from '@contexts/sound';
import { useDialogFocus } from '@hooks/useDialogFocus';
import { readEntered, rememberEntered } from './entered';
import { useBootProgress } from './boot-progress';
import { splashProgress } from './splash';
import painting from '@assets/sky/title.webp';
import arenaIcon from '@assets/sky/places/arena.webp';
import nestIcon from '@assets/sky/dock/nest.webp';
import trainIcon from '@assets/sky/places/train.webp';
import marriageIcon from '@assets/sky/places/marriage.webp';
import marketIcon from '@assets/sky/places/market.webp';
import ledgerIcon from '@assets/sky/places/ledger.webp';
import styles from './index.module.css';

/** How long the title takes to fade away after the tap. */
const LEAVE_MS = 500;
/** How long each tip stays before the next. */
const TIP_MS = 5000;

/** What a player does on the islands, each with its place's painted icon. */
const FEATURES = [
    { icon: arenaIcon, title: 'Battle', text: 'Duel, or fight three on three in the Arena' },
    { icon: nestIcon, title: 'Breed', text: 'Hatch new pets from two parents’ DNA' },
    { icon: trainIcon, title: 'Train', text: 'Spend gene points and rise through the tiers' },
    { icon: marriageIcon, title: 'Marry', text: 'Wed your pet to another trainer’s' },
    { icon: marketIcon, title: 'Gear up', text: 'Weapons, armour and trinkets at the Sky Market' },
    { icon: ledgerIcon, title: 'Prove it', text: 'Every battle is a signed stone anyone can check' },
] as const;

const TIPS = [
    'Every level after the first brings three gene points to spend on your pet.',
    'In a team battle each pet follows its own tactic: Focus, Breaker, Hunter or Bodyguard.',
    'Bond grows as a pet fights for you, and starts over when the pet is sold.',
    'Married pets can breed together, even when they belong to different trainers.',
    'Open a Ledger Stone to check any battle in your own browser.',
    'A blow from an element that beats its target lands harder.',
] as const;

/** What the bar says it is doing, by how far it has filled. */
const stageOf = (progress: number, ready: boolean) =>
    ready
        ? 'The islands are ready'
        : progress < 0.35
          ? 'Raising the islands'
          : progress < 0.65
            ? 'Waking the pets'
            : progress < 0.9
              ? 'Lighting the arena'
              : 'Opening the gates';

/**
 * The title screen: the game's name over a painting of the Sky Islands (made from the approved
 * title mockup by `scripts/sky-art/`), what a player does there, and a loading bar that fills as
 * the islands load and then turns into the key that enters.
 *
 * The bar carries on from the splash in index.html (`splash.ts`), which shows from the first
 * paint, and fills from what has actually loaded (`useBootProgress`): the fonts, this painting
 * and every picture on the islands under it. Shown on the home page once a browser session; a
 * link straight to any other page skips it. The tap is also the gesture browsers require before
 * a page may play sound, so the game's sound starts with the jingle that plays on entering.
 */
const TitleScreen: React.FC = () => {
    const { play } = useSound();
    const [stage, setStage] = useState<'shown' | 'leaving' | 'gone'>(() => (readEntered() ? 'gone' : 'shown'));
    const [start] = useState(splashProgress);
    const { progress, ready } = useBootProgress(stage === 'shown', painting, start);
    const [tip, setTip] = useState(0);
    const dialog = useRef<HTMLDivElement>(null);

    const enter = () => {
        if (stage !== 'shown' || !ready) return;
        play('levelUp');
        rememberEntered();
        setStage('leaving');
    };
    const enterRef = useRef(enter);
    enterRef.current = enter;
    // Tab stays on the title while it shows: past its one key lay the islands it hides.
    useDialogFocus(dialog, stage === 'shown');

    // Focus goes to the screen rather than its key, so no focus ring frames the logo on load;
    // Enter or Space on the screen enters, as on any title screen, once the islands are ready.
    // Keys aimed at the key are left to it, which already turns them into a click. A tap
    // anywhere on the screen enters too, the key's own among them: its click comes up to the
    // screen, so it has no handler of its own, and one press enters once.
    useEffect(() => {
        const screen = dialog.current;
        screen?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.target === dialog.current && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                enterRef.current();
            }
        };
        const onTap = () => enterRef.current();
        window.addEventListener('keydown', onKey);
        screen?.addEventListener('click', onTap);
        return () => {
            window.removeEventListener('keydown', onKey);
            screen?.removeEventListener('click', onTap);
        };
    }, []);

    useEffect(() => {
        if (stage !== 'shown') return undefined;
        const timer = setInterval(() => setTip((n) => (n + 1) % TIPS.length), TIP_MS);
        return () => clearInterval(timer);
    }, [stage]);

    useEffect(() => {
        if (stage !== 'leaving') return undefined;
        const timer = setTimeout(() => setStage('gone'), LEAVE_MS);
        return () => clearTimeout(timer);
    }, [stage]);

    if (stage === 'gone') return null;
    const percent = Math.round(progress * 100);

    return createPortal(
        <div
            ref={dialog}
            className={clsx(styles.title, stage === 'leaving' && styles.leaving, ready && styles.ready)}
            role="dialog"
            aria-modal="true"
            aria-label="Crypto Pets"
            tabIndex={-1}
        >
            {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
            <div className={styles.sky} style={{ backgroundImage: `url("${painting}")` }} aria-hidden />
            <div className={styles.content}>
                <div className={styles.brand}>
                    <span className={styles.logo}>CryptoPets</span>
                    <span className={styles.tagline}>The Sky Islands</span>
                </div>

                <ul className={styles.features} aria-label="What awaits on the islands">
                    {FEATURES.map((feature, i) => (
                        <li key={feature.title} className={styles.feature} style={{ '--i': i } as React.CSSProperties}>
                            <span className={styles.medal} aria-hidden>
                                <img src={feature.icon} alt="" draggable={false} />
                            </span>
                            <b className={styles.featureTitle}>{feature.title}</b>
                            <span className={styles.featureText}>{feature.text}</span>
                        </li>
                    ))}
                </ul>

                <div className={styles.gate}>
                    {ready ? (
                        // Its click comes up to the screen, which enters (above).
                        <button type="button" className={styles.tap} aria-label="Tap to enter the Sky Islands">
                            Tap to enter
                        </button>
                    ) : (
                        <div className={styles.loader}>
                            <div
                                className={styles.bar}
                                role="progressbar"
                                aria-label="Loading the Sky Islands"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={percent}
                            >
                                <span className={styles.fill} style={{ width: `${percent}%` }}>
                                    <span className={styles.spark} aria-hidden />
                                </span>
                            </div>
                            <p className={styles.stage}>
                                {stageOf(progress, ready)}… <b>{percent}%</b>
                            </p>
                        </div>
                    )}
                    <p key={tip} className={styles.tip}>
                        <b>Tip</b> {TIPS[tip]}
                    </p>
                </div>
            </div>
            <p className={styles.note}>Sound starts when you tap in. The speaker key at the top mutes it.</p>
        </div>,
        document.body,
    );
};

export default TitleScreen;
