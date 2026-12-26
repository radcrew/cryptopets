import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';
import {
    CHAT_REACTIONS,
    sameAccount,
    servedSpeciesId,
    shortAddress,
    useChainCapabilities,
    useChatMessages,
    useChatThreads,
    type ChatMessage,
    type ChatThread,
    type Pet,
    type PetChain,
} from '@shared/core';

import DashboardPanel from '@components/common/dashboard-panel';
import PetArt from '@components/pet/pet-art';
import SessionGate from '@components/common/session-gate';
import Icon, { MarriageIcon } from '@components/ui/icon';
import NeonButton from '@components/ui/neon-button';
import { CHAT_WS_URL } from '../../config';
import { HOME_PATH, MARRIAGE_PATH } from '@constants/routes';
import { Tones } from '@constants/tones';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { friendlyError } from '@components/ui/toast/friendly-error';

/** The married pets behind a thread, as a one-line reason it exists. */
function marriageLine(thread: ChatThread): string {
    return thread.pets.map((pair) => `${pair.petName} ♥ ${pair.spouseName}`).join(', ');
}

/**
 * The pet standing in for each side of a thread.
 *
 * A thread belongs to two owners, but what the game connected is their pets, and a
 * truncated wallet address identifies nobody. Where a pair has several married couples
 * the first is used: the rows are ordered by pet id, so the choice is stable between
 * loads rather than shuffling with the query plan.
 */
function facesOf(thread: ChatThread): { mine: Pet | null; theirs: Pet | null } {
    const pair = thread.pets[0];
    if (!pair) return { mine: null, theirs: null };
    const chain = thread.chain as PetChain;
    // `dna` is newer than the rest of the payload, and the client deploys separately from
    // the backend that serves it. No dna means no art and no emoji, so the row falls back
    // to a plain bubble rather than throwing on `BigInt(undefined)` and taking the page
    // down over an avatar.
    // The species id names a 3.0 EVM pet's animal; drawn from the DNA alone it would be another.
    const face = (id: string, name: string, dna?: string, speciesId?: number) =>
        dna
            ? (({ id, name, chain, dna: BigInt(dna), speciesId: speciesId == null ? undefined : servedSpeciesId(chain, speciesId) }) as Pet)
            : null;
    return {
        mine: face(pair.petId, pair.petName, pair.petDna, pair.petSpeciesId),
        theirs: face(pair.spousePetId, pair.spouseName, pair.spouseDna, pair.spouseSpeciesId),
    };
}

/**
 * The day a message belongs to, as a label to sit above it.
 *
 * Relative for the two days anyone is likely to be reading — a date says less than
 * "Today" when today is what you mean — and an absolute date beyond that. The weekday is
 * included within the past week because that is how people refer to recent conversations.
 */
/** Built once: a date method given options builds a new formatter on every call, and every
 *  message reads up to three of them. */
const WEEKDAY = new Intl.DateTimeFormat([], { weekday: 'long' });
const DAY_MONTH = new Intl.DateTimeFormat([], { day: 'numeric', month: 'long' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat([], { day: 'numeric', month: 'long', year: 'numeric' });
const CLOCK = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });

function dayLabel(createdAt: string, now: Date): string | null {
    const at = new Date(createdAt);
    if (Number.isNaN(at.getTime())) return null;

    const days = Math.round(
        (startOfDay(now).getTime() - startOfDay(at).getTime()) / 86_400_000,
    );
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return WEEKDAY.format(at);
    // The year only when it is not the year everyone is already in.
    return (at.getFullYear() === now.getFullYear() ? DAY_MONTH : DAY_MONTH_YEAR).format(at);
}

/** Local midnight, so "same day" means the reader's day rather than UTC's. */
function startOfDay(at: Date): Date {
    return new Date(at.getFullYear(), at.getMonth(), at.getDate());
}

function timeOf(createdAt: string): string {
    const at = new Date(createdAt);
    return Number.isNaN(at.getTime()) ? '' : CLOCK.format(at);
}

