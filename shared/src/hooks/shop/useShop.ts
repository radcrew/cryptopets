import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePublicClient, useReadContracts, useWriteContract } from 'wagmi';
import { useApiClient } from '../../contexts/ApiClientContext';
import { useAuth } from '../../contexts/AuthContext';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { ITEM_FIELDS, inventoryQueryKey, toItemDefinition, type WireItem } from '../inventory/useInventory';
import type { ItemDefinition } from '../../types/item';

/**
 * The item shop (ItemShop): catalog items sold for ETH, minted straight into the buyer's
 * wallet through ItemCore.
 *
 * The contract keeps no list of what it sells, only `priceOf(itemType)`, and an item is on
 * sale exactly when its price is above zero. So the stall is the catalog the backend serves,
 * each item's price read from the chain, and the items priced at zero left out. The prices
 * the owner sets are the only stock list there is.
 */

const CATALOG_QUERY = `
    query ItemCatalog {
        itemCatalog { ${ITEM_FIELDS} shopTonic }
    }
`;

interface CatalogResponse {
    data?: { itemCatalog: (WireItem & { shopTonic: boolean })[] };
    errors?: { message: string }[];
}

/** A catalog item, and whether it is a shop tonic, which a pet may drink three a day of. */
export interface CatalogItem {
    item: ItemDefinition;
    shopTonic: boolean;
}

/** An item on sale, with its price in wei for one. */
export interface ShopItem extends CatalogItem {
    price: bigint;
}

export function itemCatalogQueryKey(baseURL: string): unknown[] {
    return ['itemCatalog', baseURL];
}

/**
 * Pairs the catalog with the prices read for it, keeping only what is on sale: tonics first,
 * then gear by slot and rarity, then anything else by token id. Prices that have not loaded
 * (undefined) or are zero leave the item out.
 */
export function shopStock(catalog: readonly CatalogItem[], prices: readonly (bigint | undefined)[]): ShopItem[] {
    const rank = (c: CatalogItem) => (c.shopTonic ? 0 : c.item.category === 'equipment' ? 1 : 2);
    return catalog
        .flatMap((c, i) => {
            const price = prices[i];
            return price !== undefined && price > 0n ? [{ ...c, price }] : [];
        })
        .sort(
            (a, b) =>
                rank(a) - rank(b) ||
                (a.item.slot ?? 0) - (b.item.slot ?? 0) ||
                a.item.rarity - b.item.rarity ||
                Number(a.item.itemType) - Number(b.item.itemType),
        );
}

/**
 * The whole item catalog. It is public content, but `/graphql` takes only signed-in requests,
 * so it waits for a session: asked before one, it failed three times and kept that error.
 */
export const useItemCatalog = () => {
    const apiClient = useApiClient();
    const { isAuthenticated } = useAuth();
    const baseURL = apiClient.defaults.baseURL ?? '';
    return useQuery({
        queryKey: itemCatalogQueryKey(baseURL),
        enabled: isAuthenticated,
        staleTime: 5 * 60_000,
        queryFn: async (): Promise<CatalogItem[]> => {
            const { data } = await apiClient.post<CatalogResponse>('/graphql', { query: CATALOG_QUERY });
            if (data.errors?.length) throw new Error(data.errors.map((e) => e.message).join('; '));
            return (data.data?.itemCatalog ?? []).map(({ shopTonic, ...item }) => ({
                item: toItemDefinition(item),
                shopTonic: Boolean(shopTonic),
            }));
        },
    });
};

export interface UseShopStockResult {
    /** Items on sale, in the stall's order. */
    stock: ShopItem[];
    /** False when this deployment has no ItemShop configured. */
    isOpen: boolean;
    isLoading: boolean;
    error: Error | null;
    refetch(): void;
}

/** The items on sale now: the catalog, with `priceOf` read for every item in one batch. */
export const useShopStock = (): UseShopStockResult => {
    const { evm } = usePetsConfig();
    const shop = evm?.itemShop;
    const catalog = useItemCatalog();
    const items = useMemo(() => catalog.data ?? [], [catalog.data]);

    const prices = useReadContracts({
        // The chain id rides on every contract, since a batch without it is read on whatever
        // chain the wallet happens to be on.
        contracts: items.map((c) => ({
            address: shop?.address,
            abi: shop?.abi ?? [],
            functionName: 'priceOf',
            args: [BigInt(c.item.itemType)],
            chainId: evm?.chainId,
        })),
        query: { enabled: Boolean(shop?.address) && items.length > 0 },
    });

    const stock = useMemo(
        () =>
            shopStock(
                items,
                items.map((_, i) => {
                    const entry = prices.data?.[i];
                    return entry?.status === 'success' ? (entry.result as bigint) : undefined;
                }),
            ),
        [items, prices.data],
    );

    return {
        stock,
        isOpen: Boolean(shop?.address),
        isLoading: catalog.isLoading || prices.isLoading,
        error: (catalog.error as Error | null) ?? (prices.error as Error | null) ?? null,
        refetch: () => {
            void catalog.refetch();
            void prices.refetch();
        },
    };
};

export interface UseBuyItemResult {
    /** Buys `quantity` of an item at `price` each and waits for the transaction to land. */
    buy(item: ShopItem, quantity?: number): Promise<void>;
    /** The item being bought, while one is. */
    buying: string | null;
    error: Error | null;
    reset(): void;
}

/**
 * Buying from the shop: one `buy(itemType, quantity)` paying `priceOf × quantity`. ItemShop
 * mints the item to the buyer in the same transaction, and the bag shows it once the indexer
 * reads the mint, so the bag is invalidated here and refreshes when that lands.
 */
export const useBuyItem = (): UseBuyItemResult => {
    const { evm } = usePetsConfig();
    const shop = evm?.itemShop;
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    const publicClient = usePublicClient({ chainId: evm?.chainId });
    const write = useWriteContract();
    const [buying, setBuying] = useState<string | null>(null);
    const [error, setError] = useState<Error | null>(null);

    const buy = async (item: ShopItem, quantity = 1) => {
        if (!shop?.address) throw new Error('The shop is not open on this deployment');
        setError(null);
        setBuying(item.item.itemType);
        try {
            const hash = await write.writeContractAsync({
                address: shop.address,
                abi: shop.abi,
                functionName: 'buy',
                args: [BigInt(item.item.itemType), BigInt(quantity)],
                value: item.price * BigInt(quantity),
                chainId: evm?.chainId,
            } as unknown as Parameters<typeof write.writeContractAsync>[0]);
            if (publicClient) {
                const receipt = await publicClient.waitForTransactionReceipt({ hash });
                if (receipt.status === 'reverted') throw new Error('The purchase was mined but reverted, so nothing was bought.');
            }
            void queryClient.invalidateQueries({ queryKey: inventoryQueryKey(apiClient.defaults.baseURL ?? '', 'evm') });
        } catch (err) {
            setError(err as Error);
            throw err;
        } finally {
            setBuying(null);
        }
    };

    return { buy, buying, error, reset: () => setError(null) };
};
