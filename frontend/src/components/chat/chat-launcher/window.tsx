import React, { useEffect, useRef, useState } from 'react';
import { useAuth, useChainCapabilities, useChatThreads } from '@shared/core';

import { AuthActionButton } from '@components/common';
import NeonButton from '@components/ui/neon-button';
import RoundKey from '@components/ui/round-key';
import { friendlyError } from '@components/ui/toast/friendly-error';
import { MARRIAGE_PATH, MESSAGES_PATH } from '@constants/routes';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import messagesIcon from '@assets/sky/places/messages.webp';
import { Conversation, ThreadList } from '..';
import styles from './index.module.css';

/**
 * The conversations in a small window over the page: the list of them, then one opened, with a
 * key back to the list, one to the full Messages page, and one to close. Says what is missing
 * first when the player cannot read them yet: a wallet, a session, a marriage.
 */
const ChatWindow: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const navigate = useIsleNavigate();
    const { isConnected, walletAddress } = useChainCapabilities();
    const { isAuthenticated } = useAuth();
    const { threads, isLoading, error } = useChatThreads();
    const [openId, setOpenId] = useState<string | null>(null);
    const open = threads.find((thread) => thread.threadId === openId) ?? null;
    const box = useRef<HTMLDivElement>(null);

    useEffect(() => {
        box.current?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const go = (path: string, state?: object) => {
        onClose();
        navigate(path, state ? { state } : undefined);
    };

    const body = !isConnected ? (
        <p className={styles.note}>Connect your wallet to see your conversations.</p>
    ) : !isAuthenticated ? (
        <div className={styles.note}>
            <p>Sign in to open your conversations.</p>
            <AuthActionButton tone="amber" size="sm" signInLabel="Sign in" onClick={() => undefined}>
                Sign in
            </AuthActionButton>
        </div>
    ) : error ? (
        <p className={styles.note}>
            {friendlyError(error, 'Your conversations could not be opened. Try again in a moment.').message}
        </p>
    ) : isLoading ? (
        <div className="loading-container">
            <div className="loading-spinner" />
        </div>
    ) : threads.length === 0 ? (
        <div className={styles.note}>
            <p>No conversations yet. Marry one of your pets to another player&apos;s to open a thread with them.</p>
            <NeonButton tone="amber" size="sm" onClick={() => go(MARRIAGE_PATH)}>
                Go to Marriage
            </NeonButton>
        </div>
    ) : open ? (
        // Remounts on another thread, so a draft stays with the conversation it was written in.
        <Conversation key={open.threadId} thread={open} me={walletAddress ?? ''} />
    ) : (
        <ThreadList threads={threads} selectedId={null} onSelect={setOpenId} />
    );

    return (
        <div ref={box} id="chat-window" className={styles.window} role="dialog" aria-label="Messages" tabIndex={-1}>
            <header className={styles.head}>
                {open ? (
                    <RoundKey icon="back" size="sm" onClick={() => setOpenId(null)} aria-label="All conversations" />
                ) : (
                    <img className={styles.headIcon} src={messagesIcon} alt="" draggable={false} />
                )}
                <b className={styles.title}>Messages</b>
                <RoundKey
                    icon="expand"
                    size="sm"
                    onClick={() => go(MESSAGES_PATH, open ? { threadId: open.threadId } : undefined)}
                    aria-label="Open the Messages page"
                    title="Full screen"
                />
                <RoundKey icon="close" size="sm" onClick={onClose} aria-label="Close messages" />
            </header>
            <div className={styles.body}>{body}</div>
        </div>
    );
};

export default ChatWindow;
