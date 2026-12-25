import { useReadContract } from 'wagmi';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { useActiveChain } from '../session/useActiveChain';
import { useFees } from '../session/useFees';

/**
 * The stud fee a cross-owner breed with this pet costs. On EVM each owner sets their own pet's
 * fee, so it is read per pet from `GameLogic.studFeeFor`, which falls back to the default in
 * GameConfig for a pet whose owner set none. The Solana program still charges one global fee.
 * Undefined until loaded, or when no pet is given.
 */
export const useStudFeeFor = (petId?: string | null): bigint | undefined => {
    const chain = useActiveChain();
    const fees = useFees();
    const { evm } = usePetsConfig();
    const isEvm = chain.kind === 'evm';
    const gameLogic = evm?.gameLogic.address;

    const { data } = useReadContract({
        address: gameLogic,
        abi: evm?.gameLogic.abi ?? [],
        functionName: 'studFeeFor',
        args: petId ? [BigInt(petId)] : undefined,
        chainId: evm?.chainId,
        query: { enabled: isEvm && Boolean(gameLogic && petId) },
    });

    if (!petId) return undefined;
    if (isEvm) return data as bigint | undefined;
    return fees.studFee;
};
