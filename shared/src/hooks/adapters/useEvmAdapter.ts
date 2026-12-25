import { useMemo } from 'react';
import { usePublicClient, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { isAddress } from 'viem';
import { usePetsContract } from '../chains/ethereum/usePetsContract';
import { useEvmFees } from '../chains/ethereum/useEvmFees';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { mapEvmPet, type EvmRawPet } from '../../utils/pets/mapEvmPet';
import { parseContractError } from '../../utils/ethereum';
import { EVM_GAS_LIMITS } from '../chains/ethereum/gasLimits';
import type { Pet } from '../../types/pet';
import type { ChainAdapter, AdapterMutation, TxLifecycle, TxPhase, ChainCapabilities } from './types';

export const EVM_CAPABILITIES: ChainCapabilities = {
    chainLabel: 'Ethereum',
    address: {
        label: 'Recipient Ethereum Address:',
        placeholder: '0x…',
        isValid: (v) => isAddress(v),
    },
    renameMinLevel: 2,
    randomness: { provider: 'chainlink', appliesTo: ['breed'] },
    explorerTxUrl: () => null,
    parseError: (err, _fallback) => parseContractError(err),
};

type WriteState = {
    isPending: boolean;
    data: `0x${string}` | undefined;
    error: unknown;
    reset: () => void;
};
type ReceiptState = { isSuccess: boolean; isError: boolean; error: unknown };

const toLc = (w: WriteState, r: ReceiptState): TxLifecycle => {
    const writeError = w.error as Error | null;
    const receiptError = r.isError ? (r.error as Error | null) : null;
    const error = writeError ?? receiptError;
    let phase: TxPhase = 'idle';
    if (error) phase = 'error';
    else if (r.isSuccess) phase = 'success';
    else if (w.data) phase = 'confirming';
    else if (w.isPending) phase = 'awaiting-wallet';
    return { phase, hash: w.data, error, reset: w.reset };
};

const isInFlight = (w: WriteState, r: ReceiptState): boolean => {
    return w.isPending || (!!w.data && !r.isSuccess && !r.isError);
};

const ZERO = '0x0000000000000000000000000000000000000000' as `0x${string}`;

export const useEvmAdapter = ({ enabled }: { enabled: boolean }): ChainAdapter => {
    const { evm } = usePetsConfig();

    // v2 splits writes across two proxies: PetCore (ERC-721 storage, rename,
    // transfer) and GameLogic (async mint and breed, and train).
    const petCoreAddress = evm?.petCore.address;
    const petCoreAbi = evm?.petCore.abi ?? [];
    const gameLogicAddress = evm?.gameLogic.address;
    const gameLogicAbi = evm?.gameLogic.abi ?? [];
    const petCore = (petCoreAddress ?? ZERO);
    const gameLogic = (gameLogicAddress ?? ZERO);
    const canWrite = enabled && Boolean(petCoreAddress) && Boolean(gameLogicAddress);

    // Reads — usePetsContract also provides the caller address for transferFrom.
    const reads = usePetsContract({ contractAddress: petCoreAddress, abi: petCoreAbi, enabled, chainId: evm?.chainId });
    const publicClient = usePublicClient({ chainId: evm?.chainId });

    // v2 fee schedule (GameConfig + per-wallet mint count). Payable writes revert
    // when underpaid, so these must resolve before mint/train/breed.
    const fees = useEvmFees(enabled);
    const evmPets = useMemo<Pet[]>(() => {
        if (!enabled) return [];
        return (reads.pets as unknown as EvmRawPet[]).map(
            (raw, i) => mapEvmPet(raw, reads.petIds[i] ?? BigInt(i)),
        );
    }, [enabled, reads.pets, reads.petIds]);

    // Per-action write hooks — each has isolated hash, isPending, error, reset.
    const createW = useWriteContract();
    const renameW = useWriteContract();
    const transferW = useWriteContract();
    const breedW = useWriteContract();
    const trainW = useWriteContract();

    // Per-action receipt watchers — enabled only when the corresponding hash exists.
    const createR = useWaitForTransactionReceipt({ hash: createW.data, query: { enabled: !!createW.data } });
    const renameR = useWaitForTransactionReceipt({ hash: renameW.data, query: { enabled: !!renameW.data } });
    const transferR = useWaitForTransactionReceipt({ hash: transferW.data, query: { enabled: !!transferW.data } });
    const breedR = useWaitForTransactionReceipt({ hash: breedW.data, query: { enabled: !!breedW.data } });
    const trainR = useWaitForTransactionReceipt({ hash: trainW.data, query: { enabled: !!trainW.data } });

    // GameLogic: async starter mint (plan §4.3). DNA is fixed by a Pyth Entropy reveal,
    // so rarity can't be ground out by retrying. Fee = mintFee + entropyFee.
    // The pet is minted by settleMint (frontend-driven, via useCreatePet) once
    // entropy reveals randomness.
    const createPet: AdapterMutation<{ name: string }> = {
        async mutateAsync({ name }) {
            if (!canWrite) throw new Error('EVM contract not configured');
            if (fees.nextMintFee == null) throw new Error('Mint fee not loaded yet');
            if (fees.entropyFee == null) throw new Error('Entropy fee not loaded yet');
            await createW.writeContractAsync({
                address: gameLogic, abi: gameLogicAbi, functionName: 'requestMintStarter',
                args: [name], value: fees.nextMintFee + fees.entropyFee, gas: EVM_GAS_LIMITS.requestMintStarter,
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof createW.writeContractAsync>[0]);
        },
        lifecycle: toLc(createW, createR),
        isPending: isInFlight(createW, createR),
    };

    // GameLogic: train pays one flat fee for flat XP, whatever the pet's level.
    const trainPet: AdapterMutation<{ petId: string }> = {
        async mutateAsync({ petId }) {
            if (!canWrite) throw new Error('EVM contract not configured');
            if (fees.trainFee == null) throw new Error('Train fee not loaded yet');
            await trainW.writeContractAsync({
                address: gameLogic, abi: gameLogicAbi, functionName: 'train',
                args: [BigInt(petId)], value: fees.trainFee, gas: EVM_GAS_LIMITS.train,
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof trainW.writeContractAsync>[0]);
        },
        lifecycle: toLc(trainW, trainR),
        isPending: isInFlight(trainW, trainR),
    };

    const renamePet: AdapterMutation<{ petId: string; name: string }> = {
        async mutateAsync({ petId, name }) {
            if (!canWrite) throw new Error('EVM contract not configured');
            await renameW.writeContractAsync({ address: petCore, abi: petCoreAbi, functionName: 'changeName', args: [BigInt(petId), name], gas: EVM_GAS_LIMITS.changeName, chainId: evm?.chainId });
        },
        lifecycle: toLc(renameW, renameR),
        isPending: isInFlight(renameW, renameR),
    };

    const transferPet: AdapterMutation<{ petId: string; to: string }> = {
        async mutateAsync({ petId, to }) {
            if (!canWrite || !reads.address) throw new Error('EVM contract not configured or wallet not connected');
            await transferW.writeContractAsync({
                address: petCore, abi: petCoreAbi, functionName: 'transferFrom',
                args: [reads.address, to as `0x${string}`, BigInt(petId)], gas: EVM_GAS_LIMITS.transferFrom, chainId: evm?.chainId,
            });
        },
        lifecycle: toLc(transferW, transferR),
        isPending: isInFlight(transferW, transferR),
    };

    // The stud fee of the pet the caller does not own, read at the moment of sending. Each owner
    // sets their own pet's fee, so it is read fresh rather than from a cached quote.
    const spouseStudFee = async (parentId1: string, parentId2: string): Promise<bigint> => {
        if (!publicClient || !reads.address) throw new Error('Wallet not connected');
        const owner1 = (await publicClient.readContract({
            address: petCore, abi: petCoreAbi, functionName: 'ownerOf', args: [BigInt(parentId1)],
        } as unknown as Parameters<typeof publicClient.readContract>[0])) as string;
        const spouseId = owner1.toLowerCase() === reads.address.toLowerCase() ? parentId2 : parentId1;
        return (await publicClient.readContract({
            address: gameLogic, abi: gameLogicAbi, functionName: 'studFeeFor', args: [BigInt(spouseId)],
        } as unknown as Parameters<typeof publicClient.readContract>[0])) as bigint;
    };

    // GameLogic: breed request (payable). Same-owner requires msg.value >= breedFee + entropy fee;
    // cross-owner (married) adds the spouse pet's own stud fee, which is also sent as `maxStudFee`
    // so a fee raised just before the request lands refuses the breed instead of charging more.
    // Offspring is minted on BreedSettled, watched in useBreedPets.
    const breedPets: AdapterMutation<{ parentId1: string; parentId2: string; name: string; crossOwner?: boolean }> = {
        async mutateAsync({ parentId1, parentId2, name, crossOwner }) {
            if (!canWrite) throw new Error('EVM contract not configured');
            if (fees.breedFee == null) throw new Error('Breed fee not loaded yet');
            if (fees.entropyFee == null) throw new Error('Entropy fee not loaded yet');
            const studFee = crossOwner ? await spouseStudFee(parentId1, parentId2) : 0n;
            const value = fees.breedFee + fees.entropyFee + studFee;
            await breedW.writeContractAsync({
                address: gameLogic, abi: gameLogicAbi, functionName: 'requestCreateFromDNA',
                args: [BigInt(parentId1), BigInt(parentId2), name, studFee], value, gas: EVM_GAS_LIMITS.requestBreed,
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof breedW.writeContractAsync>[0]);
        },
        lifecycle: toLc(breedW, breedR),
        isPending: isInFlight(breedW, breedR),
    };

    return {
        kind: 'evm',
        address: reads.address ?? null,
        isConnected: enabled && reads.isConnected,
        capabilities: EVM_CAPABILITIES,
        pets: {
            data: evmPets,
            isLoading: reads.isLoading,
            error: (reads.contractError as Error | undefined) ?? null,
            refetch: () => { reads.refetchPetIds(); void reads.refetchPetsData(); },
        },
        createPet,
        trainPet,
        renamePet,
        transferPet,
        breedPets,
    };
};
