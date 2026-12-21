import React, { useEffect } from 'react';
import BattleOverlay from './parts/battle-overlay';
import BattleSetup from './parts/battle-setup';
import { useBattlePanel } from '@hooks/battle/useBattlePanel';

type BattlePanelProps = {
    /** Told whether a battle is being started or fought, so the page can lock what would
     *  drop it (its tabs and the arena's mode switch). */
    onBusyChange?: (busy: boolean) => void;
};

/**
 * The duel: the setup and, over it, the fight's scene. A battle is a signed receipt rather than a
 * transaction, so there is no transaction toast here; the scene's status line says where the
 * battle is.
 */
const BattlePanel: React.FC<BattlePanelProps> = ({ onBusyChange }) => {
    const { overlay, setup, hashHint, inFlight } = useBattlePanel();

    useEffect(() => {
        onBusyChange?.(inFlight);
    }, [inFlight, onBusyChange]);
    // Leaving the page mid-battle does not leave the page's controls locked behind it.
    useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

    return (
        <>
            <BattleOverlay {...overlay} />
            <BattleSetup {...setup} />

            {hashHint && <p className="pending-hint">Battle id: {hashHint}</p>}
        </>
    );
};

export default BattlePanel;
