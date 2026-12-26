import React, { lazy, Suspense, useCallback, useRef, useState } from 'react';
import clsx from 'clsx';

import messagesIcon from '@assets/sky/places/messages.webp';
import styles from './index.module.css';

// The window and the chat it draws load on the first press: the shell is in every page's first
// download, and most visits never open a conversation.
const ChatWindow = lazy(() => import('./window'));

/**
 * The messages key in the screen's bottom-right corner, a painted letter on a round wooden
 * medallion, and the window of conversations it opens over the page: a player answers a
 * message without leaving the arena or the nest. The window's full-screen key goes to the
 * Messages page, which has no key of its own here.
 */
const ChatLauncher: React.FC = () => {
    const [open, setOpen] = useState(false);
    const key = useRef<HTMLButtonElement>(null);
    // Back to the key that opened it, so the keyboard does not lose its place.
    const close = useCallback(() => {
        setOpen(false);
        key.current?.focus();
    }, []);

    return (
        <>
            {open && (
                <Suspense fallback={null}>
                    <ChatWindow onClose={close} />
                </Suspense>
            )}
            <button
                ref={key}
                type="button"
                className={clsx(styles.launcher, open && styles.launcherOpen)}
                onClick={() => (open ? close() : setOpen(true))}
                aria-label={open ? 'Close messages' : 'Open messages'}
                aria-expanded={open}
                aria-controls={open ? 'chat-window' : undefined}
            >
                <img src={messagesIcon} alt="" draggable={false} />
            </button>
        </>
    );
};

export default ChatLauncher;
