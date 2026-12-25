import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import type { IconType } from 'react-icons';
import {
    achievementsOf,
    bestiaryOf,
    BESTIARY_KINDS,
    BESTIARY_SIZE,
    BESTIARY_SKILLS,
    getPetAvatar,
    petKindName,
    getRarityColor,
    shortAddress,
    trainerTotals,
    useChainCapabilities,
    useLedgerStones,
    usePetList,
    usePlayerRank,
    type Achievement,
    type AchievementId,
    type BestiaryEntry,
    type Pet,
} from '@shared/core';

import DashboardPanel from '@components/common/dashboard-panel';
import SessionGate from '@components/common/session-gate';
import MarriageWitness, { useSpouses } from '@components/pet/marriage-witness';
import PetArt from '@components/pet/pet-art';
import Icon, {
    BattleIcon,
    EggIcon,
    LevelUpIcon,
    MedalIcon,
    PawIcon,
    RingIcon,
    ScrollIcon,
    SpellbookIcon,
    TrophyIcon,
} from '@components/ui/icon';
import NeonButton from '@components/ui/neon-button';
import Pager from '@components/ui/pager';
import TabSwitch from '@components/ui/tab-switch';
import { HOME_PATH } from '@constants/routes';
import { SKILL_ICONS } from '@constants/skillIcons';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { usePageFit } from '@hooks/usePageFit';
import styles from './index.module.css';

const TITLE = "Trainer's Lodge";

/** As many of the Ledger's stones as its own page reads, so the two share one request. */
const LEDGER_READ = 24;