/**
 * How many of the set the picker offers before it is expanded.
 *
 * The first six, which is what everyone reaches for; the rest are one press away. A wall
 * of forty as the first thing you see is a decision where a reaction should be a reflex.
 */
const QUICK_REACTIONS = 6;

/** How close to the top the reader gets before the next page of history is fetched. */
const OLDER_TRIGGER_PX = 120;

/** Room the collapsed row and the full grid each need above the trigger to open upward. */
const QUICK_HEIGHT = 52;
const PICKER_MAX_HEIGHT = 224;

/**
 * The chips under a message: one per emoji used, with how many used it.
 *
 * Tapping a chip you are already in removes your reaction, which is the same gesture as
 * adding it and is what both messengers do.
 */
const ReactionChips: React.FC<{
    message: ChatMessage;
    onReact: (messageId: number, emoji: string) => void;
}> = ({ message, onReact }) => {
    const reactions = message.reactions ?? [];
    if (reactions.length === 0) return null;

    return (
        <div className={styles.reactions}>
            {reactions.map((reaction) => (
                <button
                    key={reaction.emoji}
                    type="button"
                    className={clsx(
                        styles.reactionChip,
                        reaction.mine && styles.isMineReaction,
                        reaction.count > 1 && styles.hasCount,
                    )}
                    onClick={() => onReact(message.id, reaction.emoji)}
                    aria-pressed={reaction.mine}
                    aria-label={`${reaction.emoji} ${reaction.count}`}
                >
                    <span aria-hidden>{reaction.emoji}</span>
                    {/* The count is worth showing only once it stops being obvious. */}
                    {reaction.count > 1 && (
                        <span className={styles.reactionCount}>{reaction.count}</span>
                    )}
                </button>
            ))}
        </div>
    );
};

/**
 * The control that adds a reaction, beside the bubble on the side away from the pet.
 *
 * The picker is a fixed six — the list the server accepts — so there is no search, no
 * skin-tone menu and nothing to load. It opens inward, over the message rather than the
 * margin, because the transcript scrolls vertically and clips anything that runs past its
 * edge sideways.
 */
