import { createWalletClient, defineChain, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { env } from '@config/env';

/**
 * Tells marketplaces a 3.0 pet's picture changed.
 *
 * The image service composes a pet's NFT picture by its current tier, so a gene allocation that
 * raises the tier changes the picture. Marketplaces cache metadata, and refetch it when PetCore
 * emits ERC-4906's `MetadataUpdate`, which only its `metadataUpdater` can ask for. The metadata's
 * image link carries the tier, so a refetch finds a new link and the new picture.
 *
 * Best effort by design: the allocation is already saved and is what matters. A missing setting
 * or a failed call is logged, and the next allocation, or an operator's `refreshAllMetadata`,
 * catches the picture up.
 */

const PET_CORE_REFRESH_ABI = [
    {
        type: 'function',
        name: 'refreshMetadata',
        stateMutability: 'nonpayable',
        inputs: [{ name: 'ids', type: 'uint256[]' }],
        outputs: [],
    },
] as const;

export type RefreshMetadata = (petId: string) => Promise<Hex>;

let cached: RefreshMetadata | null | undefined;

/** The configured refresher, or null when refreshing is off or not fully configured. */
export function getMetadataRefresher(): RefreshMetadata | null {
    if (cached === undefined) {
        cached = build();
    }
    return cached;
}

/** For tests: forget the refresher built from an earlier environment. */
export function resetMetadataRefresher(): void {
    cached = undefined;
}

function build(): RefreshMetadata | null {
    const { enabled, rpcUrl, privateKey, chainId, petCoreAddress } = env.metadataUpdater;
    if (!enabled) {
        return null;
    }
    if (!rpcUrl || !privateKey || !chainId || !petCoreAddress) {
        console.error(
            '[metadata-refresh] METADATA_UPDATER_ENABLED is set but METADATA_UPDATER_RPC_URL/PRIVATE_KEY/CHAIN_ID/PETCORE_ADDRESS are not all present; refreshes stay off',
        );
        return null;
    }
    const chain = defineChain({
        id: chainId,
        name: `chain-${chainId}`,
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrls: { default: { http: [rpcUrl] } },
    });
    const wallet = createWalletClient({ account: privateKeyToAccount(privateKey), chain, transport: http(rpcUrl) });
    return (petId) =>
        wallet.writeContract({
            address: petCoreAddress,
            abi: PET_CORE_REFRESH_ABI,
            functionName: 'refreshMetadata',
            args: [[BigInt(petId)]],
            chain,
            account: wallet.account,
        });
}

/**
 * Asks for a refresh when `after` is a higher tier than `before`, without waiting and without
 * ever throwing: the caller's response does not depend on it.
 */
export function refreshIfTierRose(
    petId: string,
    before: number | null,
    after: number | null,
    refresher: RefreshMetadata | null = getMetadataRefresher(),
): void {
    if (!refresher || before === null || after === null || after <= before) {
        return;
    }
    void refresher(petId).then(
        (hash) => console.log(`[metadata-refresh] pet ${petId} rose from tier ${before} to ${after}; refreshMetadata sent (${hash})`),
        (error: unknown) =>
            console.error(
                `[metadata-refresh] pet ${petId} rose from tier ${before} to ${after}, but refreshMetadata failed:`,
                error instanceof Error ? error.message : error,
            ),
    );
}
