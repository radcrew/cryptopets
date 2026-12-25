import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePublicClient, useWriteContract } from 'wagmi';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { EVM_GAS_LIMITS } from '../chains/ethereum/gasLimits';

export interface UseSetStudFeeResult {
    /** Sets the stud fee, in wei, another owner pays to breed with this pet. */
    setFee(petId: string, fee: bigint): Promise<void>;
    isPending: boolean;
    error: Error | null;
    reset(): void;
}

/**
 * The owner's stud fee for one pet (`GameLogic.setStudFee`, EVM only). It lasts while the
 * owner keeps the pet: after a sale the new owner charges GameConfig's default until they set
 * their own, which is why `useStudFeeFor` reads the fee through `studFeeFor` rather than the
 * stored choice. The Solana program charges one global fee, so it has nothing to set.
 */
export const useSetStudFee = (): UseSetStudFeeResult => {
    const { evm } = usePetsConfig();
    const gameLogic = evm?.gameLogic;
    const queryClient = useQueryClient();
    const publicClient = usePublicClient({ chainId: evm?.chainId });
    const write = useWriteContract();
    const [isPending, setPending] = useState(false);
    const [error, setError] = useState<Error | null>(null);

    const setFee = async (petId: string, fee: bigint) => {
        if (!gameLogic?.address) throw new Error('GameLogic is not configured on this deployment');
        if (fee < 0n) throw new Error('A stud fee cannot be negative');
        setError(null);
        setPending(true);
        try {
            const hash = await write.writeContractAsync({
                address: gameLogic.address,
                abi: gameLogic.abi,
                functionName: 'setStudFee',
                args: [BigInt(petId), fee],
                gas: EVM_GAS_LIMITS.setStudFee,
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof write.writeContractAsync>[0]);
            if (publicClient) {
                const receipt = await publicClient.waitForTransactionReceipt({ hash });
                if (receipt.status === 'reverted') throw new Error('setStudFee was mined but reverted, so the fee did not change.');
            }
            // `studFeeFor` is a wagmi read; refetching every read is how this app refreshes them.
            void queryClient.invalidateQueries({ queryKey: ['readContract'] });
        } catch (err) {
            setError(err as Error);
            throw err;
        } finally {
            setPending(false);
        }
    };

    return { setFee, isPending, error, reset: () => setError(null) };
};
