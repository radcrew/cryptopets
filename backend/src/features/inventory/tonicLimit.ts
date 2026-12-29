import { createPublicClient, defineChain, http, type Address } from 'viem';

import { env } from '@config/env';

/**
 * How many shop tonics one pet may drink in one UTC day: `GameConfig.shopTonicDailyLimit`.
 *
 * Read from the chain rather than restated here, because the owner tunes it there and a
 * second copy would disagree the first time they did. Cached briefly, since the limit is
 * asked once per tonic and changes rarely; a change reaches players within the cache's
 * lifetime.
 *
 * Null means the limit could not be read, and the caller refuses the tonic. Guessing a
 * number would let a misconfigured deployment sell past the limit the shop promised, which
 * is worse than a tonic that waits for the configuration to be fixed.
 */

const GAME_CONFIG_ABI = [
    {
        type: 'function',
        name: 'shopTonicDailyLimit',
        stateMutability: 'view',
        inputs: [],
        outputs: [{ name: '', type: 'uint16' }],
    },
] as const;

/** How long a read limit is trusted before it is read again. */
export const TONIC_LIMIT_CACHE_MS = 5 * 60 * 1000;

type LimitReader = () => Promise<number>;

let reader: LimitReader | null | undefined;
let cachedLimit: { value: number; readAt: number } | null = null;

function buildReader(): LimitReader | null {
    const { rpcUrl, chainId, gameConfigAddress } = env.inventory;
    if (!rpcUrl || !chainId || !gameConfigAddress) {
        return null;
    }
    const chain = defineChain({
        id: chainId,
        name: `chain-${chainId}`,
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrls: { default: { http: [rpcUrl] } },
    });
    const client = createPublicClient({ chain, transport: http(rpcUrl) });
    return async () =>
        Number(
            await client.readContract({
                address: gameConfigAddress as Address,
                abi: GAME_CONFIG_ABI,
                functionName: 'shopTonicDailyLimit',
            }),
        );
}

/** The current limit, or null when it cannot be read. `now` is injectable for tests. */
export async function getShopTonicDailyLimit(now: number = Date.now()): Promise<number | null> {
    if (cachedLimit && now - cachedLimit.readAt < TONIC_LIMIT_CACHE_MS) {
        return cachedLimit.value;
    }
    if (reader === undefined) {
        reader = buildReader();
    }
    if (!reader) {
        return null;
    }
    try {
        const value = await reader();
        cachedLimit = { value, readAt: now };
        return value;
    } catch (error) {
        console.error(`[inventory] could not read GameConfig.shopTonicDailyLimit: ${(error as Error).message}`);
        return null;
    }
}

/** Test hook: forget the reader and the cached value, optionally swapping the reader. */
export function resetShopTonicLimit(next?: LimitReader | null): void {
    reader = next === undefined ? undefined : next;
    cachedLimit = null;
}
