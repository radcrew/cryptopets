import React from 'react';
import TransactionStatus from '@components/common/transaction-status';
import BattleOverlay from './parts/battle-overlay';
import BattleSetup from './parts/battle-setup';
import { useBattlePanel } from '@hooks/battle/useBattlePanel';

const BattlePanel: React.FC = () => {
    const { overlay, setup, hashHint, receipt } = useBattlePanel();

    return (
        <>
            <BattleOverlay {...overlay} />
            <BattleSetup {...setup} />

            {hashHint && <p className="pending-hint">Battle id: {hashHint}</p>}

            <TransactionStatus lifecycle={receipt} />
        </>
    );
};

export default BattlePanel;
