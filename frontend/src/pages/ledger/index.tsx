import React from 'react';
import LedgerStones from '@components/ledger';
import { usePrefetchBattleStage } from '@components/game/battle-stage/useBattleStage';

/** `/ledger`: the player's recent battles as Ledger Stones, each checked in the browser. Any of
 *  them can be replayed, so the battle stage is fetched in the background. */
const LedgerPage: React.FC = () => {
    usePrefetchBattleStage();
    return <LedgerStones />;
};

export default LedgerPage;
