import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';

import ChatLauncher from '@components/chat/chat-launcher';
import BattleReady from '@components/game/battle-ready';
import Ambient from '@components/layout/ambient';
import Dock from '@components/layout/dock';
import Hud from '@components/layout/hud';
import SceneBackdrop, { sceneFor, SOUND_OF } from '@components/layout/scene-backdrop';
import { PetTraySlot } from '@components/layout/pet-tray';
import NetworkGate from '@components/wallet/network-gate';
import { PartyProvider } from '@contexts/party';
import { useSound } from '@contexts/sound';
import { HOME_PATH, MESSAGES_PATH } from '@constants/routes';
import { transitionNameForPath } from '@constants/places';
import { rememberEntered } from '@components/game/title-screen/entered';
import styles from './index.module.css';

type AppShellProps = {
    children: React.ReactNode;
};

/**
 * The game frame: the current place drawn full screen, the HUD floating over its top and the
 * dock over its bottom, with routed pages on the stage between them, and the messages key in the
 * bottom-right corner.
 *
 * The Shore is the home screen and fills the whole stage edge to edge. Every other page sits
 * on its own island's scene (the arena, the nest, the Hall of Champions and the rest, or the
 * open sky), softened a little under the page's panels. Just above the dock is the pets tray's
 * place, where a page with pets to choose from keeps them (`PetTray`), so they stand in the same
 * place on every screen.
 */
const AppShell: React.FC<AppShellProps> = ({ children }) => {
    const { pathname } = useLocation();
    const home = pathname === HOME_PATH;
    const scene = sceneFor(pathname);

    // A page other than home means the player is already in the game (see title-screen/entered).
    useEffect(() => {
        if (!home) rememberEntered();
    }, [home]);

    // The place's ambient sound follows the place on screen.
    const [traySlot, setTraySlot] = useState<HTMLDivElement | null>(null);
    const { setPlace } = useSound();
    useEffect(() => {
        setPlace(SOUND_OF[scene]);
        return () => setPlace(null);
    }, [scene, setPlace]);

    return (
        <PartyProvider>
            <PetTraySlot.Provider value={traySlot}>
            <div className={styles.shell}>
                <SceneBackdrop scene={scene} dim={!home} />
                {/* Not on the Sky Islands: the painting covers it there, and Phaser draws the
                    islands' own motes. */}
                {!home && <Ambient />}
                {/* `data-page` tells a move between places that the new page is showing, and the
                    transition name lets a page grow out of its building on the Shore
                    (useIsleNavigate). */}
                <main
                    className={clsx(styles.stage, home && styles.full)}
                    data-page={pathname}
                    style={{ viewTransitionName: transitionNameForPath(pathname) }}
                >
                    {children}
                </main>
                {/* Over the page, under the HUD: inside the stage it sat beneath the HUD wherever
                    the page starts beside it (the Sky Islands, and any window from 1340 wide). */}
                <div className={styles.gateBar}>
                    <NetworkGate />
                </div>
                <div ref={setTraySlot} className={styles.traySlot} />
                <Hud />
                <Dock />
                {/* The messages key in the bottom-right corner, and its window over the page.
                    Not on Messages itself, which is that window full screen. */}
                {pathname !== MESSAGES_PATH && <ChatLauncher />}
                {/* The step after signing in: challenges open and a battle session, both ticked. */}
                <BattleReady />
            </div>
            </PetTraySlot.Provider>
        </PartyProvider>
    );
};

export default AppShell;