const ReactionAdd: React.FC<{
    message: ChatMessage;
    onReact: (messageId: number, emoji: string) => void;
}> = ({ message, onReact }) => {
    const [picking, setPicking] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [below, setBelow] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);

    const close = useCallback(() => {
        setPicking(false);
        // Reset, so reopening starts at the quick row rather than wherever it was left.
        setExpanded(false);
    }, []);

    /** Distance from the trigger to the top of the transcript, which is what clips it. */
    const roomAbove = () => {
        const trigger = triggerRef.current?.getBoundingClientRect();
        const list = triggerRef.current?.closest('ol')?.getBoundingClientRect();
        return trigger && list ? trigger.top - list.top : Number.POSITIVE_INFINITY;
    };

    /**
     * Opens upward, or downward when there is not room above.
     *
     * Measured per state rather than fixed: the transcript clips the picker, and the
     * collapsed row needs a fraction of the height the full grid does — deciding once
     * with either number gets the other case wrong.
     */
    const toggle = () => {
        if (picking) {
            close();
            return;
        }
        setBelow(roomAbove() < QUICK_HEIGHT);
        setPicking(true);
    };

    const expand = () => {
        setBelow(roomAbove() < PICKER_MAX_HEIGHT);
        setExpanded(true);
    };

    // A click anywhere else closes it, which is what every menu does and what a reader
    // expects when they have changed their mind. Escape too: the picker takes focus, so
    // leaving the keyboard without a way out would trap it.
    useEffect(() => {
        if (!picking) return;

        const onPointerDown = (event: MouseEvent) => {
            if (rootRef.current?.contains(event.target as Node)) return;
            close();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') close();
        };

        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [picking, close]);

    const offered = expanded ? CHAT_REACTIONS : CHAT_REACTIONS.slice(0, QUICK_REACTIONS);

    return (
        <div className={styles.reactionTrigger} ref={rootRef}>
            <button
                ref={triggerRef}
                type="button"
                className={styles.reactionAdd}
                onClick={toggle}
                aria-expanded={picking}
                aria-label="Add a reaction"
                title="Add a reaction"
            >
                <span aria-hidden>☺</span>
            </button>

            {picking && (
                <div
                    className={clsx(
                        styles.reactionPicker,
                        below && styles.isBelow,
                        expanded && styles.isExpanded,
                    )}
                    role="group"
                    aria-label="Reactions"
                >
                    {offered.map((emoji) => (
                        <button
                            key={emoji}
                            type="button"
                            className={styles.reactionOption}
                            onClick={() => {
                                onReact(message.id, emoji);
                                close();
                            }}
                            aria-label={emoji}
                        >
                            {emoji}
                        </button>
                    ))}

                    {!expanded && (
                        <button
                            type="button"
                            className={styles.reactionMore}
                            onClick={expand}
                            aria-label="More reactions"
                            title="More reactions"
                        >
                            <span className={styles.reactionMoreChevron} aria-hidden />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

/** The two married pets behind a thread, side by side in round windows. */
const Faces: React.FC<{ thread: ChatThread; className: string }> = ({ thread, className }) => {
    const { mine, theirs } = facesOf(thread);
    return (
        <span className={className} aria-hidden>
            {[mine, theirs].map((pet, i) =>
                pet ? (
                    <span key={i} className={styles.face}>
                        <PetArt pet={pet} />
                    </span>
                ) : null,
            )}
        </span>
    );
};

/**
 * The conversations, as the Messages mockup hangs them on a wooden board: each row the two
 * married pets' faces, who they are, and a heart. The messages window over every page
 * (`ChatLauncher`) hangs the same board.
 */
export const ThreadList: React.FC<{
    threads: ChatThread[];
    selectedId: string | null;
    onSelect: (threadId: string) => void;
}> = ({ threads, selectedId, onSelect }) => (
    <ul className={styles.threadList}>
        {threads.map((thread) => (
            <li key={thread.threadId}>
                <button
                    type="button"
                    className={
                        thread.threadId === selectedId
                            ? `${styles.threadButton} ${styles.isActive}`
                            : styles.threadButton
                    }
                    onClick={() => onSelect(thread.threadId)}
                    aria-current={thread.threadId === selectedId ? 'true' : undefined}
                >
                    <Faces thread={thread} className={styles.threadFaces} />
                    <span className={styles.threadText}>
                        <span className={styles.threadName}>{marriageLine(thread)}</span>
                        <span className={styles.threadSub}>with {shortAddress(thread.counterpart)}</span>
                    </span>
                    <span className={styles.threadHeart} aria-hidden>
                        ♥
                    </span>
                </button>
            </li>
        ))}
    </ul>
);

/**
 * The message box and its Send key. It holds the draft itself, so each keystroke re-renders the
 * box alone rather than the whole conversation above it.
 */
const Composer: React.FC<{ send: (text: string) => Promise<unknown>; isSending: boolean }> = ({ send, isSending }) => {
    const [draft, setDraft] = useState('');
    const boxRef = useRef<HTMLTextAreaElement>(null);

    // Grows with the draft up to the max height the stylesheet sets, then scrolls.
    //
    // Reset to `auto` first: scrollHeight never shrinks below the height already set, so
    // measuring without clearing it makes the box one-way. The border is added back
    // because scrollHeight covers content and padding but not the border, and the box is
    // border-box — without it the field is short by its own border and scrolls a line
    // that fits.
    useEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        box.style.height = 'auto';
        const border = box.offsetHeight - box.clientHeight;
        box.style.height = `${box.scrollHeight + border}px`;
    }, [draft]);

    /**
     * Enter sends; Shift+Enter and Ctrl+Enter break the line.
     *
     * The messenger convention, and the reason the box is a textarea at all — a form's
     * lone text input submits on Enter for free, but it can only ever hold one line.
     *
     * `isComposing` guards the Enter that closes an IME candidate window: for anyone
     * typing Japanese, Korean or Chinese that keystroke picks a character and would
     * otherwise fire the message off mid-word.
     */
    const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey) return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        void submit(event);
    };

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        const text = draft.trim();
        if (!text || isSending) return;
        try {
            // Cleared only after the server accepts it: a send refused because the
            // marriage ended must leave the text where the player can see it.
            await send(text);
            setDraft('');
        } catch {
            // Already surfaced through `sendError`. Caught rather than left to reject,
            // which in an onSubmit handler becomes an unhandled rejection nobody sees.
        }
    };

    return (
        <form className={styles.composer} onSubmit={submit}>
            <textarea
                ref={boxRef}
                rows={1}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Write a message"
                maxLength={2000}
                aria-label="Message"
            />
            <NeonButton type="submit" tone="amber" size="sm" disabled={!draft.trim() || isSending}>
                {isSending ? 'Sending…' : 'Send'}
            </NeonButton>
        </form>
    );
};

/** One conversation on parchment: its header, its messages and the box to write in. Also the
 *  messages window's, over every page. */
export const Conversation: React.FC<{ thread: ChatThread; me: string }> = ({ thread, me }) => {
    const {
        messages,
        readUpTo,
        markRead,
        react,
        isLoading,
        error,
        isLive,
        online,
        send,
        isSending,
        sendError,
        hasOlder,
        isLoadingOlder,
        loadOlder,
    } = useChatMessages({
        threadId: thread.threadId,
        socketUrl: CHAT_WS_URL,
    });
    useErrorAlert(sendError, 'chat-send');

    // Only a live channel can say anyone is present. While it is down every dot would
    // otherwise read grey, which is indistinguishable from "they left" — so the header
    // says the channel is offline instead of asserting anything about the other person.
    const counterpartOnline =
        isLive && online.some((address) => sameAccount(address, thread.counterpart));
    const faces = useMemo(() => facesOf(thread), [thread]);
    // What "Today" is measured against. Read per render rather than memoized, so a tab
    // left open across midnight relabels on the next render instead of insisting
    // yesterday is still today. Nothing memoizes on its identity.
    const now = new Date();
    const listRef = useRef<HTMLOListElement>(null);
    // Height before an older page arrives, so the view can be pinned to what the reader
    // was looking at. A ref, not state: it is read during layout, never rendered.
    const heightBeforeLoad = useRef(0);
    const endRef = useRef<HTMLDivElement>(null);

    /**
     * Fetches the page before the top when the reader gets near it.
     *
     * A scroll handler rather than an IntersectionObserver on a sentinel: one threshold
     * on one element, and it needs no observer to exist in a test environment.
     */
    const onScroll = () => {
        const list = listRef.current;
        if (!list || !hasOlder || isLoadingOlder || list.scrollTop > OLDER_TRIGGER_PX) return;
        heightBeforeLoad.current = list.scrollHeight;
        loadOlder();
    };

    /**
     * Holds the reader's place when older messages are prepended.
     *
     * Content added above shifts everything down by its height; without this the view
     * jumps to a different part of the conversation the moment a page lands. Layout
     * effect, not a plain one, so the correction happens before the browser paints and
     * the jump is never visible.
     */
    useLayoutEffect(() => {
        const list = listRef.current;
        if (!list || heightBeforeLoad.current === 0) return;
        list.scrollTop += list.scrollHeight - heightBeforeLoad.current;
        heightBeforeLoad.current = 0;
    }, [messages]);

    // Chats are read from the bottom. Keyed on the newest id rather than length so a
    // re-read that changes nothing does not yank the view while someone scrolls up.
    const newest = messages[messages.length - 1];
    const newestId = newest?.id;
    useEffect(() => {
        endRef.current?.scrollIntoView({ block: 'end' });
    }, [newestId]);

    // Open thread means read. Marking on arrival rather than on visibility is the v1
    // rule: this panel shows one conversation at a time and scrolls to the end, so a
    // message that lands here is on screen. Own messages are skipped — the watermark
    // exists to answer what the *other* side has seen.
    useEffect(() => {
        if (newest && !sameAccount(newest.sender, me)) markRead(newest.id);
    }, [newest, me, markRead]);

    return (
        <div className={styles.conversation}>
            <header className={styles.conversationHeader}>
                <Faces thread={thread} className={styles.headerFaces} />
                <span className={styles.headerText}>
                    {/* Led by the married pets, as the thread list is: a shortened address
                        identifies nobody. */}
                    <span className={styles.conversationTitle}>{marriageLine(thread)}</span>
                    <span className={styles.conversationSub}>{shortAddress(thread.counterpart)}</span>
                </span>
                {!isLive && (
                    <span className={styles.offline} title="Reconnecting; messages still send">
                        reconnecting
                    </span>
                )}
                {/* A round light at the header's end, as the mockup lights it. Only while the
                    channel is live: reconnecting, it cannot know, and "Offline" would say the
                    other player left. */}
                {isLive && (
                    <span
                        className={counterpartOnline ? `${styles.dot} ${styles.isOnline}` : styles.dot}
                        // The dot is the whole signal, so it carries the text rather than
                        // relying on colour, which a screen reader cannot see and a
                        // colour-blind player may not distinguish.
                        role="img"
                        aria-label={counterpartOnline ? 'Online' : 'Offline'}
                        title={counterpartOnline ? 'Online now' : 'Offline'}
                    />
                )}
            </header>

            {error ? (
                <p className={`${styles.placeholder} ${styles.error}`}>
                    {friendlyError(error, 'This conversation could not be opened. Try again in a moment.').message}
                </p>
            ) : isLoading ? (
                <div className="loading-container">
                    <div className="loading-spinner" />
                </div>
            ) : messages.length === 0 ? (
                <p className={`${styles.placeholder} ${styles.empty}`}>
                    No messages yet. Say hello.
                </p>
            ) : (
                <ol className={styles.messages} ref={listRef} onScroll={onScroll}>
                    {hasOlder && (
                        <li className={styles.historyNotice} aria-live="polite">
                            {isLoadingOlder ? 'Loading earlier messages…' : ''}
                        </li>
                    )}
                    {messages.map((message, index) => {
                        const isMine = sameAccount(message.sender, me);
                        const next = messages[index + 1];
                        // One face per run of consecutive messages, on the last of the
                        // run. Repeating it on every line in a two-person thread is the
                        // noise messengers avoid; dropping it entirely loses the thing
                        // worth showing, which is whose pet is talking.
                        const endsRun = !next || sameAccount(next.sender, me) !== isMine;
                        const face = isMine ? faces.mine : faces.theirs;
                        // A heading only where the day changes, which for the first
                        // message on screen is always.
                        const previous = messages[index - 1];
                        const day = dayLabel(message.createdAt, now);
                        const startsDay =
                            day !== null &&
                            (!previous || dayLabel(previous.createdAt, now) !== day);
                        return (
                            <React.Fragment key={message.id}>
                            {startsDay && (
                                <li className={styles.dayMark} role="separator">
                                    <span>{day}</span>
                                </li>
                            )}
                            <li
                                className={
                                    isMine ? `${styles.message} ${styles.isMine}` : styles.message
                                }
                            >
                                {/* The pet rides beside the bubble; reactions hang under
                                    the pair. Nesting the bubble and its reactions together
                                    instead put the pet level with the reaction chips,
                                    since the row bottom-aligns whatever it holds. */}
                                <div className={styles.row}>
                                    {endsRun && face ? (
                                        <span className={styles.messageFace} title={face.name}>
                                            <PetArt pet={face} />
                                        </span>
                                    ) : (
                                        // Holds the column so bubbles in a run stay aligned
                                        // with the one that carries the face.
                                        <span className={styles.messageFaceGap} aria-hidden />
                                    )}
                                <div className={styles.bubble}>
                                    <span className={styles.messageText}>{message.text}</span>
                                    {/* Time and receipt travel together in the bubble's
                                        bottom-right corner. Own messages carry the
                                        receipt: yours is the only side whose reading is
                                        news to anyone. */}
                                    <span className={styles.messageMeta}>
                                        <span className={styles.messageTime}>
                                            {timeOf(message.createdAt)}
                                        </span>
                                        {isMine && (
                                            <span
                                                className={
                                                    message.id <= readUpTo
                                                        ? `${styles.receipt} ${styles.isSeen}`
                                                        : styles.receipt
                                                }
                                                role="img"
                                                aria-label={
                                                    message.id <= readUpTo ? 'Seen' : 'Sent'
                                                }
                                                title={message.id <= readUpTo ? 'Seen' : 'Sent'}
                                            >
                                                {message.id <= readUpTo ? '✓✓' : '✓'}
                                            </span>
                                        )}
                                    </span>
                                </div>
                                <ReactionAdd message={message} onReact={react} />
                                </div>
                                <ReactionChips message={message} onReact={react} />
                            </li>
                            </React.Fragment>
                        );
                    })}
                    <div ref={endRef} />
                </ol>
            )}

            <Composer send={send} isSending={isSending} />
        </div>
    );
};

/**
 * Private chat between owners whose pets are married (roadmap §2 v1).
 *
 * The thread list is whatever the backend says it is. There is no way to start a
 * conversation from here, by design: v1 has no discovery surface at all, so the only
 * people a player can message are ones the game already connected them to. That is what
 * lets v1 ship without block/report — a protection that ends the moment open DMs land.
 *
 * An empty list is the normal state for most players and says so, rather than looking
 * like a failed load.
 */
const Chat: React.FC = () => {
    const navigate = useIsleNavigate();
    const { walletAddress } = useChainCapabilities();
    const { threads, isLoading, error } = useChatThreads();
    // The conversation the messages window had open, when its full-screen key brought the player.
    const { state } = useLocation();
    const [selectedId, setSelectedId] = useState<string | null>(
        () => (state as { threadId?: string } | null)?.threadId ?? null,
    );

    const selected = useMemo(
        () => threads.find((thread) => thread.threadId === selectedId) ?? threads[0] ?? null,
        [threads, selectedId],
    );

    const goBack = () => navigate(HOME_PATH);
    const heading = (
        <>
            <Icon as={MarriageIcon} tone={Tones.Violet} />
            Messages
        </>
    );

    return (
        <SessionGate
            title={heading}
            connectPrompt="Connect your wallet to see your conversations"
            signInPrompt="Sign in to open your conversations"
            back={goBack}
        >
            <DashboardPanel
                className={styles.page}
                title={heading}
                description="Private threads with the owners your pets are married to"
                back={goBack}
            >
                {error ? (
                    <p className={styles.error}>
                        {friendlyError(error, 'Your conversations could not be opened. Try again in a moment.').message}
                    </p>
                ) : isLoading ? (
                    <div className="loading-container">
                        <div className="loading-spinner" />
                    </div>
                ) : threads.length === 0 ? (
                    <div className={styles.empty}>
                        <p>
                            No conversations yet. Marry one of your pets to another player&apos;s to open
                            a thread with them.
                        </p>
                        <NeonButton tone="amber" size="sm" onClick={() => navigate(MARRIAGE_PATH)}>
                            Go to Marriage
                        </NeonButton>
                    </div>
                ) : (
                    <div className={styles.layout}>
                        <ThreadList
                            threads={threads}
                            selectedId={selected?.threadId ?? null}
                            onSelect={setSelectedId}
                        />
                        {selected && (
                            <Conversation
                                // Remounts on thread change, so the draft and scroll position
                                // belong to the conversation on screen rather than following
                                // the reader into the next one.
                                key={selected.threadId}
                                thread={selected}
                                me={walletAddress ?? ''}
                            />
                        )}
                    </div>
                )}
            </DashboardPanel>
        </SessionGate>
    );
};

export default Chat;
