import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAccount, usePublicClient, useReadContract, useWriteContract } from 'wagmi';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { EVM_GAS_LIMITS } from '../chains/ethereum/gasLimits';
import { useEvmEntropySettleFlow } from '../chains/ethereum/useEvmEntropySettleFlow';
import { useActiveChain } from '../session/useActiveChain';

/**
 * The starter pack (GameLogic 3.0): three pets for a new wallet from one Entropy request.
 *
 * Only a wallet that has never minted and has nothing pending may buy it
 * (`PetCore.walletMintCount == 0` and `GameLogic.pendingMintCount == 0`). It costs
 * `GameConfig.starterPackFee` plus Entropy's fee. The settle keeper mints the three pets once
 * the randomness reveals; if none does, the player sends `settleStarterPack` themselves. A pack
 * whose randomness never comes can be cancelled for a refund after 24 hours.
 *
 * GameLogic keeps pack requests private, so the request id is remembered in this browser once
 * the request lands. Without it (another browser, cleared storage) the pack still settles by
 * the keeper; only the player's own settle and cancel need it.
 */

export const STARTER_PACK_SIZE = 3;
/** GameLogic.CANCEL_DELAY: how long a request must wait before its owner may cancel it. */
export const STARTER_PACK_CANCEL_DELAY_S = 24 * 60 * 60;

/** Whether a wallet may buy the pack, or undefined until both counts have loaded. */
export function starterPackEligible(walletMintCount?: bigint, pendingMintCount?: bigint): boolean | undefined {
    if (walletMintCount === undefined || pendingMintCount === undefined) return undefined;
    return walletMintCount === 0n && pendingMintCount === 0n;
}

/** A pack is waiting on chain: the wallet has minted nothing and has the pack's three pending. */
export function starterPackPending(walletMintCount?: bigint, pendingMintCount?: bigint): boolean {
    return walletMintCount === 0n && (pendingMintCount ?? 0n) >= BigInt(STARTER_PACK_SIZE);
}

/** Unix seconds from which the owner may cancel a pack requested at `requestedAt`. */
export function starterPackCancelAt(requestedAt: number): number {
    return requestedAt + STARTER_PACK_CANCEL_DELAY_S;
}

interface StoredPack {
    requestId: string;
    /** Unix seconds the request landed. */
    requestedAt: number;
}

const storageKey = (chainId: number | undefined, address: string) => `cryptopets:starter-pack:${chainId ?? 'evm'}:${address.toLowerCase()}`;

function readStored(key: string): StoredPack | null {
    try {
        const raw = globalThis.localStorage?.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as StoredPack;
        return typeof parsed.requestId === 'string' && typeof parsed.requestedAt === 'number' ? parsed : null;
    } catch {
        return null;
    }
}

function writeStored(key: string, value: StoredPack | null): void {
    try {
        if (value) globalThis.localStorage?.setItem(key, JSON.stringify(value));
        else globalThis.localStorage?.removeItem(key);
    } catch {
        // Storage can be unavailable (a private window); the keeper still settles the pack.
    }
}

export type StarterPackStatus = 'unavailable' | 'loading' | 'eligible' | 'requesting' | 'pending' | 'settled' | 'not-eligible';

export interface UseStarterPackResult {
    status: StarterPackStatus;
    /** Pack fee plus Entropy's fee, in wei: what the wallet is asked for. */
    cost: bigint | undefined;
    packFee: bigint | undefined;
    entropyFee: bigint | undefined;
    request(names: [string, string, string]): Promise<void>;
    /** The player's own settle, for when no keeper has settled the pack. */
    settle(): Promise<void>;
    cancel(): Promise<void>;
    /** Unix seconds from which `cancel` works, when the request id is known. */
    cancelAt: number | null;
    /** True when this browser knows the pending pack's request id. */
    knowsRequest: boolean;
    busy: 'request' | 'settle' | 'cancel' | null;
    error: Error | null;
    reset(): void;
}

