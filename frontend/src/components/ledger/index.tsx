import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import clsx from 'clsx';
import {
    getRarityColor,
    useAuth,
    useChainCapabilities,
    useLedgerStone,
    useLedgerStones,
    usePetList,
    usePetSpecies,
    useSpousePet,
    type LedgerStonePet,
    type LedgerStoneSummary,
    type PetChain,
} from '@shared/core';

import { AuthActionButton } from '@components/common';
import DashboardPanel from '@components/common/dashboard-panel';
import GateScene from '@components/game/gate-scene';
import { LedgerTablet, StandingStone } from '@components/game/ledger-stone';
import WalletGate from '@components/common/wallet-gate';
import PetArt from '@components/pet/pet-art';
import NeonButton from '@components/ui/neon-button';
import Pager from '@components/ui/pager';
import RoundKey from '@components/ui/round-key';
import { HOME_PATH } from '@constants/routes';
import { usePageFit } from '@hooks/usePageFit';
import LedgerReplay from './replay';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

/** The newest this many. The public corpus keeps every stone for anyone who wants the rest. */
const SHOWN = 24;

const TITLE = 'Ledger Stones';

const roundsText = (rounds: number) => `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;

/**
 * A pet's face, set into the stone in a round window ringed in its rarity colour: its pose sheet's
 * portrait, filling the window. Receipts carry no names and no species: the species comes from the
 * roster (`usePetSpecies`, a public read, since the Ledger is read signed out), as a 3.0 pet's
 * animal is its species id, and until it arrives the picture is the pet's own, not a guess.
 */
const Face: React.FC<{ pet: LedgerStonePet; chain: PetChain; name: string; speciesId?: number }> = ({ pet, chain, name, speciesId }) => (
    <span className={styles.face} style={{ '--rc': getRarityColor(pet.rarity, chain) } as React.CSSProperties}>
        <PetArt pet={{ id: pet.petId, chain, dna: BigInt(pet.dna), name, speciesId }} fill />
    </span>
);

/** The window width from which the chosen stone stands beside the grid rather than over it. */
const WIDE = '(min-width: 1000px)';

const watchWidth = (change: () => void) => {
    const query = globalThis.matchMedia?.(WIDE);
    query?.addEventListener('change', change);
    return () => query?.removeEventListener('change', change);
};

/** Whether the window has room to stand the chosen stone beside the grid. */
const useWide = () => useSyncExternalStore(watchWidth, () => globalThis.matchMedia?.(WIDE).matches ?? false);

/** The server refused the read for want of a session, which signing in answers. */
const needsSignIn = (error: unknown) =>
    (error as { response?: { status?: number } } | null)?.response?.status === 401;

/**
 * Who fought on a stone. A duel names both pets: the player's own from their collection, the
 * rival's from the backend once signed in (the lookup is JWT-gated), and its id until then.
 */
const useVersus = (stone: LedgerStoneSummary, names: ReadonlyMap<string, string>) => {
    const { isAuthenticated } = useAuth();
    const duel = stone.kind === 'duel';
    const rival = stone.theirs[0];
    // Despite its name, useSpousePet is the plain pet-by-id lookup, cached per pet.
    const { name: rivalLookup } = useSpousePet(stone.chain, rival?.petId ?? '', {
        skip: !duel || !isAuthenticated,
    });
    const mineName = duel ? (names.get(stone.mine[0]?.petId ?? '') ?? `Pet #${stone.mine[0]?.petId}`) : 'Your squad';
    const rivalName = duel ? (rivalLookup ?? `Pet #${rival?.petId}`) : 'Their squad';
    return `${mineName} vs ${rivalName}`;
};

const kindText = (stone: LedgerStoneSummary) => (stone.kind === 'duel' ? 'Duel' : 'Team 3v3');

/**
 * One battle's stone in the grid, as the mockup stands them on the grass: its number, whether it
 * was won, the faces of the pets that fought (a duel's two side by side, a team battle's three a
 * side in two rows, yours on top), and the kind of fight on its plinth. The whole stone is the
 * key that opens it.
 */
