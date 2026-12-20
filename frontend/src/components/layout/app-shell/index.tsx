import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';

import Ambient from '@components/layout/ambient';
import Dock from '@components/layout/dock';
import Hud from '@components/layout/hud';
import SceneBackdrop, { sceneFor, SOUND_OF } from '@components/layout/scene-backdrop';
import { PetTraySlot } from '@components/layout/pet-tray';
import NetworkGate from '@components/wallet/network-gate';
import { PartyProvider } from '@contexts/party';
import { useSound } from '@contexts/sound';
import { HOME_PATH } from '@constants/routes';
import { transitionNameForPath } from '@constants/places';
import styles from './index.module.css';

type AppShellProps = {
    children: React.ReactNode;
};

/**
 * The game frame: the current place drawn full screen, the HUD floating over its top and the
 * dock over its bottom, with routed pages on the stage between them.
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
                    <NetworkGate />
                    {children}
                </main>
                <div ref={setTraySlot} className={styles.traySlot} />
                <Hud />
                <Dock />
            </div>
            </PetTraySlot.Provider>
        </PartyProvider>
    );
};

export default AppShell;
