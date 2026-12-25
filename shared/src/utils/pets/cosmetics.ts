import type { PetChain } from '../../types/pet';

/**
 * Pet tiers on EVM, 1 to 7, as GameLogic 3.0 sets them from the six-gene total. Mythic sits
 * between Epic and Legendary, and Fable above Legendary.
 */
const PET_TIER_COLORS: Record<number, string> = {
    1: '#8B4513',
    2: '#C0C0C0',
    3: '#FFD700',
    4: '#FF69B4',
    5: '#DC143C',
    6: '#8A2BE2',
    7: '#E6E0FF',
};

const PET_TIER_NAMES: Record<number, string> = {
    1: 'Common',
    2: 'Uncommon',
    3: 'Rare',
    4: 'Epic',
    5: 'Mythic',
    6: 'Legendary',
    7: 'Fable',
};

/**
 * The older five-step scale, where 5 is Legendary. Solana pets still use it, because the Solana
 * program is frozen at five tiers, and so does every item in the catalog.
 */
const CLASSIC_COLORS: Record<number, string> = {
    1: '#8B4513',
    2: '#C0C0C0',
    3: '#FFD700',
    4: '#FF69B4',
    5: '#8A2BE2',
};

const CLASSIC_NAMES: Record<number, string> = {
    1: 'Common',
    2: 'Uncommon',
    3: 'Rare',
    4: 'Epic',
    5: 'Legendary',
};

const scaleFor = (chain?: PetChain | null) => (chain === 'solana' ? 'classic' : 'tiers');

/** A pet's tier colour. Pass the pet's chain: a Solana pet's 5 is Legendary, an EVM pet's is Mythic. */
export const getRarityColor = (rarity: number, chain?: PetChain | null): string =>
    (scaleFor(chain) === 'classic' ? CLASSIC_COLORS : PET_TIER_COLORS)[rarity] ?? '#8B4513';

/** A pet's tier name. Pass the pet's chain: a Solana pet's 5 is Legendary, an EVM pet's is Mythic. */
export const getRarityName = (rarity: number, chain?: PetChain | null): string =>
    (scaleFor(chain) === 'classic' ? CLASSIC_NAMES : PET_TIER_NAMES)[rarity] ?? 'Unknown';

/** An item's rarity colour, on the catalog's five-step scale. */
export const getItemRarityColor = (rarity: number): string => CLASSIC_COLORS[rarity] ?? '#8B4513';

/** An item's rarity name, on the catalog's five-step scale. */
export const getItemRarityName = (rarity: number): string => CLASSIC_NAMES[rarity] ?? 'Unknown';

export const isPetReadyAt = (readyAt: number): boolean => readyAt <= Date.now() / 1000;
