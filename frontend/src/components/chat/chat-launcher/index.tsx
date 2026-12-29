import React, { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

import messagesIcon from '@assets/sky/places/messages.webp';
import styles from './index.module.css';

// The window and the chat it draws load on the first press: the shell is in every page's first
// download, and most visits never open a conversation.
const ChatWindow = lazy(() => import('./window'));

/** The HUD's slot for the key on a phone (`Hud` renders it). */
export const HUD_MESSAGES_SLOT = 'hud-messages';

/** A phone: where the stylesheet stands the key in the HUD rather than the corner. */
const PHONE = '(max-width: 600px)';
const onPhoneChange = (notify: () => void) => {
    const query = globalThis.matchMedia?.(PHONE);
    query?.addEventListener('change', notify);
    return () => query?.removeEventListener('change', notify);
};
const readPhone = () => globalThis.matchMedia?.(PHONE).matches ?? false;

/**
 * The messages key in the screen's bottom-right corner, a painted letter on a round wooden
 * medallion, and the window of conversations it opens over the page: a player answers a
 * message without leaving the arena or the nest. The window's full-screen key goes to the
 * Messages page, which has no key of its own here.
 *
 * On a phone the key is a round key in the HUD's row, beside the quests and the sound, and the
 * window opens under the HUD. Its corner there was above the dock and the pets tray, where it
 * covered a page's own keys, such as the duel's Clear.
 */
const ChatLauncher: React.FC = () => {
    const [open, setOpen] = useState(false);
    const key = useRef<HTMLButtonElement>(null);
    const phone = useSyncExternalStore(onPhoneChange, readPhone, () => false);
    // The shell draws the HUD before this key, so its slot is there once this has mounted.
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    useEffect(() => setSlot(document.getElementById(HUD_MESSAGES_SLOT)), []);
    const inHud = phone && slot !== null;
    // Back to the key that opened it, so the keyboard does not lose its place.
    const close = useCallback(() => {
        setOpen(false);
        key.current?.focus();
    }, []);

    const button = (
        <button
            ref={key}
            type="button"
            className={clsx(styles.launcher, inHud && styles.inHud, open && styles.launcherOpen)}
            onClick={() => (open ? close() : setOpen(true))}
            aria-label={open ? 'Close messages' : 'Open messages'}
            aria-expanded={open}
            aria-controls={open ? 'chat-window' : undefined}
        >
            <img src={messagesIcon} alt="" draggable={false} />
        </button>
    );

    return (
        <>
            {open && (
                <Suspense fallback={null}>
                    <ChatWindow onClose={close} />
                </Suspense>
            )}
            {inHud ? createPortal(button, slot) : button}
        </>
    );
};

export default ChatLauncher;
