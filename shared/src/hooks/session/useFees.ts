import { useMemo } from 'react';
import { useActiveChain } from './useActiveChain';
import { useEvmFees } from '../chains/ethereum/useEvmFees';
import { useSolanaFees } from '../chains/solana/useSolanaFees';
import { formatCoinAmount } from '../../utils/common/amount';

export interface UnifiedFees {
    baseMintFee?: bigint;
    breedFee?: bigint;
    /** The base training fee: flat on EVM, scaled by level on Solana (`trainPrice`). */
    trainFee?: bigint;
    /** The default stud fee. On EVM a spouse pet may set its own (`useStudFeeFor`). */
    studFee?: bigint;
    /** Next mint fee for this wallet, including per-wallet escalation. */
    nextMintFee?: bigint;
    /** EVM only: Pyth Entropy fee bundled with every mint and breed request. Undefined until loaded. */
    entropyFee?: bigint;
    walletMintCount?: number;
    /** Native currency symbol for the active chain, null when disconnected. */
    symbol: 'ETH' | 'SOL' | null;
    /** Format a native-unit bigint as a numeric string only (no symbol), rounded for reading
     *  (`formatCoinAmount`): never for a field whose value is sent. */
    formatAmountOnly(amount: bigint): string;
    /** Format a native-unit bigint as a full display string, e.g. "0.01 SOL" or "0.0005192 ETH". */
    formatAmount(amount: bigint): string;
}

// Stable function references — avoids re-creating functions on every render.
const ETH_AMOUNT  = (v: bigint): string => formatCoinAmount(v, 18);
const SOL_AMOUNT  = (v: bigint): string => formatCoinAmount(v, 9);
const NULL_AMOUNT = (_v: bigint): string => '';

const ETH_FULL  = (v: bigint): string => `${ETH_AMOUNT(v)} ETH`;
const SOL_FULL  = (v: bigint): string => `${SOL_AMOUNT(v)} SOL`;
const NULL_FULL = (_v: bigint): string => '';

const NULL_FEES: UnifiedFees = {
    symbol: null,
    formatAmountOnly: NULL_AMOUNT,
    formatAmount: NULL_FULL,
};

/**
 * Chain-neutral fee hook. Internally calls useEvmFees and useSolanaFees
 * (both always mounted per rules-of-hooks; the inactive one runs disabled)
 * and surfaces a single unified interface — consumers never branch on chain kind.
 */
export const useFees = (): UnifiedFees => {
    const chain = useActiveChain();
    const isEvm    = chain.kind === 'evm';
    const isSolana = chain.kind === 'solana';

    const evmFees    = useEvmFees(isEvm);
    const solanaFees = useSolanaFees(isSolana);

    return useMemo<UnifiedFees>(() => {
        if (isEvm) {
            return {
                baseMintFee:    evmFees.baseMintFee,
                breedFee:       evmFees.breedFee,
                trainFee:       evmFees.trainFee,
                studFee:        evmFees.studFee,
                nextMintFee:    evmFees.nextMintFee,
                entropyFee:     evmFees.entropyFee,
                walletMintCount: evmFees.walletMintCount != null ? Number(evmFees.walletMintCount) : undefined,
                symbol: 'ETH',
                formatAmountOnly: ETH_AMOUNT,
                formatAmount:     ETH_FULL,
            };
        }
        if (isSolana) {
            return {
                baseMintFee:    solanaFees.baseMintFeeLamports,
                breedFee:       solanaFees.breedFeeLamports,
                trainFee:       solanaFees.trainFeeLamports,
                studFee:        solanaFees.studFeeLamports,
                nextMintFee:    solanaFees.nextMintFeeLamports,
                walletMintCount: solanaFees.walletMintCount,
                symbol: 'SOL',
                formatAmountOnly: SOL_AMOUNT,
                formatAmount:     SOL_FULL,
            };
        }
        return NULL_FEES;
    }, [isEvm, isSolana, evmFees, solanaFees]);
};