const StoneCard: React.FC<{
    stone: LedgerStoneSummary;
    names: ReadonlyMap<string, string>;
    species: ReadonlyMap<string, number>;
    chosen: boolean;
    onOpen: () => void;
}> = ({ stone, names, species, chosen, onOpen }) => {
    const versus = useVersus(stone, names);
    const when = new Date(stone.createdAt * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const side = (pets: LedgerStonePet[], own: boolean) => (
        <span className={styles.side}>
            {pets.map((pet) => (
                <Face
                    key={pet.petId}
                    pet={pet}
                    chain={stone.chain}
                    name={own ? (names.get(pet.petId) ?? '') : ''}
                    speciesId={species.get(pet.petId)}
                />
            ))}
        </span>
    );

    return (
        <button
            type="button"
            className={clsx(styles.stone, stone.won ? styles.won : styles.lost, chosen && styles.chosenStone)}
            onClick={() => onOpen()}
            aria-current={chosen || undefined}
            aria-label={`Read stone #${stone.sequence.toLocaleString()}: ${versus}, ${stone.won ? 'won' : 'lost'}`}
        >
            <span className={styles.number}>#{stone.sequence.toLocaleString()}</span>
            <span className={styles.result}>{stone.won ? 'Won' : 'Lost'}</span>
            <span className={clsx(styles.faces, stone.kind === 'team' && styles.teamFaces)} aria-hidden>
                {side(stone.mine, true)}
                {side(stone.theirs, false)}
            </span>
            <span className={styles.plinth}>
                {kindText(stone)} · {when}
            </span>
        </button>
    );
};

/**
 * The stone that is open: fetched again and checked in the browser (`useLedgerStone`), then
 * carved from that checked receipt, never from the list's unchecked summary. On a wide window it
 * stands beside the grid and says in place while it is checked or if it cannot be fetched; on a
 * narrower one it opens over the page, with a pill above the dock while it is checked.
 */
const OpenStone: React.FC<{
    stone: LedgerStoneSummary;
    names: ReadonlyMap<string, string>;
    wide: boolean;
    onClose: () => void;
    onWatch: () => void;
}> = ({ stone, names, wide, onClose, onWatch }) => {
    const reading = useLedgerStone(stone.battleId);
    const versus = useVersus(stone, names);
    const number = stone.sequence.toLocaleString();
    const checked = reading.data;

    if (reading.isLoading) {
        return (
            <p className={wide ? styles.waiting : styles.toast} role="status">
                Checking stone #{number}…
            </p>
        );
    }
    if (reading.error) {
        return wide ? (
            <div className={styles.waiting} role="alert">
                <p>Stone #{number} could not be fetched.</p>
                <NeonButton tone="ghost" size="sm" onClick={() => void reading.refetch()}>
                    Try again
                </NeonButton>
            </div>
        ) : (
            <p className={clsx(styles.toast, styles.toastError)} role="alert">
                Stone #{number} could not be fetched.
                <NeonButton tone="ghost" size="xs" onClick={() => void reading.refetch()}>
                    Try again
                </NeonButton>
                <RoundKey icon="close" size="sm" onClick={onClose} aria-label="Close" />
            </p>
        );
    }
    if (!checked) return null;

    // Everything carved here is read off the receipt that was just checked.
    const record = {
        battleId: checked.receipt.battleId,
        sequence: checked.receipt.sequence,
        round: checked.receipt.beacon.round,
        rounds: checked.receipt.result.rounds,
        checks: checked.checks,
    };
    const caption = (
        <>
            {versus}
            <small>
                {kindText(stone)} · {stone.won ? 'won' : 'lost'} in {roundsText(checked.receipt.result.rounds)}
            </small>
        </>
    );
    return wide ? (
        <StandingStone key={stone.battleId} record={record} caption={caption} onWatch={onWatch} />
    ) : (
        <LedgerTablet record={record} caption={caption} onClose={onClose} onWatch={onWatch} />
    );
};

/**
 * The Ledger Stones: the player's recent battles, each a signed receipt they can check.
 *
 * The list comes from the public receipt corpus, the same export anyone can download, so it
 * needs a wallet but no sign-in; should the server refuse it for want of a session all the same,
 * the page asks for one rather than calling it a failure. Opening a stone fetches its receipt
 * again and runs the browser's checks on it, for duels and team battles alike; the list's own
 * summary is for display only and is never what a rune reports. A stone that holds true offers
 * its fight again (`LedgerReplay`), played from the receipt it was checked from.
 *
 * As the page's mockup lays it out, the stones stand in a grid on the island and, on a window
 * wide enough, the chosen one stands large beside them, the newest until another is tapped.
 */
const LedgerStones: React.FC = () => {
    const navigate = useIsleNavigate();
    const { isConnected, walletAddress } = useChainCapabilities();
    const { pets } = usePetList();
    const stones = useLedgerStones(isConnected ? walletAddress : null, SHOWN);
    const wide = useWide();
    const [openId, setOpenId] = useState<string | null>(null);
    // The open stone was tapped rather than chosen by the page for a wide window. Only a tapped
    // one opens over the page on a narrow window: narrowing the window used to pop the stone the
    // page had chosen open over everything.
    const [tapped, setTapped] = useState(false);
    // Watching the open stone's fight again; the stone waits behind and returns afterwards.
    const [watching, setWatching] = useState(false);
    const back = () => navigate(HOME_PATH);
    // A page of stones at a time, as many as the window holds, rather than a scrolling wall.
    const grid = useRef<HTMLUListElement>(null);
    const paged = usePageFit(grid, stones.data ?? []);
    const newest = stones.data?.[0]?.battleId;
    // Every pet on the stones, for its species: one wallet's stones are all on one chain.
    const stoneChain = stones.data?.[0]?.chain ?? null;
    const stonePetIds = useMemo(
        () => (stones.data ?? []).flatMap((stone) => [...stone.mine, ...stone.theirs].map((pet) => pet.petId)),
        [stones.data],
    );
    const species = usePetSpecies(stoneChain, stonePetIds);

    // A wide window always has a stone standing beside the grid.
    useEffect(() => {
        if (wide && openId === null && newest) setOpenId(newest);
    }, [wide, openId, newest]);

    if (!isConnected) {
        return (
            <WalletGate title={TITLE} back={back} text="Connect your wallet to read the stones of your battles." />
        );
    }

    const names = new Map(pets.map((pet) => [pet.id, pet.name]));
    const list = stones.data ?? [];
    const open = list.find((stone) => stone.battleId === openId);
    const openStone = (battleId: string) => {
        setOpenId(battleId);
        setTapped(true);
    };
    const closeStone = () => {
        setOpenId(null);
        setTapped(false);
    };

    return (
        <DashboardPanel
            title={TITLE}
            description="Every battle is carved into a stone: a signed receipt anyone can replay. Tap one and your browser checks it."
            back={back}
        >
            <div className={styles.layout}>
                <div className={styles.stones}>
                    {stones.isLoading ? (
                        <p className={styles.status}>Gathering your stones…</p>
                    ) : stones.error && needsSignIn(stones.error) ? (
                        <GateScene
                            kind="lock"
                            title="Sign in"
                            text="Sign in to read the stones of your battles."
                            hint="Signing in proves this wallet is yours. It is a free signature, not a transaction."
                        >
                            <AuthActionButton tone="amber" signInLabel="Sign in" onClick={() => void stones.refetch()}>
                                Read my stones
                            </AuthActionButton>
                        </GateScene>
                    ) : stones.error ? (
                        <div className={styles.status} role="alert">
                            <p>Your stones could not be fetched.</p>
                            <NeonButton tone="amber" size="sm" onClick={() => void stones.refetch()}>
                                Try again
                            </NeonButton>
                        </div>
                    ) : list.length === 0 ? (
                        <p className={styles.status}>No stones yet. Every battle you fight, won or lost, is carved here.</p>
                    ) : (
                        <>
                            <ul ref={grid} className={styles.grid}>
                                {paged.visible.map((stone) => (
                                    <li key={stone.battleId}>
                                        <StoneCard
                                            stone={stone}
                                            names={names}
                                            species={species}
                                            chosen={wide && stone.battleId === openId}
                                            onOpen={() => openStone(stone.battleId)}
                                        />
                                    </li>
                                ))}
                            </ul>
                            <Pager page={paged.page} pages={paged.pages} onChange={paged.setPage} label="stones" />
                        </>
                    )}
                    {list.length === SHOWN && (
                        <p className={styles.more}>
                            Your newest {SHOWN} stones. The public receipt corpus holds every one.
                        </p>
                    )}
                </div>

                {wide && open && (
                    <div className={styles.standing}>
                        <OpenStone
                            stone={open}
                            names={names}
                            wide
                            onClose={closeStone}
                            onWatch={() => setWatching(true)}
                        />
                    </div>
                )}
            </div>

            {!wide && open && tapped && !watching && (
                <OpenStone
                    stone={open}
                    names={names}
                    wide={false}
                    onClose={closeStone}
                    onWatch={() => setWatching(true)}
                />
            )}
            {open && watching && <LedgerReplay stone={open} names={names} onClose={() => setWatching(false)} />}
        </DashboardPanel>
    );
};

export default LedgerStones;
