import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

import { useSound } from '@contexts/sound';
import { useDialogFocus } from '@hooks/useDialogFocus';
import { readEntered, rememberEntered } from './entered';
import painting from '@assets/sky/title.webp';
import styles from './index.module.css';

/** How long the title takes to fade away after the tap. */
const LEAVE_MS = 500;

/**
 * The title screen: the game's name over a painting of the Sky Islands (made from the approved
 * title mockup by `scripts/sky-art/`), and one tap to enter the islands.
 *
 * Shown on the home page once a browser session; a link straight to any other page skips it.
 * The tap is also the gesture browsers require before a page may play sound, so the game's
 * sound starts with the jingle that plays on entering.
 */
const TitleScreen: React.FC = () => {
    const { play } = useSound();
    const [stage, setStage] = useState<'shown' | 'leaving' | 'gone'>(() => (readEntered() ? 'gone' : 'shown'));
    const dialog = useRef<HTMLDivElement>(null);

    const enter = () => {
        if (stage !== 'shown') return;
        play('levelUp');
        rememberEntered();
        setStage('leaving');
    };
    const enterRef = useRef(enter);
    enterRef.current = enter;
    // Tab stays on the title while it shows: past its one key lay the islands it hides.
    useDialogFocus(dialog, stage === 'shown');

    // Focus goes to the screen rather than its button, so no focus ring frames the logo on
    // load; Enter or Space on the screen enters, as on any title screen. Keys aimed at the
    // button are left to it, which already turns them into a click.
    useEffect(() => {
        dialog.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.target === dialog.current && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                enterRef.current();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => {
        if (stage !== 'leaving') return undefined;
        const timer = setTimeout(() => setStage('gone'), LEAVE_MS);
        return () => clearTimeout(timer);
    }, [stage]);

    if (stage === 'gone') return null;

    return createPortal(
        <div
            ref={dialog}
            className={clsx(styles.title, stage === 'leaving' && styles.leaving)}
            role="dialog"
            aria-modal="true"
            aria-label="Crypto Pets"
            tabIndex={-1}
        >
            {/* The URL is quoted: Vite inlines a small asset as a data URL with quotes inside it. */}
            <div className={styles.sky} style={{ backgroundImage: `url("${painting}")` }} aria-hidden />
            <button
                type="button"
                className={styles.enter}
                onClick={enter}
                aria-label="Tap to enter the Sky Islands"
            >
                <span className={styles.logo}>CryptoPets</span>
                <span className={styles.tagline}>The Sky Islands</span>
                <span className={styles.tap}>Tap to enter</span>
            </button>
            <p className={styles.note}>Sound starts when you tap in. The speaker key at the top mutes it.</p>
        </div>,
        document.body,
    );
};

export default TitleScreen;
