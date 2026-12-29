import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';
import { useBattleConfig } from '@shared/core';

import {
    BATTLE_PATH,
    BREED_PATH,
    HOME_PATH,
    INVENTORY_PATH,
    LEADERBOARD_PATH,
    TEAM_BATTLE_PATH,
} from '@constants/routes';
import { NAV_ITEMS, type NavItem } from '@components/layout/nav-items';
import { useParty } from '@contexts/party';
import bagIcon from '@assets/sky/dock/bag.webp';
import battleIcon from '@assets/sky/dock/battle.webp';
import moreIcon from '@assets/sky/dock/more.webp';
import nestIcon from '@assets/sky/dock/nest.webp';
import petsIcon from '@assets/sky/dock/pets.webp';
import ranksIcon from '@assets/sky/dock/ranks.webp';
import homeIcon from '@assets/sky/places/home.webp';
import styles from './index.module.css';
import RoundKey from '@components/ui/round-key';
import { useDialogFocus } from '@hooks/useDialogFocus';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { useArenaPath } from '@components/game/arena-modes/entry';

type DockKey = {
    id: 'pets' | 'nest' | 'battle' | 'bag' | 'ranks';
    label: string;
    /** Where the key goes. Absent on the Pets key, which opens the party over the page. */
    path?: string;
    /** Its painted icon (docs/plan-sky-islands.md; made by scripts/sky-art/). */
    icon: string;
    /** Other paths that light this key, such as team battles under Battle. */
    alsoOn?: string[];
};

/** The five places a player goes most, as keys; the rest sit one tap away under More. */
const KEYS: readonly DockKey[] = [
    { id: 'pets', label: 'Pets', icon: petsIcon },
    { id: 'nest', label: 'Nest', path: BREED_PATH, icon: nestIcon },
    { id: 'battle', label: 'Battle', path: BATTLE_PATH, icon: battleIcon, alsoOn: [TEAM_BATTLE_PATH] },
    { id: 'bag', label: 'Bag', path: INVENTORY_PATH, icon: bagIcon },
    { id: 'ranks', label: 'Ranks', path: LEADERBOARD_PATH, icon: ranksIcon },
];

const isOn = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

/**
 * The More sheet: every place as a tile. Focus moves to its first tile and stays inside it until
 * it closes (useDialogFocus), then returns to the More key; any tile closes it, the tile of the
 * page already open included, which otherwise left the sheet up over that page.
 */
const PlacesSheet: React.FC<{
    places: readonly NavItem[];
    pathname: string;
    onGo: (path: string) => void;
    onClose: () => void;
}> = ({ places, pathname, onGo, onClose }) => {
    const sheet = useRef<HTMLDivElement>(null);
    useDialogFocus(sheet);
    useEffect(() => {
        sheet.current?.querySelector<HTMLButtonElement>(`.${styles.places} button:not(:disabled)`)?.focus();
    }, []);
    // The tile of the page already open only closes the sheet: navigating again would stack a
    // second history entry for the same page.
    const go = (path: string) => {
        onClose();
        if (pathname !== path) onGo(path);
    };

    return (
        <div ref={sheet} className={styles.sheet} role="dialog" aria-label="All places">
            {/* As the More sheet's mockup sets it: a wooden board over the scene, titled,
                with a round key to close it and a big coloured tile for every place. */}
            <h2 className={styles.sheetTitle}>All places</h2>
            <RoundKey
                icon="close"
                className={styles.sheetClose}
                onClick={onClose}
                aria-label="Close the list of places"
            />
            <div className={styles.places}>
                <button
                    type="button"
                    className={clsx(styles.place, styles.cyan, pathname === HOME_PATH && styles.here)}
                    onClick={() => go(HOME_PATH)}
                    aria-current={pathname === HOME_PATH ? 'page' : undefined}
                >
                    <span className={styles.placeIcon} aria-hidden>
                        <img src={homeIcon} alt="" width={48} height={48} />
                    </span>
                    <span>Sky Islands</span>
                </button>
                {places.map((item) => {
                    const here = item.path != null && isOn(pathname, item.path);
                    return (
                        <button
                            key={item.id}
                            type="button"
                            className={clsx(styles.place, styles[item.tone], here && styles.here)}
                            onClick={() => item.path && go(item.path)}
                            disabled={item.deferred}
                            aria-current={here ? 'page' : undefined}
                            title={item.deferred ? `${item.label}: coming soon` : item.label}
                        >
                            <span className={styles.placeIcon} aria-hidden>
                                <img src={item.iconSrc} alt="" width={48} height={48} />
                            </span>
                            <span>{item.label}</span>
                            {(item.deferred || item.soon) && <span className={styles.soon}>Soon</span>}
                        </button>
                    );
                })}
            </div>
            {/* Game Icons' licence (CC BY 3.0) asks for this credit wherever its icons are shown. */}
            <p className={styles.credit}>
                Icons by Lorc, Delapouite and others at{' '}
                <a href="https://game-icons.net" target="_blank" rel="noreferrer">
                    game-icons.net
                </a>
                , under{' '}
                <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">
                    CC BY 3.0
                </a>
                .
            </p>
        </div>
    );
};

