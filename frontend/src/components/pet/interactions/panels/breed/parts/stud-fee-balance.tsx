import React from 'react';
import { useFees, useStudFees } from '@shared/core';
import NeonButton from '@components/ui/neon-button';
import { useErrorAlert } from '@hooks/useErrorAlert';

/**
 * Stud fees this wallet has earned, on either chain, and the key that collects them. Neither
 * chain pays a stud fee out by itself: Solana keeps it in the owner's stud fee account and EVM in
 * `GameLogic.pendingStudFees`, both until the owner withdraws. Hidden at zero, rather than a row
 * saying "nothing" to a player who has never studded a pet.
 */
const StudFeeBalance: React.FC = () => {
    const { amount, isLoading, withdraw } = useStudFees();
    const fees = useFees();
    useErrorAlert(withdraw.error, 'stud-fees', 'The stud fees could not be collected. Please try again.');

    if (isLoading || amount === null || amount === 0n || !fees.symbol) return null;

    return (
        // A key in the nest's tab row, naming what waits, rather than a board under the nest.
        <NeonButton
            tone="amber"
            size="sm"
            disabled={withdraw.isPending}
            // A failure is in the hook's error, which raises the alert above.
            onClick={() => void withdraw.run().catch(() => undefined)}
            title="Stud fees other trainers have paid you"
        >
            {withdraw.isPending ? 'Collecting…' : `Collect ${fees.formatAmount(amount)}`}
        </NeonButton>
    );
};

export default StudFeeBalance;