const TABS = [
    { id: 'card', label: 'Card' },
    { id: 'bestiary', label: 'Bestiary' },
    { id: 'achievements', label: 'Achievements' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const MEDALS: Record<AchievementId, IconType> = {
    'first-win': TrophyIcon,
    'ten-wins': BattleIcon,
    'first-hatch': EggIcon,
    wedding: RingIcon,
    'level-ten': LevelUpIcon,
    'ten-stones': ScrollIcon,
    'five-entries': SpellbookIcon,
};

/** Achievements this browser has already shown as earned, so only new ones get a ribbon. */
const SEEN_KEY = 'cp.lodge.seen';

const readSeen = (): Set<string> => {
    try {
        const raw = localStorage.getItem(SEEN_KEY);
        return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
        return new Set();
    }
};

const writeSeen = (ids: readonly string[]) => {
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
    } catch {
        // A private window or blocked storage: the ribbon shows again next visit, nothing worse.
    }
};

/** The player's pet to show off: the highest level, then the rarest. */
const championOf = (pets: readonly Pet[]): Pet | null =>
    pets.reduce<Pet | null>((best, pet) => {
        if (!best) return pet;
        if (pet.level !== best.level) return pet.level > best.level ? pet : best;
        return pet.rarity > best.rarity ? pet : best;
    }, null);

/** One of the card's rows: its icon and name, and its value at the row's end. */
const Stat: React.FC<{ icon: IconType; label: string; value: React.ReactNode }> = ({ icon, label, value }) => (
    <div className={styles.stat}>
        <dt>
            <Icon as={icon} glow="none" />
            {label}
        </dt>
        <dd>{value}</dd>
    </div>
);

/** How many of the bestiary's entries the glimpse beside the card shows. */
const GLIMPSE_CELLS = 9;

/**
 * Beside the card, as the Lodge's mockup sets them: a glimpse of the bestiary, the entries found
 * first, and of the medals, the earned ones first. Each is a key to its own tab.
 */
const Glimpses: React.FC<{
    rows: BestiaryEntry[][];
    owned: number;
    achievements: Achievement[];
    seen: Set<string>;
    onOpen: (tab: Tab) => void;
}> = ({ rows, owned, achievements, seen, onOpen }) => {
    const entries = rows.flat();
    const cells = [...entries.filter((e) => e.best), ...entries.filter((e) => !e.best)].slice(0, GLIMPSE_CELLS);
    const medals = [...achievements.filter((a) => a.earned), ...achievements.filter((a) => !a.earned)].slice(0, 3);
    const earned = achievements.filter((a) => a.earned).length;
    return (
        <div className={styles.glimpses}>
            <button
                type="button"
                className={styles.glimpse}
                onClick={() => onOpen('bestiary')}
                aria-label={`Open the bestiary: ${owned} of ${BESTIARY_SIZE} found`}
            >
                <span className={styles.glimpseTitle} aria-hidden>
                    Bestiary <small>{`${owned} / ${BESTIARY_SIZE}`}</small>
                </span>
                <span className={styles.glimpseGrid} aria-hidden>
                    {cells.map((entry) => (
                        <span
                            key={`${entry.kind}-${entry.skill}`}
                            className={clsx(styles.glimpseCell, entry.best && styles.owned)}
                            style={
                                entry.best
                                    ? ({ '--rc': getRarityColor(entry.best.rarity, entry.best.chain) } as React.CSSProperties)
                                    : undefined
                            }
                        >
                            {entry.best ? (
                                <PetArt pet={entry.best} fill />
                            ) : (
                                <span className={styles.silhouette}>{getPetAvatar(BigInt(entry.kind))}</span>
                            )}
                        </span>
                    ))}
                </span>
            </button>
            <button
                type="button"
                className={styles.badges}
                onClick={() => onOpen('achievements')}
                aria-label={`Open the achievements: ${earned} of ${achievements.length} earned`}
            >
                {medals.map((a) => (
                    <span key={a.id} className={clsx(styles.badge, a.earned && styles.badgeEarned)} aria-hidden>
                        <Icon as={MEDALS[a.id]} glow="none" noGap />
                        {a.earned && !seen.has(a.id) && <span className={styles.badgeNew}>New</span>}
                    </span>
                ))}
            </button>
        </div>
    );
};

/** The bestiary's grid, six kinds by eight skills, and a line about the chosen entry. */
const BestiaryGrid: React.FC<{ rows: BestiaryEntry[][] }> = ({ rows }) => {
    const [chosen, setChosen] = useState<BestiaryEntry | null>(null);
    const kindName = (entry: BestiaryEntry) => BESTIARY_KINDS[entry.kind];
    const skillName = (entry: BestiaryEntry) => BESTIARY_SKILLS[entry.skill];

    return (
        <div className={styles.bestiary}>
            {/* Toggle keys whose names say the kind and skill, so the headers are decoration. */}
            <div className={styles.grid} role="group" aria-label="Bestiary: six kinds by eight skills">
                <span aria-hidden />
                {BESTIARY_SKILLS.map((skill) => (
                    <span key={skill} className={styles.skillHead} title={skill} aria-hidden>
                        <Icon as={SKILL_ICONS[skill]} glow="none" noGap />
                    </span>
                ))}
                {rows.map((row, kind) => (
                    <React.Fragment key={BESTIARY_KINDS[kind]}>
                        <span className={styles.kindHead} title={BESTIARY_KINDS[kind]} aria-hidden>
                            <span>{getPetAvatar(BigInt(kind))}</span>
                            <span className={styles.kindName}>{BESTIARY_KINDS[kind]}</span>
                        </span>
                        {row.map((entry) => (
                            <button
                                key={`${entry.kind}-${entry.skill}`}
                                type="button"
                                className={clsx(
                                    styles.cell,
                                    entry.best && styles.owned,
                                    chosen === entry && styles.chosen,
                                )}
                                style={
                                    entry.best
                                        ? ({ '--rc': getRarityColor(entry.best.rarity, entry.best.chain) } as React.CSSProperties)
                                        : undefined
                                }
                                aria-pressed={chosen === entry}
                                aria-label={`${kindName(entry)}, ${skillName(entry)}: ${
                                    entry.best ? `${entry.best.name}, level ${entry.best.level}` : 'not found yet'
                                }`}
                                onClick={() => setChosen(chosen === entry ? null : entry)}
                            >
                                {entry.best ? (
                                    <PetArt pet={entry.best} fill />
                                ) : (
                                    <span className={styles.silhouette} aria-hidden>
                                        {getPetAvatar(BigInt(entry.kind))}
                                    </span>
                                )}
                            </button>
                        ))}
                    </React.Fragment>
                ))}
            </div>
            <p className={styles.entryNote} role="status">
                {chosen
                    ? chosen.best
                        ? `${kindName(chosen)} with the ${skillName(chosen)} skill: your best is ${chosen.best.name}, level ${chosen.best.level}.`
                        : `${kindName(chosen)} with the ${skillName(chosen)} skill: not found yet. A pet's kind comes from its DNA and its skill from its species, so hatching new pets fills the book.`
                    : 'Tap an entry. Some older pets and Solana pets have no recorded skill, so they light up their element only.'}
            </p>
        </div>
    );
};

/** `unavailable`: its source failed to answer, so its progress will not arrive this visit. */
const Medal: React.FC<{ achievement: Achievement; fresh: boolean; unavailable?: boolean }> = ({
    achievement,
    fresh,
    unavailable = false,
}) => {
    const { title, text, source, goal, progress, earned } = achievement;
    const shown = progress ?? 0;
    return (
        <article className={clsx(styles.medal, earned && styles.earned)}>
            {fresh && <span className={styles.ribbon}>New</span>}
            <span className={styles.medalIcon} aria-hidden>
                <Icon as={MEDALS[achievement.id]} glow="none" noGap />
            </span>
            <h3 className={styles.medalTitle}>{title}</h3>
            <p className={styles.medalText}>{text}</p>
            <span
                className={styles.track}
                role="progressbar"
                aria-label={`${title} progress`}
                aria-valuemin={0}
                aria-valuemax={goal}
                aria-valuenow={shown}
            >
                <span className={styles.fill} style={{ width: `${(shown / goal) * 100}%` }} />
            </span>
            <p className={styles.medalFoot}>
                <span>
                    {earned
                        ? 'Earned'
                        : progress !== null
                          ? `${shown} / ${goal}`
                          : unavailable
                            ? 'Unavailable'
                            : 'Checking…'}
                </span>
                <span>{source}</span>
            </p>
        </article>
    );
};

/**
 * The achievements, a page at a time. Its own component so the page-fit hook mounts with the
 * list it measures: the list appears when its tab opens, not when its data changes.
 */
const MedalBoard: React.FC<{ achievements: Achievement[]; seen: Set<string>; ledgerFailed: boolean }> = ({
    achievements,
    seen,
    ledgerFailed,
}) => {
    const medals = useRef<HTMLUListElement>(null);
    const paged = usePageFit(medals, achievements);
    return (
        <>
            <ul ref={medals} className={styles.medals}>
                {paged.visible.map((a) => (
                    <li key={a.id}>
                        <Medal
                            achievement={a}
                            fresh={a.earned && !seen.has(a.id)}
                            unavailable={a.id === 'ten-stones' && ledgerFailed}
                        />
                    </li>
                ))}
            </ul>
            <Pager page={paged.page} pages={paged.pages} onChange={paged.setPage} label="achievements" />
        </>
    );
};

/**
 * `/trainer`: the Trainer's Lodge (docs/plan-moonlit-isle.md, "Progression"). The trainer's
 * card, a bestiary of every kind and skill, and achievements, all computed in the browser
 * from the player's pets, the Ledger and their marriages (`@shared/core` progression rules).
 * Nothing here is stored or invented, so it reads the same on any device.
 */
const Lodge: React.FC = () => {
    const navigate = useIsleNavigate();
    const back = () => navigate(HOME_PATH);
    const { isConnected, walletAddress, activeKind } = useChainCapabilities();
    const { pets, isLoading, progressSettled, error: petsError, refetch: refetchPets } = usePetList();
    const { rank, isError: rankFailed } = usePlayerRank(activeKind);
    const stones = useLedgerStones(isConnected ? walletAddress : null, LEDGER_READ);
    const [tab, setTab] = useState<Tab>('card');

    // Each pet's marriage, as its witness reports it.
    const { spouses, onRead: onMarriageRead } = useSpouses();
    const married = pets.some((pet) => spouses[pet.id])
        ? true
        : pets.every((pet) => pet.id in spouses)
          ? false
          : null;

    const ledgerBattles = stones.data ? stones.data.length : null;
    const bestiary = useMemo(() => bestiaryOf(pets), [pets]);
    const achievements = useMemo(
        () => achievementsOf({ pets, ledgerBattles, married }),
        [pets, ledgerBattles, married],
    );
    const earned = achievements.filter((a) => a.earned);
    const totals = trainerTotals(pets);
    const champion = championOf(pets);

    // The ribbons: what this browser had not seen earned when the Lodge opened. Remembered
    // once the achievements tab has shown them.
    const [seen] = useState(readSeen);
    useEffect(() => {
        if (tab === 'achievements' && earned.length > 0) writeSeen(earned.map((a) => a.id));
    }, [tab, earned]);
    const fresh = earned.filter((a) => !seen.has(a.id)).length;


    const tabs = TABS.map((t) => (t.id === 'achievements' && fresh > 0 ? { ...t, label: `Achievements · ${fresh} new` } : t));

    // The record (wins, losses, levels) is the backend's, read only when signed in: signed out, the
    // card showed the chain's figures, frozen since battles left the chain, as if they were the
    // player's. Until the record has arrived its figures wait rather than show those.
    const figuresReady = !isLoading && progressSettled;
    const figure = (value: number) => (figuresReady ? value : '…');

    return (
        <SessionGate
            title={TITLE}
            back={back}
            connectPrompt="Connect your wallet to open your trainer card."
            signInPrompt="Sign in to open your trainer card and your record."
        >
        <DashboardPanel title={TITLE} back={back}>
            {pets.map((pet) => (
                <MarriageWitness key={pet.id} pet={pet} onRead={onMarriageRead} />
            ))}
            <TabSwitch options={tabs} value={tab} onChange={setTab} label="Lodge" tone="amber" />

            {tab === 'card' && (
                <div className={styles.cardTab}>
                    <section className={styles.card} aria-label="Your trainer card">
                        <header className={styles.cardHead}>
                            <span className={styles.rankSeal} aria-hidden>
                                {rank ? `#${rank.rank}` : <Icon as={TrophyIcon} glow="none" noGap />}
                            </span>
                            <span className={styles.who}>
                                <b>{walletAddress ? `Trainer ${shortAddress(walletAddress)}` : 'Trainer'}</b>
                                <small>
                                    {rank
                                        ? `Rank #${rank.rank} on the player board`
                                        : rankFailed
                                          ? 'Rank unavailable just now'
                                          : 'Unranked · fight once to join the board'}
                                </small>
                            </span>
                        </header>
                        {petsError && pets.length === 0 && (
                            <p className={styles.loadFailed} role="alert">
                                Your pets could not be found just now.{' '}
                                <NeonButton tone="ghost" size="sm" onClick={() => void refetchPets()}>
                                    Try again
                                </NeonButton>
                            </p>
                        )}
                        <dl className={styles.stats}>
                            <Stat icon={TrophyIcon} label="Wins" value={figure(totals.wins)} />
                            <Stat icon={BattleIcon} label="Losses" value={figure(totals.losses)} />
                            <Stat icon={PawIcon} label="Pets" value={isLoading ? '…' : pets.length} />
                            <Stat
                                icon={ScrollIcon}
                                label="On the Ledger"
                                value={
                                    stones.isError
                                        ? '—'
                                        : ledgerBattles === null
                                          ? '…'
                                          : ledgerBattles === LEDGER_READ
                                            ? `${LEDGER_READ}+`
                                            : ledgerBattles
                                }
                            />
                            <Stat icon={SpellbookIcon} label="Bestiary" value={`${bestiary.owned} / ${BESTIARY_SIZE}`} />
                            <Stat
                                icon={MedalIcon}
                                label="Achievements"
                                value={`${earned.length} / ${achievements.length}`}
                            />
                        </dl>
                        {champion && (
                            <div className={styles.champion}>
                                <span
                                    className={styles.championArt}
                                    style={{ '--rc': getRarityColor(champion.rarity, champion.chain) } as React.CSSProperties}
                                >
                                    <PetArt pet={champion} fill />
                                </span>
                                <span>
                                    <small className={styles.championLabel}>Your champion</small>
                                    <b>{champion.name}</b>
                                    <small>
                                        Lv {champion.level} · {petKindName(champion)}
                                    </small>
                                </span>
                            </div>
                        )}
                    </section>
                    <Glimpses
                        rows={bestiary.rows}
                        owned={bestiary.owned}
                        achievements={achievements}
                        seen={seen}
                        onOpen={setTab}
                    />
                </div>
            )}

            {tab === 'bestiary' && <BestiaryGrid rows={bestiary.rows} />}

            {tab === 'achievements' && (
                <MedalBoard achievements={achievements} seen={seen} ledgerFailed={stones.isError} />
            )}
        </DashboardPanel>
        </SessionGate>
    );
};

export default Lodge;
