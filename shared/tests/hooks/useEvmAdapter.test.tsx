// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const write = {
    writeContractAsync: vi.fn().mockResolvedValue('0xhash'),
    isPending: false,
    data: undefined as `0x${string}` | undefined,
    error: null as unknown,
    reset: vi.fn(),
};
const receipt = { isSuccess: false, isError: false, error: null as unknown };
const reads = {
    pets: [
        {
            name: 'Sparky',
            dna: 42n,
            level: 5n,
            readyTime: 0n,
            winCount: 1n,
            lossCount: 0n,
            rarity: 2n,
        },
    ] as unknown[],
    petIds: [7n] as bigint[],
    address: '0xwallet' as `0x${string}` | null,
    isConnected: true,
    isLoading: false,
    contractError: null as unknown,
    refetchPetIds: vi.fn(),
    refetchPetsData: vi.fn(),
};
const fees = {
    nextMintFee: 10n,
    trainFee: 3n,
    breedFee: 4n,
    studFee: 5n,
    entropyFee: 0n,
};
const config: {
    evm:
        | {
            petCore: { address?: `0x${string}`; abi: unknown[] };
            gameLogic: { address?: `0x${string}`; abi: unknown[] };
            gameConfig?: { address?: `0x${string}`; abi: unknown[] };
        }
        | null;
} = {
    evm: {
        petCore: { address: '0x1111111111111111111111111111111111111111', abi: [] },
        gameLogic: { address: '0x2222222222222222222222222222222222222222', abi: [] },
        gameConfig: { address: '0x3333333333333333333333333333333333333333', abi: [] },
    },
};

// Chain reads the breed makes at the moment it sends: who owns parent 1, and the spouse pet's fee.
const chainReads = {
    owner1: '0xwallet' as string,
    studFeeFor: vi.fn((petId: bigint) => 50n + petId),
};
const publicClient = {
    readContract: vi.fn(async ({ functionName, args }: { functionName: string; args: [bigint] }) => {
        if (functionName === 'ownerOf') return chainReads.owner1;
        if (functionName === 'studFeeFor') return chainReads.studFeeFor(args[0]);
        throw new Error(`unexpected read ${functionName}`);
    }),
};

vi.mock('wagmi', () => ({
    useWriteContract: () => write,
    useWaitForTransactionReceipt: () => receipt,
    usePublicClient: () => publicClient,
}));
vi.mock('../../src/hooks/chains/ethereum/usePetsContract', () => ({ usePetsContract: () => reads }));
vi.mock('../../src/hooks/chains/ethereum/useEvmFees', () => ({ useEvmFees: () => fees }));
vi.mock('../../src/contexts/PetsConfigContext', () => ({ usePetsConfig: () => config }));

import { EVM_CAPABILITIES, useEvmAdapter } from '../../src/hooks/adapters/useEvmAdapter';

const VALID_ADDR = `0x${'1'.repeat(40)}`;

beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(write, { isPending: false, data: undefined, error: null });
    Object.assign(receipt, { isSuccess: false, isError: false, error: null });
    Object.assign(reads, { address: '0xwallet', isConnected: true, isLoading: false, contractError: null });
    chainReads.owner1 = '0xwallet';
    Object.assign(fees, {
        nextMintFee: 10n,
        trainFee: 3n,
        breedFee: 4n,
        studFee: 5n,
        entropyFee: 0n,
    });
    config.evm = {
        petCore: { address: '0x1111111111111111111111111111111111111111', abi: [] },
        gameLogic: { address: '0x2222222222222222222222222222222222222222', abi: [] },
        gameConfig: { address: '0x3333333333333333333333333333333333333333', abi: [] },
    };
});

describe('EVM_CAPABILITIES', () => {
    it('describes the Ethereum chain', () => {
        expect(EVM_CAPABILITIES.chainLabel).toBe('Ethereum');
        expect(EVM_CAPABILITIES.renameMinLevel).toBe(2);
        expect(EVM_CAPABILITIES).not.toHaveProperty('levelUpFee');
    });

    it('validates addresses via viem', () => {
        expect(EVM_CAPABILITIES.address.isValid(VALID_ADDR)).toBe(true);
        expect(EVM_CAPABILITIES.address.isValid('not-an-address')).toBe(false);
    });

    it('parses contract errors', () => {
        expect(EVM_CAPABILITIES.parseError(new Error('User rejected'), 'fb').isUserRejection).toBe(true);
    });
});

