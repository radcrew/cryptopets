import { useMemo } from 'react';
import { useAccount, useReadContract } from 'wagmi';
import { usePetsConfig } from '../../../contexts/PetsConfigContext';

export interface EvmFees {
    /** GameConfig.baseMintFee() — base gacha mint fee before per-wallet escalation. */
    baseMintFee?: bigint;
    /** GameConfig.breedFee() — the fee for every breed, on top of any stud fee. */
    breedFee?: bigint;
    /** GameConfig.trainFee() — one flat price per session, whatever the pet's level. */
    trainFee?: bigint;
    /**
     * GameConfig.studFee() — the default stud fee, charged for a pet whose owner set none. A
     * cross-owner breed pays the spouse pet's own fee (`GameLogic.studFeeFor`, `useStudFeeFor`).
     */
    studFee?: bigint;
    /** PetCore.walletMintCount(addr) — lifetime mints, drives mint escalation. */
    walletMintCount?: bigint;
    /** GameLogic.mintFeeFor(addr) — next requestMintStarter fee for this wallet:
     *  baseMintFee × (1 + its settled mints + its pending mints). */
    nextMintFee?: bigint;
    /** GameLogic.entropyFee() — the Pyth fee every mint and breed request pays on top of its price. */
    entropyFee?: bigint;
}

/**
 * Reads the v2 fee schedule from GameConfig (+ the caller's mint count from
 * PetCore) so write paths can attach the correct `value`. The v2 payable
 * functions revert when underpaid, so these must resolve before mint/train/breed.
 */
export const useEvmFees = (enabled: boolean): EvmFees => {
    const { evm } = usePetsConfig();
    const { address } = useAccount();

    const chainId = evm?.chainId;
    const gameConfig = evm?.gameConfig?.address;
    const gameConfigAbi = useMemo(() => evm?.gameConfig?.abi ?? [], [evm?.gameConfig?.abi]);
    const petCore = evm?.petCore.address;
    const petCoreAbi = useMemo(() => evm?.petCore.abi ?? [], [evm?.petCore.abi]);
    const gameLogic = evm?.gameLogic?.address;
    const gameLogicAbi = useMemo(() => evm?.gameLogic?.abi ?? [], [evm?.gameLogic?.abi]);

    const cfgQuery = { enabled: enabled && Boolean(gameConfig) };
    const { data: baseMintFee } = useReadContract({ address: gameConfig, abi: gameConfigAbi, functionName: 'baseMintFee', chainId, query: cfgQuery });
    const { data: breedFee } = useReadContract({ address: gameConfig, abi: gameConfigAbi, functionName: 'breedFee', chainId, query: cfgQuery });
    const { data: trainFee } = useReadContract({ address: gameConfig, abi: gameConfigAbi, functionName: 'trainFee', chainId, query: cfgQuery });
    const { data: studFee } = useReadContract({ address: gameConfig, abi: gameConfigAbi, functionName: 'studFee', chainId, query: cfgQuery });

    const { data: walletMintCount } = useReadContract({
        address: petCore,
        abi: petCoreAbi,
        functionName: 'walletMintCount',
        args: address ? [address] : undefined,
        chainId,
        query: { enabled: enabled && Boolean(petCore && address) },
    });

    // Read from the contract rather than worked out here: the price also counts the wallet's
    // pending mints, so a quote built from walletMintCount alone would underpay and revert
    // while an earlier mint is still waiting for its randomness. A GameLogic older than 2.1.0
    // has no mintFeeFor and charges base × (1 + walletMintCount), so that is the fallback.
    const { data: quotedMintFee, isError: noMintQuote } = useReadContract({
        address: gameLogic,
        abi: gameLogicAbi,
        functionName: 'mintFeeFor',
        args: address ? [address] : undefined,
        chainId,
        query: { enabled: enabled && Boolean(gameLogic && address) },
    });

    // GameLogic reserves gas for Pyth's callback, and Pyth charges more for that gas than its
    // plain getFeeV2() quotes, so the fee is read from GameLogic, which asks Pyth for the fee at
    // its own callback gas limit. Sending the plain fee underpays and reverts.
    const { data: entropyFee } = useReadContract({
        address: gameLogic,
        abi: gameLogicAbi,
        functionName: 'entropyFee',
        chainId,
        query: { enabled: enabled && Boolean(gameLogic) },
    });

    return useMemo<EvmFees>(() => {
        const base = baseMintFee as bigint | undefined;
        const mintCount = walletMintCount as bigint | undefined;
        const fallback = noMintQuote && base != null && mintCount != null ? base * (1n + mintCount) : undefined;
        return {
            baseMintFee: base,
            breedFee: breedFee as bigint | undefined,
            trainFee: trainFee as bigint | undefined,
            studFee: studFee as bigint | undefined,
            walletMintCount: mintCount,
            nextMintFee: (quotedMintFee as bigint | undefined) ?? fallback,
            entropyFee: entropyFee as bigint | undefined,
        };
    }, [baseMintFee, breedFee, trainFee, studFee, walletMintCount, quotedMintFee, noMintQuote, entropyFee]);
};
