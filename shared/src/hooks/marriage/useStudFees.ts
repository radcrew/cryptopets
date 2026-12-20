import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAccount, usePublicClient, useReadContract, useWriteContract } from 'wagmi';
import { useProgram } from '../chains/solana/useProgram';
import { useSolanaAnchor } from '../../contexts/SolanaAnchorContext';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { studFeeAccountPda } from '../../utils/solana/pdas';
import { getAccountClient } from '../../utils/solana/accountClient';
import { usePetActions } from '../chains/solana/usePetActions';
import { useActiveChain } from '../session/useActiveChain';

export interface UseStudFeesResult {
    /**
     * Stud fees waiting for this wallet, in the active chain's smallest unit (wei on EVM,
     * lamports on Solana); null when there is nothing to read.
     */
    amount: bigint | null;
    /** The Solana balance in lamports; null on EVM or when not loaded. */
    amountLamports: bigint | null;
    isLoading: boolean;
    withdraw: {
        run(): Promise<void>;
        isPending: boolean;
        error: Error | null;
    };
    refetch(): void;
}

const toBigInt = (v: unknown): bigint => {
    if (typeof v === 'bigint') return v;
    try { return BigInt(String(v)); } catch { return 0n; }
};

/**
 * Stud fees this wallet has earned and can collect, on either chain.
 *
 * A cross-owner breed pays the other parent's owner a stud fee, and neither chain sends it to
 * them directly. Solana holds it in the owner's `StudFeeAccount` until `withdraw_stud_fees`;
 * EVM holds it in `GameLogic.pendingStudFees` until `withdrawStudFees()`, a pull payment so a
 * recipient that cannot take ETH never blocks the breed. Either way it waits for its owner, so
 * this reads the balance and sends the withdrawal. The Solana balance is null when the account
 * does not exist yet (this wallet has never studded a pet).
 */
export const useStudFees = (): UseStudFeesResult => {
    const chain = useActiveChain();
    const isEvm = chain.kind === 'evm';

    // ── Solana ──────────────────────────────────────────────────────────────
    const { signingWallet } = useSolanaAnchor();
    const { program, programId, isReady } = useProgram();
    const actions = usePetActions();
    const owner = signingWallet?.publicKey;

    const queryKey = ['cryptopets', 'studFeeAccount', owner?.toBase58(), programId?.toBase58()];

    const query = useQuery({
        queryKey,
        enabled: !isEvm && isReady && Boolean(owner && program && programId),
        queryFn: async () => {
            if (!program || !programId || !owner) return null;
            const [pda] = studFeeAccountPda(programId, owner);
            const account = await getAccountClient(program, 'studFeeAccount').fetchNullable(pda);
            if (!account) return null;
            return account as Record<string, unknown>;
        },
        refetchInterval: 15_000,
    });

    const amountLamports = query.data != null
        ? toBigInt((query.data as Record<string, unknown>).amount)
        : null;

    // ── EVM ─────────────────────────────────────────────────────────────────
    const { evm } = usePetsConfig();
    const { address } = useAccount();
    const gameLogic = evm?.gameLogic.address;
    const gameLogicAbi = evm?.gameLogic.abi ?? [];
    const publicClient = usePublicClient({ chainId: evm?.chainId });
    const evmBalance = useReadContract({
        address: gameLogic,
        abi: gameLogicAbi,
        functionName: 'pendingStudFees',
        args: address ? [address] : undefined,
        chainId: evm?.chainId,
        query: { enabled: isEvm && Boolean(gameLogic && address), refetchInterval: 15_000 },
    });
    const evmWrite = useWriteContract();
    const [evmBusy, setEvmBusy] = useState(false);
    const [evmError, setEvmError] = useState<Error | null>(null);

    const withdrawEvm = async () => {
        if (!gameLogic) throw new Error('GameLogic is not configured on this deployment');
        setEvmError(null);
        setEvmBusy(true);
        try {
            const hash = await evmWrite.writeContractAsync({
                address: gameLogic,
                abi: gameLogicAbi,
                functionName: 'withdrawStudFees',
                args: [],
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof evmWrite.writeContractAsync>[0]);
            // Waits for the receipt, so the balance read after it is the new one rather than a
            // re-read of the state before the transaction was mined.
            if (publicClient) {
                const receipt = await publicClient.waitForTransactionReceipt({ hash });
                if (receipt.status === 'reverted') {
                    throw new Error('withdrawStudFees was mined but reverted, so nothing changed.');
                }
            }
            await evmBalance.refetch();
        } catch (err) {
            setEvmError(err as Error);
            throw err;
        } finally {
            setEvmBusy(false);
        }
    };

    const evmAmount = evmBalance.data != null ? toBigInt(evmBalance.data) : null;

    const refetch = useCallback(() => {
        if (isEvm) void evmBalance.refetch();
        else void query.refetch();
    }, [isEvm, evmBalance, query]);

    return {
        amount: isEvm ? evmAmount : amountLamports,
        amountLamports: isEvm ? null : amountLamports,
        isLoading: isEvm ? evmBalance.isLoading : query.isLoading,
        withdraw: isEvm
            ? { run: withdrawEvm, isPending: evmBusy, error: evmError }
            : {
                  run: async () => { await actions.withdrawStudFees.mutateAsync(); },
                  isPending: actions.withdrawStudFees.isPending,
                  error: actions.withdrawStudFees.error as Error | null,
              },
        refetch,
    };
};
