// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Keypair } from '@solana/web3.js';
import React from 'react';

// ---------- stubs ----------
const owner = Keypair.generate().publicKey;
const programId = Keypair.generate().publicKey;

const fetchNullable = vi.fn();
const withdrawStudFees = {
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null as Error | null,
};

vi.mock('../../src/contexts/SolanaAnchorContext', () => ({
    useSolanaAnchor: () => ({ signingWallet: { publicKey: owner } }),
}));

const programStub = { program: {}, programId, isReady: true };
vi.mock('../../src/hooks/chains/solana/useProgram', () => ({
    useProgram: () => programStub,
}));

vi.mock('../../src/utils/solana/accountClient', () => ({
    getAccountClient: () => ({ fetchNullable }),
}));

vi.mock('../../src/hooks/chains/solana/usePetActions', () => ({
    usePetActions: () => ({ withdrawStudFees }),
}));

// Avoid calling PublicKey.findProgramAddressSync in jsdom (crypto compat issues)
const stubPda = [{ toBase58: () => 'StudFeePda11111111111111111' }, 255] as const;
vi.mock('../../src/utils/solana/pdas', () => ({
    studFeeAccountPda: () => stubPda,
}));

// EVM: GameLogic's pendingStudFees and withdrawStudFees, read and sent through wagmi.
const evmAccount = { address: undefined as `0x${string}` | undefined, isConnected: false };
const pendingStudFees = { data: undefined as bigint | undefined, isLoading: false, refetch: vi.fn() };
const writeContractAsync = vi.fn();
const waitForTransactionReceipt = vi.fn();
vi.mock('wagmi', () => ({
    useAccount: () => evmAccount,
    useReadContract: () => pendingStudFees,
    useWriteContract: () => ({ writeContractAsync }),
    usePublicClient: () => ({ waitForTransactionReceipt }),
}));
vi.mock('../../src/contexts/PetsConfigContext', () => ({
    usePetsConfig: () => ({ evm: { chainId: 31337, gameLogic: { address: '0xGame', abi: [] } } }),
}));

import { useStudFees } from '../../src/hooks/marriage/useStudFees';

function wrapper({ children }: { children: React.ReactNode }) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return React.createElement(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => {
    vi.clearAllMocks();
    programStub.isReady = true;
    fetchNullable.mockResolvedValue(null);
    withdrawStudFees.mutateAsync.mockResolvedValue(undefined);
    withdrawStudFees.isPending = false;
    withdrawStudFees.error = null;
    evmAccount.address = undefined;
    evmAccount.isConnected = false;
    pendingStudFees.data = undefined;
    writeContractAsync.mockResolvedValue('0xhash');
    waitForTransactionReceipt.mockResolvedValue({ status: 'success' });
});

describe('useStudFees', () => {
    it('amountLamports=null when studFeeAccount does not exist', async () => {
        fetchNullable.mockResolvedValue(null);
        const { result } = renderHook(() => useStudFees(), { wrapper });
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.amountLamports).toBeNull();
    });

    it('amountLamports equals the on-chain amount as bigint', async () => {
        fetchNullable.mockResolvedValue({ amount: 500_000_000 });
        const { result } = renderHook(() => useStudFees(), { wrapper });
        await waitFor(() => expect(result.current.amountLamports).toBe(500_000_000n));
    });

    it('converts bigint amount from on-chain', async () => {
        fetchNullable.mockResolvedValue({ amount: 1_000_000_000n });
        const { result } = renderHook(() => useStudFees(), { wrapper });
        await waitFor(() => expect(result.current.amountLamports).toBe(1_000_000_000n));
    });

    it('withdraw.run delegates to withdrawStudFees.mutateAsync', async () => {
        const { result } = renderHook(() => useStudFees(), { wrapper });
        await result.current.withdraw.run();
        expect(withdrawStudFees.mutateAsync).toHaveBeenCalledOnce();
    });

    it('withdraw.isPending reflects action state', () => {
        withdrawStudFees.isPending = true;
        const { result } = renderHook(() => useStudFees(), { wrapper });
        expect(result.current.withdraw.isPending).toBe(true);
    });

    it('withdraw.error reflects action error', () => {
        withdrawStudFees.error = new Error('withdraw failed');
        const { result } = renderHook(() => useStudFees(), { wrapper });
        expect(result.current.withdraw.error?.message).toBe('withdraw failed');
    });

    it('query is disabled when program is not ready', () => {
        programStub.isReady = false;
        const { result } = renderHook(() => useStudFees(), { wrapper });
        expect(result.current.isLoading).toBe(false);
        expect(fetchNullable).not.toHaveBeenCalled();
    });

    it('exposes a refetch function', () => {
        const { result } = renderHook(() => useStudFees(), { wrapper });
        expect(typeof result.current.refetch).toBe('function');
    });
});

describe('useStudFees on EVM', () => {
    beforeEach(() => {
        evmAccount.address = '0x00000000000000000000000000000000000000aa';
        evmAccount.isConnected = true;
    });

    it('reads the pendingStudFees GameLogic holds for this wallet', () => {
        pendingStudFees.data = 2_000_000_000_000_000n;
        const { result } = renderHook(() => useStudFees(), { wrapper });
        expect(result.current.amount).toBe(2_000_000_000_000_000n);
        // The Solana balance is not this chain's, and its account is never fetched.
        expect(result.current.amountLamports).toBeNull();
        expect(fetchNullable).not.toHaveBeenCalled();
    });

    it('withdraws with withdrawStudFees and re-reads the balance once mined', async () => {
        const { result } = renderHook(() => useStudFees(), { wrapper });
        await result.current.withdraw.run();
        expect(writeContractAsync).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'withdrawStudFees' }));
        expect(waitForTransactionReceipt).toHaveBeenCalledWith({ hash: '0xhash' });
        expect(pendingStudFees.refetch).toHaveBeenCalled();
        expect(withdrawStudFees.mutateAsync).not.toHaveBeenCalled();
    });

    it('reports a withdrawal that reverted rather than calling it done', async () => {
        waitForTransactionReceipt.mockResolvedValue({ status: 'reverted' });
        const { result } = renderHook(() => useStudFees(), { wrapper });
        await expect(result.current.withdraw.run()).rejects.toThrow(/reverted/);
        await waitFor(() => expect(result.current.withdraw.error?.message).toMatch(/reverted/));
    });
});
