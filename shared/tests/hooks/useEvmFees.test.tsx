// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const reads: Record<string, bigint | undefined> = {
    baseMintFee: 100n,
    breedFee: 7n,
    trainFee: 3n,
    studFee: 9n,
    walletMintCount: 2n,
    // GameLogic.mintFeeFor: the contract's own quote, which also counts pending mints.
    mintFeeFor: 400n,
    // GameLogic.entropyFee: Pyth's fee at GameLogic's own callback gas limit.
    entropyFee: 11n,
};
/** Reads that fail, as mintFeeFor does on a GameLogic older than 2.1.0. */
const failing = new Set<string>();
const account = { address: '0xabc' as `0x${string}` | undefined };
vi.mock('wagmi', () => ({
    useAccount: () => account,
    useReadContract: ({ functionName }: { functionName: string }) =>
        failing.has(functionName) ? { data: undefined, isError: true } : { data: reads[functionName], isError: false },
}));

const config: { evm: unknown } = {
    evm: {
        gameConfig: { address: '0xcfg', abi: [] },
        petCore: { address: '0xcore', abi: [] },
    },
};
vi.mock('../../src/contexts/PetsConfigContext', () => ({ usePetsConfig: () => config }));

import { useEvmFees } from '../../src/hooks/chains/ethereum/useEvmFees';

beforeEach(() => {
    account.address = '0xabc';
    failing.clear();
    Object.assign(reads, { baseMintFee: 100n, breedFee: 7n, trainFee: 3n, studFee: 9n, walletMintCount: 2n, mintFeeFor: 400n, entropyFee: 11n });
});

describe('useEvmFees', () => {
    it('surfaces the on-chain fee schedule', () => {
        const { result } = renderHook(() => useEvmFees(true));

        expect(result.current.baseMintFee).toBe(100n);
        expect(result.current.breedFee).toBe(7n);
        expect(result.current.trainFee).toBe(3n);
        expect(result.current.studFee).toBe(9n);
        expect(result.current.walletMintCount).toBe(2n);
    });

    it('takes the entropy fee from GameLogic.entropyFee, not from Pyth directly', () => {
        const { result } = renderHook(() => useEvmFees(true));
        expect(result.current.entropyFee).toBe(11n);
    });

    it('no longer reads a level-up fee, which 3.0 removed', () => {
        const { result } = renderHook(() => useEvmFees(true));
        expect(result.current).not.toHaveProperty('levelUpFee');
    });

    it('takes the next mint fee from GameLogic.mintFeeFor rather than working it out', () => {
        // base * (1 + settled count) would be 100 * 3 = 300, but the contract also counts a
        // pending mint, so its quote of 400 is the one a mint must pay.
        const { result } = renderHook(() => useEvmFees(true));
        expect(result.current.nextMintFee).toBe(400n);
    });

    it('falls back to the old formula on a GameLogic that has no mintFeeFor', () => {
        // Before 2.1.0 the contract charges base * (1 + settled count) = 100 * 3.
        failing.add('mintFeeFor');
        const { result } = renderHook(() => useEvmFees(true));
        expect(result.current.nextMintFee).toBe(300n);
    });

    it('leaves nextMintFee undefined until the contract has quoted it', () => {
        reads.mintFeeFor = undefined;
        const { result } = renderHook(() => useEvmFees(true));
        expect(result.current.nextMintFee).toBeUndefined();
    });
});
