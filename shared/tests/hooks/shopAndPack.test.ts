import { describe, expect, it } from 'vitest';
import { shopStock, type CatalogItem } from '../../src/hooks/shop/useShop';
import {
    STARTER_PACK_CANCEL_DELAY_S,
    starterPackCancelAt,
    starterPackEligible,
    starterPackPending,
} from '../../src/hooks/pets/useStarterPack';
import { petSpeciesQuery } from '../../src/hooks/pets/usePetSpecies';
import type { ItemDefinition } from '../../src/types/item';

const item = (itemType: string, category: ItemDefinition['category'], rarity: number, slot: number | null = null): ItemDefinition => ({
    itemType,
    key: `item_${itemType}`,
    category,
    slot,
    rarity,
    effect: null,
    name: `Item ${itemType}`,
    description: '',
});

describe('shopStock', () => {
    const catalog: CatalogItem[] = [
        { item: item('3', 'equipment', 5, 0), shopTonic: false },
        { item: item('1', 'equipment', 1, 0), shopTonic: false },
        { item: item('100', 'consumable', 1), shopTonic: false },
        { item: item('103', 'consumable', 3), shopTonic: true },
        { item: item('102', 'consumable', 2), shopTonic: true },
        { item: item('20', 'equipment', 2, 2), shopTonic: false },
        { item: item('200', 'collectible', 2), shopTonic: false },
    ];

    it('lists only the items priced above zero, tonics first, then gear by slot and rarity', () => {
        const prices = [8000000000000000n, 500000000000000n, 0n, 3500000000000000n, 1000000000000000n, 1000000000000000n, undefined];
        expect(shopStock(catalog, prices).map((s) => s.item.itemType)).toEqual(['102', '103', '1', '3', '20']);
    });

    it('carries each price with its item', () => {
        const stock = shopStock(catalog, [0n, 0n, 0n, 0n, 1000000000000000n, 0n, 0n]);
        expect(stock).toHaveLength(1);
        expect(stock[0]).toMatchObject({ shopTonic: true, price: 1000000000000000n });
    });

    it('sells nothing while prices are loading', () => {
        expect(shopStock(catalog, [])).toEqual([]);
    });
});

describe('starter pack rules', () => {
    it('is only for a wallet that has never minted and has nothing pending', () => {
        expect(starterPackEligible(0n, 0n)).toBe(true);
        expect(starterPackEligible(1n, 0n)).toBe(false);
        expect(starterPackEligible(0n, 1n)).toBe(false);
        expect(starterPackEligible(undefined, 0n)).toBeUndefined();
    });

    it('reads three pending mints on a fresh wallet as a pack waiting to hatch', () => {
        expect(starterPackPending(0n, 3n)).toBe(true);
        expect(starterPackPending(0n, 1n)).toBe(false);
        expect(starterPackPending(3n, 0n)).toBe(false);
    });

    it('lets a pack be cancelled 24 hours after it was requested', () => {
        expect(STARTER_PACK_CANCEL_DELAY_S).toBe(86_400);
        expect(starterPackCancelAt(1_000)).toBe(87_400);
    });
});

describe('petSpeciesQuery', () => {
    it('asks for each pet by id in one request', () => {
        const query = petSpeciesQuery(['7', '12']);
        expect(query).toContain('p0: pet(chain: $chain, id: "7") { id speciesId }');
        expect(query).toContain('p1: pet(chain: $chain, id: "12") { id speciesId }');
    });
});