export const useStarterPack = ({ onSettled }: { onSettled?: () => void } = {}): UseStarterPackResult => {
    const chain = useActiveChain();
    const isEvm = chain.kind === 'evm';
    const { evm } = usePetsConfig();
    const { address } = useAccount();
    const queryClient = useQueryClient();
    const publicClient = usePublicClient({ chainId: evm?.chainId });
    const gameLogic = evm?.gameLogic;
    const enabled = isEvm && Boolean(address && gameLogic?.address && evm?.petCore.address);

    const [requestHash, setRequestHash] = useState<string | undefined>(undefined);
    const [busy, setBusy] = useState<UseStarterPackResult['busy']>(null);
    const [error, setError] = useState<Error | null>(null);
    const [justSettled, setJustSettled] = useState(false);
    const key = address ? storageKey(evm?.chainId, address) : null;
    const [stored, setStored] = useState<StoredPack | null>(() => (key ? readStored(key) : null));
    useEffect(() => setStored(key ? readStored(key) : null), [key]);

    const poll = { refetchInterval: stored || requestHash ? 8_000 : false } as const;
    const mintCount = useReadContract({
        address: evm?.petCore.address,
        abi: evm?.petCore.abi ?? [],
        functionName: 'walletMintCount',
        args: address ? [address] : undefined,
        chainId: evm?.chainId,
        query: { enabled, ...poll },
    });
    const pendingCount = useReadContract({
        address: gameLogic?.address,
        abi: gameLogic?.abi ?? [],
        functionName: 'pendingMintCount',
        args: address ? [address] : undefined,
        chainId: evm?.chainId,
        query: { enabled, ...poll },
    });
    const packFee = useReadContract({
        address: evm?.gameConfig?.address,
        abi: evm?.gameConfig?.abi ?? [],
        functionName: 'starterPackFee',
        chainId: evm?.chainId,
        query: { enabled: enabled && Boolean(evm?.gameConfig?.address) },
    });
    const entropyFee = useReadContract({
        address: gameLogic?.address,
        abi: gameLogic?.abi ?? [],
        functionName: 'entropyFee',
        chainId: evm?.chainId,
        query: { enabled },
    });

    const walletMints = mintCount.data as bigint | undefined;
    const pendingMints = pendingCount.data as bigint | undefined;

    const flow = useEvmEntropySettleFlow({
        enabled,
        requestHash,
        requestEventName: 'StarterPackRequested',
        settleFunctionName: 'settleStarterPack',
        settleGas: EVM_GAS_LIMITS.settleStarterPack,
        label: 'settleStarterPack',
    });

    // Remember the request id once its receipt names it, for a settle or cancel after reload.
    useEffect(() => {
        if (!key || flow.pendingRequestId === null) return;
        const record = { requestId: flow.pendingRequestId.toString(), requestedAt: Math.floor(Date.now() / 1000) };
        writeStored(key, record);
        setStored(record);
    }, [key, flow.pendingRequestId]);

    // Settled: the three pets now count as minted and nothing is pending. Polled rather than
    // watched, so a keeper's settle and the player's own read the same way.
    const settledNow = (stored !== null || requestHash !== undefined) && walletMints !== undefined && walletMints >= BigInt(STARTER_PACK_SIZE) && pendingMints === 0n;
    useEffect(() => {
        if (!settledNow || !key) return;
        writeStored(key, null);
        setStored(null);
        setRequestHash(undefined);
        flow.clearPending();
        setJustSettled(true);
        void queryClient.invalidateQueries({ queryKey: ['readContract'] });
        void queryClient.invalidateQueries({ queryKey: ['readContracts'] });
        onSettled?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settledNow, key]);

    const write = useWriteContract();
    const cost = packFee.data !== undefined && entropyFee.data !== undefined ? (packFee.data as bigint) + (entropyFee.data as bigint) : undefined;

    const send = useCallback(
        async (functionName: string, args: unknown[], gas: bigint, value?: bigint) => {
            if (!gameLogic?.address) throw new Error('GameLogic is not configured on this deployment');
            const hash = await write.writeContractAsync({
                address: gameLogic.address,
                abi: gameLogic.abi,
                functionName,
                args,
                gas,
                value,
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof write.writeContractAsync>[0]);
            if (publicClient) {
                const receipt = await publicClient.waitForTransactionReceipt({ hash });
                if (receipt.status === 'reverted') throw new Error(`${functionName} was mined but reverted, so nothing changed.`);
            }
            return hash;
        },
        [gameLogic, write, publicClient, evm?.chainId],
    );

    const run = useCallback(
        async (what: NonNullable<UseStarterPackResult['busy']>, action: () => Promise<void>) => {
            setError(null);
            setBusy(what);
            try {
                await action();
            } catch (err) {
                setError(err as Error);
                throw err;
            } finally {
                setBusy(null);
            }
        },
        [],
    );

    const request = (names: [string, string, string]) =>
        run('request', async () => {
            if (cost === undefined) throw new Error('The starter pack price has not loaded yet');
            setJustSettled(false);
            const hash = await send('requestStarterPack', [names], EVM_GAS_LIMITS.requestStarterPack, cost);
            setRequestHash(hash);
            await pendingCount.refetch();
        });

    const settle = () =>
        run('settle', async () => {
            const id = flow.pendingRequestId?.toString() ?? stored?.requestId;
            if (!id) throw new Error('This browser does not know the pack request; the keeper will settle it.');
            await send('settleStarterPack', [BigInt(id)], EVM_GAS_LIMITS.settleStarterPack);
            await Promise.all([mintCount.refetch(), pendingCount.refetch()]);
        });

    const cancel = () =>
        run('cancel', async () => {
            const id = stored?.requestId ?? flow.pendingRequestId?.toString();
            if (!id) throw new Error('This browser does not know the pack request to cancel.');
            await send('cancelStarterPack', [BigInt(id)], EVM_GAS_LIMITS.cancelStarterPack);
            if (key) writeStored(key, null);
            setStored(null);
            setRequestHash(undefined);
            flow.reset();
            await pendingCount.refetch();
        });

    const status = useMemo<StarterPackStatus>(() => {
        if (!isEvm || !gameLogic?.address) return 'unavailable';
        if (justSettled) return 'settled';
        if (busy === 'request') return 'requesting';
        if (requestHash || starterPackPending(walletMints, pendingMints)) return 'pending';
        const eligible = starterPackEligible(walletMints, pendingMints);
        if (eligible === undefined) return 'loading';
        return eligible ? 'eligible' : 'not-eligible';
    }, [isEvm, gameLogic?.address, justSettled, busy, requestHash, walletMints, pendingMints]);

    return {
        status,
        cost,
        packFee: packFee.data as bigint | undefined,
        entropyFee: entropyFee.data as bigint | undefined,
        request,
        settle,
        cancel,
        cancelAt: stored ? starterPackCancelAt(stored.requestedAt) : null,
        knowsRequest: Boolean(stored || flow.pendingRequestId !== null),
        busy,
        error: error ?? flow.settleError,
        reset: () => {
            setError(null);
            setJustSettled(false);
            flow.clearSettleError();
        },
    };
};
