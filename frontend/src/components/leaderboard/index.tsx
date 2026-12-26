import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
    getRarityColor,
    sameAccount,
    servedSpeciesId,
    shortAddress,
    useChainCapabilities,
    useLeaderboard,
    usePlayerLeaderboard,
} from '@shared/core';

import DashboardPanel from '@components/common/dashboard-panel';
import SessionGate from '@components/common/session-gate';
import PetArt, { type ArtPet } from '@components/pet/pet-art';
import Icon, { PersonIcon, TrophyIcon } from '@components/ui/icon';
import TabSwitch from '@components/ui/tab-switch';
import { friendlyError } from '@components/ui/toast/friendly-error';
import { HOME_PATH } from '@constants/routes';
import { Tones } from '@constants/tones';
import SeasonLeagues from './season-leagues';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

/** Which ranking is showing. Pets is the default: it is the one with a pet in it. */
type Board = 'pets' | 'players' | 'leagues';

const BOARD_TABS = [
    { id: 'pets', label: 'Pets' },
    { id: 'players', label: 'Players' },
    // A preview of a planned mode, on a tab of its own so the board keeps the window's height.
    { id: 'leagues', label: 'Leagues' },
] as const satisfies readonly { id: Board; label: string }[];

/** A row's and the podium's heights, in pixels, where the stylesheet does not say (a test). */
const ROW_FALLBACK = 50;
const PODIUM_FALLBACK = 200;
/** The pager under the rows, and the board's own padding above and below them. */
const PAGER_SPACE = 52;
const BOARD_PADDING = 26;

/**
 * How many rows fit the board without it scrolling, asked of the server as the page size.
 *
 * Measured off the area the board stands in, which is there from the first render, rather
 * than off the board, which only appears once a page has loaded: measuring that would wait
 * for a page fetched at the wrong size. A row's height and the podium's are set on that area
 * by the stylesheet (`--row-h`, `--podium-h`) for each window, so they are known before either
 * is drawn. The first page also holds the podium of three, so where it stands over the rows the
 * count is the smaller of what fits a plain page and what fits under the podium; the same size
 * then serves every page and no page overflows. A podium height of 0 means it stands beside the
 * rows instead: the first page then holds the podium and a column of rows beside it, and the
 * pages after it two columns of rows.
 *
 * `undefined` until measured, so nothing is fetched at a size about to change; `null` where
 * the browser cannot measure, which falls back to the server's own page size.
 */