/**
 * The game's dock: chunky keys along the bottom of every scene, with the battle key in the
 * middle, and a More sheet that lists every page so nothing the dock lacks a key for is lost.
 */
const Dock: React.FC = () => {
    const navigate = useIsleNavigate();
    const { pathname } = useLocation();
    const { openParty } = useParty();
    const { data: battleConfig } = useBattleConfig();
    const teamBattles = Boolean(battleConfig?.team?.enabled);
    // The Battle key opens the Arena on the mode the player last chose, or Team 3v3 for a squad.
    const arenaPath = useArenaPath();
    const [sheetOpen, setSheetOpen] = useState(false);
    const root = useRef<HTMLElement>(null);

    // The sheet is a way somewhere: arriving closes it.
    useEffect(() => setSheetOpen(false), [pathname]);

    useEffect(() => {
        if (!sheetOpen) return undefined;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheetOpen(false);
        const onPointer = (e: PointerEvent) => {
            if (!root.current?.contains(e.target as Node)) setSheetOpen(false);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('pointerdown', onPointer);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onPointer);
        };
    }, [sheetOpen]);

    const places = NAV_ITEMS.filter((item) => teamBattles || !item.requiresTeamBattles);

    return (
        <nav className={styles.dock} aria-label="Primary" ref={root}>
            {sheetOpen && (
                <PlacesSheet places={places} pathname={pathname} onGo={navigate} onClose={() => setSheetOpen(false)} />
            )}

            <div className={styles.keys}>
                {KEYS.map(({ id, label, path, icon, alsoOn }) => {
                    const here = path != null && (isOn(pathname, path) || Boolean(alsoOn?.some((p) => isOn(pathname, p))));
                    return (
                        <button
                            key={id}
                            type="button"
                            className={clsx(styles.key, styles[id], here && styles.here)}
                            onClick={() => {
                                setSheetOpen(false);
                                if (!path) openParty();
                                // Already in the Arena, on either mode: it stays where it is.
                                else if (!here) navigate(id === 'battle' ? arenaPath : path);
                            }}
                            aria-current={here ? 'page' : undefined}
                            aria-haspopup={path ? undefined : 'dialog'}
                        >
                            <img className={styles.icon} src={icon} alt="" draggable={false} />
                            <span className={styles.label}>{label}</span>
                        </button>
                    );
                })}
                <button
                    type="button"
                    className={clsx(styles.key, styles.more, sheetOpen && styles.here)}
                    onClick={() => setSheetOpen((o) => !o)}
                    aria-expanded={sheetOpen}
                >
                    <img className={styles.icon} src={moreIcon} alt="" draggable={false} />
                    <span className={styles.label}>More</span>
                </button>
            </div>
        </nav>
    );
};

export default Dock;
