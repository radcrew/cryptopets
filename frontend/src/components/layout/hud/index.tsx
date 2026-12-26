import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { shortAddress, useAuth, useChainCapabilities, usePlayerRank } from '@shared/core';

import Icon, {
    BattleIcon,
    ChestIcon,
    EggIcon,
    FlameIcon,
    MuscleIcon,
    ScrollIcon,
    SoundOffIcon,
    SoundOnIcon,
    TrophyIcon,
} from '@components/ui/icon';
import AccountDropdown from '@components/wallet/account-dropdown';
import { HOME_PATH, TRAINER_PATH } from '@constants/routes';
import { useErrorAlert } from '@hooks/useErrorAlert';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { useSound } from '@contexts/sound';
import { HUD_MESSAGES_SLOT } from '@components/chat/chat-launcher';
import styles from './index.module.css';

/**
 * The daily quests the scroll previews, pending real quest data. Nothing is tracked yet, so every
 * bar stands empty and no day of the streak is lit: a preview showing quests done would claim
 * progress the player never made.
 */
const QUESTS = [
    { icon: BattleIcon, label: 'Win 3 battles', reward: '+50 XP' },
    { icon: MuscleIcon, label: 'Train a pet', reward: '+25 XP' },
    { icon: EggIcon, label: 'Breed a new pet', reward: '+100 XP' },
] as const;

/** The week, for the streak row. */
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * The player's plate: who they are and where they stand on the leaderboard.
 *
 * Its states, all real: a rank, unranked (no pet has fought yet: the board takes anyone who has
 * fought, won or lost), a failed read said as such, and nothing at all while it loads. A
 * failed read is not shown as unranked, which would tell a ranked player to go and fight.
 */
const PlayerPlate: React.FC = () => {
    const { activeKind, walletAddress } = useChainCapabilities();
    const { isAuthenticated } = useAuth();
    const { rank, isLoading, isError } = usePlayerRank(activeKind);
    const navigate = useIsleNavigate();

    if (isLoading) return null;

    return (
        <button
            type="button"
            className={styles.plate}
            onClick={() => navigate(TRAINER_PATH)}
            aria-label="Open your trainer card"
        >
            <span className={styles.ring} aria-hidden>
                {rank ? `#${rank.rank}` : <Icon as={TrophyIcon} glow="none" noGap />}
            </span>
            <span className={styles.who}>
                <b>{walletAddress ? `Trainer ${shortAddress(walletAddress)}` : 'Trainer'}</b>
                <span>
                    {/* The board is read only when signed in. Signed out, nobody has asked yet,
                        which is not the same answer as unranked. */}
                    {!isAuthenticated
                        ? 'Sign in to see your rank'
                        : rank
                          ? `Rank #${rank.rank} · ${rank.winCount} win${rank.winCount === 1 ? '' : 's'}`
                          : isError
                            ? 'Rank unavailable just now'
                            : 'Unranked · fight once to join'}
                </span>
            </span>
        </button>
    );
};

/** The daily quests scroll, opened from its key and closed by Escape or a click elsewhere. */
const Quests: React.FC = () => {
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        const onPointer = (e: PointerEvent) => {
            if (!root.current?.contains(e.target as Node)) setOpen(false);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('pointerdown', onPointer);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onPointer);
        };
    }, [open]);

    return (
        <div className={styles.quests} ref={root}>
            <button
                type="button"
                className={styles.key}
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                aria-label="Daily quests"
            >
                <Icon as={ScrollIcon} tone="amber" glow="none" noGap />
            </button>
            {open && (
                <div className={styles.questPanel} role="dialog" aria-label="Daily quests">
                    <div className={styles.questTitle}>
                        Daily quests <span className={styles.soonPill}>Coming soon</span>
                    </div>
                    <p className={styles.questNote}>
                        Fresh quests every day, a streak to keep, and a chest for finishing all three.
                    </p>
                    <ul className={styles.questList}>
                        {QUESTS.map((q) => (
                            <li key={q.label}>
                                <span className={styles.questRow}>
                                    <span>
                                        <Icon as={q.icon} tone="amber" glow="none" />
                                        {q.label}
                                    </span>
                                    <em>{q.reward}</em>
                                </span>
                                <span className={styles.questTrack}>
                                    <span className={styles.questFill} style={{ width: '0%' }} />
                                </span>
                            </li>
                        ))}
                    </ul>
                    <div className={styles.week} aria-label="Day streak, a preview">
                        {WEEK.map((day, i) => (
                            <span key={i}>
                                <Icon as={FlameIcon} tone="amber" glow="none" noGap />
                                {day}
                            </span>
                        ))}
                    </div>
                    <button type="button" className={styles.chest} disabled>
                        <Icon as={ChestIcon} tone="amber" glow="none" /> Daily chest · finish all three
                    </button>
                </div>
            )}
        </div>
    );
};

/**
 * The game HUD, floating over the top of every scene: the logo home and the player's plate,
 * then the quests scroll, the sound switch and the wallet.
 */
const Hud: React.FC = () => {
    const { isConnected } = useChainCapabilities();
    const { muted, toggleMuted } = useSound();
    // A sign-in that fails (a declined signature, a refused nonce) says why, once, wherever the
    // player pressed the key: the key alone only flips back to "Sign in", as if ignored.
    const { signInError } = useAuth();
    useErrorAlert(signInError, 'sign-in', 'Signing in did not work. Try again.');

    return (
        <header className={styles.hud}>
            <Link to={HOME_PATH} className={styles.logo} aria-label="Crypto Pets home">
                CRYPTO
                <br />
                PETS
            </Link>
            {isConnected && <PlayerPlate />}
            <span className={styles.spacer} />
            {/* On a phone the messages key stands here (`ChatLauncher`), clear of the page. */}
            <span id={HUD_MESSAGES_SLOT} className={styles.messagesSlot} />
            {isConnected && <Quests />}
            {/* aria-pressed: one control whose state changes, rather than a label that flips. */}
            <button
                type="button"
                className={styles.key}
                onClick={toggleMuted}
                aria-pressed={!muted}
                aria-label="Sound effects"
                title={muted ? 'Turn sound on' : 'Mute sound'}
            >
                <Icon as={muted ? SoundOffIcon : SoundOnIcon} tone="amber" glow="none" noGap />
            </button>
            <div className={styles.wallet}>
                <AccountDropdown />
            </div>
        </header>
    );
};

export default Hud;