const useRowsThatFit = (area: React.RefObject<HTMLDivElement | null>) => {
    const [rows, setRows] = useState<number | null | undefined>(undefined);
    useLayoutEffect(() => {
        const box = area.current;
        if (!box) return undefined;
        if (typeof ResizeObserver === 'undefined') {
            setRows(null);
            return undefined;
        }
        const measure = () => {
            const style = getComputedStyle(box);
            const height = box.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
            if (height <= 0) return;
            const length = (name: string, fallback: number) => {
                const value = parseFloat(style.getPropertyValue(name));
                return Number.isNaN(value) ? fallback : value;
            };
            const gap = 8;
            const row = length('--row-h', ROW_FALLBACK);
            const podium = length('--podium-h', PODIUM_FALLBACK);
            const usable = height - PAGER_SPACE - BOARD_PADDING;
            const plain = Math.floor((usable + gap) / (row + gap));
            // Over the rows, the podium takes their height. Beside them, the first page's rows
            // have the whole height next to it, and the later pages, with no podium, stand their
            // rows in two columns.
            const fits =
                podium > 0
                    ? Math.min(plain, 3 + Math.floor((usable - podium - 18 + gap) / (row + gap)))
                    : Math.min(plain + 3, 2 * plain);
            setRows(Math.max(4, fits));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(box);
        return () => observer.disconnect();
    }, [area]);
    return rows;
};

/** Win rate as a percentage, or null when the row has no battles to divide by. */
function winRate(wins: number, losses: number): number | null {
    const fought = wins + losses;
    return fought === 0 ? null : Math.round((wins / fought) * 100);
}

/** Metal for each of the top three, and nothing below. Drives `--medal` on the card. */
const MEDALS = ['gold', 'silver', 'bronze'] as const;

/** How many places get a card rather than a row. */
const PODIUM_PLACES = MEDALS.length;

/** What one row shows, whichever board produced it. */
type Standing = {
    key: string;
    rank: number;
    /** The pet, or null on the player board, where a player is drawn as a figure. */
    pet: ArtPet | null;
    title: string;
    sub: string;
    /** Tints the podium card behind the pet; null on the player board. */
    accent: string | null;
    winCount: number;
    lossCount: number;
    isYou: boolean;
};

/** The face a row shows: the pet's, or a player's figure. */
const Face: React.FC<{ pet: ArtPet | null }> = ({ pet }) =>
    pet ? <PetArt pet={pet} /> : <Icon as={PersonIcon} glow="none" noGap />;

/**
 * A place on the podium, as the Hall's mockup stands the top three: the pet whole and crowned
 * on a block of its place's metal, cheering if it won the lot and happy if it placed, with a
 * medal hung on the block's face over its name and record.
 *
 * The pet is the hero here rather than a small face in a row. It is the most distinctive thing
 * the product owns and the leaderboard is where being looked at is the whole point; everywhere
 * else it is an identifier, here it is a trophy. The glow at its feet is its rarity colour, so a
 * place says something about the pet and not only about its position.
 */
const PodiumCard: React.FC<{ standing: Standing; place: number }> = ({ standing, place }) => {
    const rate = winRate(standing.winCount, standing.lossCount);
    return (
        <article
            className={clsx(
                styles.podiumCard,
                styles[MEDALS[place] as 'gold' | 'silver' | 'bronze'],
                place === 0 && styles.isLeader,
                standing.isYou && styles.isYou,
            )}
            style={standing.accent ? ({ '--accent': standing.accent } as React.CSSProperties) : undefined}
        >
            <span className={styles.podiumStand} aria-hidden>
                <span className={styles.podiumArt}>
                    <span className={styles.crown} />
                    {standing.pet ? (
                        <PetArt pet={standing.pet} whole pose={place === 0 ? 'victory' : 'happy'} />
                    ) : (
                        <Icon as={PersonIcon} glow="none" noGap />
                    )}
                </span>
            </span>
            <div className={styles.podiumBlock}>
                <span className={styles.podiumRank}>{standing.rank}</span>
                <h3 className={styles.podiumName}>{standing.title}</h3>
                <p className={styles.podiumSub}>{standing.sub}</p>
                <p className={styles.podiumRecord}>
                    <span className={styles.wins}>{standing.winCount}W</span>
                    <span className={styles.dash} aria-hidden>
                        ·
                    </span>
                    <span className={styles.losses}>{standing.lossCount}L</span>
                </p>
                <p className={styles.podiumRate}>{rate == null ? 'no record' : `${rate}% win rate`}</p>
            </div>
        </article>
    );
};

/**
 * One line of the ledger, below the podium: a strip of parchment with the rank on a wooden tab
 * at its left end, as the Hall's mockup hangs them.
 *
 * The rank leads at display size because the rank is what the reader came for; the row text is
 * deliberately quieter than it. The win rate is also drawn as a bar at the row's end: a column
 * of percentages has to be read one at a time, where a column of bars shows the shape of the
 * board at a glance.
 */
const Row: React.FC<{ standing: Standing }> = ({ standing }) => {
    const rate = winRate(standing.winCount, standing.lossCount);
    return (
        <li className={clsx(styles.row, standing.isYou && styles.isYou)}>
            <span className={styles.rank}>{standing.rank}</span>
            <span className={styles.avatar} aria-hidden>
                <Face pet={standing.pet} />
            </span>
            <span className={styles.name}>
                {standing.title}
                <span className={styles.sub}>{standing.sub}</span>
            </span>
            <span className={styles.record}>
                <span className={styles.wins}>{standing.winCount}W</span>
                <span className={styles.losses}>{standing.lossCount}L</span>
            </span>
            <span className={styles.rate}>{rate == null ? '—' : `${rate}%`}</span>
            {/* Presentational: the same number is written beside it for anyone who cannot
                see the bar. */}
            <span className={styles.meter} aria-hidden>
                <span className={styles.meterFill} style={{ width: `${rate ?? 0}%` }} />
            </span>
        </li>
    );
};

/**
 * Page numbers to render, with `null` standing for a gap.
 *
 * The ends and the current page's neighbours, so the strip stays a fixed width however
 * long the board grows: page 1 and the last page are always reachable in one press, which
 * is what people actually jump to.
 */
function pageSlots(page: number, lastPage: number): (number | null)[] {
    if (lastPage <= 6) return Array.from({ length: lastPage + 1 }, (_, index) => index);

    const wanted = [0, lastPage, page - 1, page, page + 1];
    const shown = [...new Set(wanted)].filter((n) => n >= 0 && n <= lastPage).sort((a, b) => a - b);

    return shown.flatMap((n, index) => {
        const previous = shown[index - 1];
        if (previous === undefined || n - previous === 1) return [n];
        // A gap of exactly one is written out rather than elided: an ellipsis costs the
        // same space as the single number it would hide.
        return n - previous === 2 ? [n - 1, n] : [null, n];
    });
}

/**
 * The range summary and page controls.
 *
 * The summary shows even on a single page. Hiding the whole thing when everything fits —
 * which is what this did — leaves a reader unable to tell a short board from a truncated
 * one, and makes the feature look absent right up until the day it matters.
 */
const Pager: React.FC<{
    page: number;
    lastPage: number;
    pageSize: number;
    total: number;
    onGo: (page: number) => void;
}> = ({ page, lastPage, pageSize, total, onGo }) => {
    const first = page * pageSize + 1;
    const last = Math.min(total, (page + 1) * pageSize);

    return (
        <div className={styles.pager}>
            <span className={styles.pageLabel}>
                {first}–{last} of {total}
            </span>

            {lastPage > 0 && (
                <nav className={styles.pageNav} aria-label="Leaderboard pages">
                    <button
                        type="button"
                        onClick={() => onGo(page - 1)}
                        disabled={page === 0}
                        aria-label="Previous page"
                    >
                        <span aria-hidden>←</span>
                    </button>
                    {pageSlots(page, lastPage).map((slot, index) =>
                        slot === null ? (
                            <span key={`gap-${index}`} className={styles.pageGap} aria-hidden>
                                …
                            </span>
                        ) : (
                            <button
                                key={slot}
                                type="button"
                                className={slot === page ? styles.isCurrent : undefined}
                                aria-current={slot === page ? 'page' : undefined}
                                aria-label={`Page ${slot + 1}`}
                                onClick={() => onGo(slot)}
                            >
                                {slot + 1}
                            </button>
                        ),
                    )}
                    <button
                        type="button"
                        onClick={() => onGo(page + 1)}
                        disabled={page >= lastPage}
                        aria-label="Next page"
                    >
                        <span aria-hidden>→</span>
                    </button>
                </nav>
            )}
        </div>
    );
};

/**
 * Leaderboard view: pets ranked by battle record, and their owners ranked by the same
 * record summed.
 *
 * A read-only page rather than an interaction panel — nothing here selects a pet or
 * signs anything, so it composes `DashboardPanel` directly instead of going through
 * `InteractionStandalone`.
 *
 * Ranking is entirely the backend's. It ranks over the merged record
 * (`pet_battle_progress` above the frozen `pet_roster` counters) inside the query that
 * orders the rows, so this renders the page it is given and never re-sorts: a
 * client-side sort could only reorder rows the server already picked, which would
 * quietly disagree with `rank`.
 */
const Leaderboard: React.FC = () => {
    const navigate = useIsleNavigate();
    const { activeKind, walletAddress } = useChainCapabilities();
    const [board, setBoard] = useState<Board>('pets');
    const [page, setPage] = useState(0);
    const [term, setTerm] = useState('');
    const boardRef = useRef<HTMLDivElement>(null);
    const fit = useRowsThatFit(boardRef);
    const pageSize = fit ?? undefined;

    // 300 ms, matching `useSearchPets`: a round trip per keystroke against a ranked query
    // is a lot of work to throw away, and the board is not a typeahead.
    const [search, setSearch] = useState('');
    useEffect(() => {
        const id = setTimeout(() => setSearch(term.trim()), 300);
        return () => clearTimeout(id);
    }, [term]);

    // A term that narrows the board also renumbers which page anything is on, so the
    // reader has to be put back at the first one or a search can land on an empty page.
    useEffect(() => setPage(0), [search]);

    // A new page size renumbers every page, so the reader goes back to the first.
    useEffect(() => setPage(0), [pageSize]);

    const measured = fit !== undefined;
    const pets = useLeaderboard({ chain: activeKind, page, search, pageSize, enabled: measured && board === 'pets' });
    const players = usePlayerLeaderboard({
        chain: activeKind,
        page,
        search,
        pageSize,
        enabled: measured && board === 'players',
    });

    const active = board === 'pets' ? pets : players;
    const goBack = () => navigate(HOME_PATH);
    const heading = (
        <>
            <Icon as={TrophyIcon} tone={Tones.Amber} />
            Hall of Champions
        </>
    );

    // `sameAccount` normalizes by address shape, so this needs no chain branch and cannot
    // merge two Solana pubkeys that differ only in case.
    const isYou = (owner: string) => sameAccount(owner, walletAddress ?? '');

    const showBoard = (next: Board) => {
        setBoard(next);
        // Only the page resets. Page 3 of the pet board says nothing about where a player
        // sits, and the two boards are different lengths. The search term carries over on
        // purpose now that both boards match a name *or* an address: looking a pet up and
        // then switching boards is how you find out who owns it.
        setPage(0);
    };

    const lastPage = Math.max(0, Math.ceil(active.total / active.pageSize) - 1);

    /** Both boards flattened to the same shape, so the podium and ledger take either. */
    const standings: Standing[] = useMemo(
        () =>
            board === 'pets'
                ? pets.entries.map((entry) => ({
                      key: entry.id,
                      rank: entry.rank,
                      pet: {
                          id: entry.id,
                          chain: entry.chain,
                          assetKey: entry.asset || undefined,
                          dna: BigInt(entry.dna),
                          // A 3.0 EVM pet's animal is its species id; without it the DNA would
                          // draw a different animal on the podium and the rows.
                          speciesId: servedSpeciesId(entry.chain, entry.speciesId),
                          name: entry.name,
                      },
                      title: entry.name,
                      sub: `Lv ${entry.level}`,
                      accent: getRarityColor(entry.rarity, entry.chain),
                      winCount: entry.winCount,
                      lossCount: entry.lossCount,
                      isYou: isYou(entry.owner),
                  }))
                : players.entries.map((entry) => ({
                      key: entry.owner,
                      rank: entry.rank,
                      pet: null,
                      title: shortAddress(entry.owner),
                      sub: `${entry.petCount} pet${entry.petCount === 1 ? '' : 's'}`,
                      accent: null,
                      winCount: entry.winCount,
                      lossCount: entry.lossCount,
                      isYou: isYou(entry.owner),
                  })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [board, pets.entries, players.entries, walletAddress],
    );

    // Decided by the rank itself, not by which page is showing: a medal belongs to third
    // place, so page 2 grows no podium and a search that turns up the leader still shows
    // it as the leader. Ranks are absolute for exactly this reason.
    const podium = standings.filter((standing) => standing.rank <= PODIUM_PLACES);
    const ledger = standings.filter((standing) => standing.rank > PODIUM_PLACES);

    return (
        <SessionGate
            title={heading}
            connectPrompt="Connect your wallet to see the rankings"
            signInPrompt="Sign in to see the rankings"
            back={goBack}
        >
            <DashboardPanel
                className={styles.page}
                title={heading}
                description="Ranked by wins, then by fewest losses"
                back={goBack}
            >
                {/* The board's tabs and its search share one row: the rows under them are what
                    the window's height is for. */}
                <div className={styles.toolbar}>
                    <TabSwitch options={BOARD_TABS} value={board} onChange={showBoard} label="Leaderboard type" tone="amber" />
                    {board !== 'leagues' && (
                        <div className={styles.search}>
                            <input
                                type="search"
                                value={term}
                                onChange={(event) => setTerm(event.target.value)}
                                placeholder="Search by pet name or wallet address"
                                aria-label="Search by pet name or wallet address"
                            />
                        </div>
                    )}
                </div>

                {board === 'leagues' ? (
                    <SeasonLeagues />
                ) : (
                    <>
                        <div ref={boardRef} className={styles.boardArea}>
                            {active.error ? (
                                <p className={styles.error}>
                                    {friendlyError(active.error, 'The board could not be read. Try again in a moment.').message}
                                </p>
                            ) : active.isLoading ? (
                                <div className="loading-container">
                                    <div className="loading-spinner" />
                                </div>
                            ) : active.total === 0 ? (
                                <p className={styles.empty}>
                                    {search
                                        ? `Nothing on the board matches "${search}".`
                                        : 'No battles on record yet. Fight once and the board fills up.'}
                                </p>
                            ) : (
                                <div className={styles.board}>
                                    {podium.length > 0 && (
                                        <section className={styles.podium} aria-label="Top three">
                                            {podium.map((standing) => (
                                                <PodiumCard
                                                    key={standing.key}
                                                    standing={standing}
                                                    place={standing.rank - 1}
                                                />
                                            ))}
                                        </section>
                                    )}

                                    <ol className={styles.list}>
                                        {ledger.map((standing) => (
                                            <Row key={standing.key} standing={standing} />
                                        ))}
                                    </ol>

                                    <Pager
                                        page={page}
                                        lastPage={lastPage}
                                        pageSize={active.pageSize}
                                        total={active.total}
                                        onGo={setPage}
                                    />
                                </div>
                            )}
                        </div>
                    </>
                )}
            </DashboardPanel>
        </SessionGate>
    );
};

export default Leaderboard;