describe('useEvmAdapter', () => {
    it('reports connected evm context', () => {
        const { result } = renderHook(() => useEvmAdapter({ enabled: true }));
        expect(result.current.kind).toBe('evm');
        expect(result.current.isConnected).toBe(true);
        expect(result.current.address).toBe('0xwallet');
        expect(result.current.capabilities).toBe(EVM_CAPABILITIES);
        expect(result.current.pets.data[0]).toMatchObject({
            id: '7',
            chain: 'evm',
            name: 'Sparky',
            level: 5,
        });
    });

    it('maps PetCore mutations to their v2 contract calls', async () => {
        const { result } = renderHook(() => useEvmAdapter({ enabled: true }));

        await result.current.createPet.mutateAsync({ name: 'Sparky' });
        expect(write.writeContractAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                address: '0x2222222222222222222222222222222222222222',
                functionName: 'requestMintStarter',
                args: ['Sparky'],
                value: 10n,
            }),
        );

        // 3.0 removed the paid level-up from PetCore, so the adapter has none to offer.
        expect(result.current).not.toHaveProperty('levelUpPet');

        await result.current.renamePet.mutateAsync({ petId: '5', name: 'New Name' });
        expect(write.writeContractAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                address: '0x1111111111111111111111111111111111111111',
                functionName: 'changeName',
                args: [5n, 'New Name'],
            }),
        );

        await result.current.transferPet.mutateAsync({ petId: '5', to: '0xto' });
        expect(write.writeContractAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                address: '0x1111111111111111111111111111111111111111',
                functionName: 'transferFrom',
                args: ['0xwallet', '0xto', 5n],
            }),
        );
    });

    it('maps GameLogic mutations to their v2 contract calls', async () => {
        const { result } = renderHook(() => useEvmAdapter({ enabled: true }));

        await result.current.breedPets.mutateAsync({ parentId1: '1', parentId2: '2', name: 'Baby' });
        expect(write.writeContractAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                address: '0x2222222222222222222222222222222222222222',
                functionName: 'requestCreateFromDNA',
                // A same-owner breed pays no stud fee and allows none.
                args: [1n, 2n, 'Baby', 0n],
                value: 4n,
                gas: 800000n,
            }),
        );
        expect(publicClient.readContract).not.toHaveBeenCalled();

        await result.current.trainPet.mutateAsync({ petId: '5' });
        expect(write.writeContractAsync).toHaveBeenCalledWith(
            expect.objectContaining({
                address: '0x2222222222222222222222222222222222222222',
                functionName: 'train',
                args: [5n],
                // One flat fee, whatever the level (the pet here is level 5).
                value: 3n,
            }),
        );
    });

    it("pays the spouse pet's own stud fee on a cross-owner breed, and caps it at that", async () => {
        const { result } = renderHook(() => useEvmAdapter({ enabled: true }));

        // The caller owns parent 1, so the spouse is parent 2, whose fee is 52.
        await result.current.breedPets.mutateAsync({ parentId1: '1', parentId2: '2', name: 'Baby', crossOwner: true });
        expect(chainReads.studFeeFor).toHaveBeenLastCalledWith(2n);
        expect(write.writeContractAsync).toHaveBeenLastCalledWith(
            expect.objectContaining({
                functionName: 'requestCreateFromDNA',
                args: [1n, 2n, 'Baby', 52n],
                value: 4n + 52n,
            }),
        );

        // When someone else owns parent 1, parent 1 is the spouse.
        chainReads.owner1 = '0xSOMEONE';
        await result.current.breedPets.mutateAsync({ parentId1: '1', parentId2: '2', name: 'Baby', crossOwner: true });
        expect(chainReads.studFeeFor).toHaveBeenLastCalledWith(1n);
        expect(write.writeContractAsync).toHaveBeenLastCalledWith(
            expect.objectContaining({ args: [1n, 2n, 'Baby', 51n], value: 4n + 51n }),
        );
    });

    it('throws when the contract is not configured', async () => {
        config.evm = null;
        const { result } = renderHook(() => useEvmAdapter({ enabled: true }));

        await expect(result.current.createPet.mutateAsync({ name: 'X' })).rejects.toThrow(
            'EVM contract not configured',
        );
    });

    it('requires loaded fees for payable actions', async () => {
        fees.nextMintFee = undefined as unknown as bigint;
        const { result } = renderHook(() => useEvmAdapter({ enabled: true }));

        await expect(result.current.createPet.mutateAsync({ name: 'X' })).rejects.toThrow(
            'Mint fee not loaded yet',
        );
    });

    it('derives the lifecycle phase from write/receipt state', () => {
        const idle = renderHook(() => useEvmAdapter({ enabled: true }));
        expect(idle.result.current.createPet.lifecycle.phase).toBe('idle');

        write.data = '0xhash';
        const confirming = renderHook(() => useEvmAdapter({ enabled: true }));
        expect(confirming.result.current.createPet.lifecycle.phase).toBe('confirming');
        expect(confirming.result.current.createPet.isPending).toBe(true);

        receipt.isSuccess = true;
        const success = renderHook(() => useEvmAdapter({ enabled: true }));
        expect(success.result.current.createPet.lifecycle.phase).toBe('success');

        receipt.isSuccess = false;
        write.error = new Error('reverted');
        const errored = renderHook(() => useEvmAdapter({ enabled: true }));
        expect(errored.result.current.createPet.lifecycle.phase).toBe('error');
    });
});
