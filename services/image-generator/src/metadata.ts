/**
 * ERC-721 metadata document. Shape follows the OpenSea metadata standard, which
 * is what every marketplace and wallet actually reads.
 *
 * Split into visual attributes (fixed for the life of the pet, derived from DNA)
 * and progress attributes (level, record, which change as the pet is played).
 * Only the visual half determines the image, so a pet levelling up must not
 * change its art; putting both in one document is fine, but the distinction is
 * why `level` is absent from the image cache key.
 */

import type { OnChainPet } from './chain.js';
import type { ComposedPet } from './composedPipeline.js';
import type { PetProgress } from './progress.js';
import { summarisePet } from './prompt.js';
import {
    ANIMAL_NAMES,
    BODY_NAMES,
    derivePetVisualTraits,
    describePetVisualTraits,
    digitPair,
    ELEMENT_NAMES,
    RANGE_NAMES,
    STAT_GENE_PAIRS,
    TEMPERAMENT_NAMES,
    TIER_NAMES,
} from './traits.js';

export interface MetadataAttribute {
    trait_type: string;
    value: string | number;
    display_type?: string;
}

export interface PetMetadata {
    name: string;
    description: string;
    image: string;
    external_url?: string;
    attributes: MetadataAttribute[];
}

export interface MetadataOptions {
    /** Absolute URL of the pet's image. */
    imageUrl: string;
    /** Optional link to the pet's page in the game. */
    externalUrl?: string;
}

export const buildPetMetadata = (pet: OnChainPet, options: MetadataOptions): PetMetadata => {
    const traits = derivePetVisualTraits({
        dna: pet.dna,
        rarity: pet.rarity,
        ...(pet.speciesId === undefined ? {} : { speciesId: pet.speciesId }),
    });

    const attributes: MetadataAttribute[] = [
        ...describePetVisualTraits(traits).map((t) => ({ trait_type: t.trait, value: t.value })),
        { trait_type: 'Level', value: pet.level, display_type: 'number' },
        { trait_type: 'Generation', value: pet.generation, display_type: 'number' },
        // Only for chains that still keep a battle record on chain. Emitting 0-0
        // for a chain that stopped writing one would state a record as fact when
        // the real one lives in the backend and is not readable from here.
        ...(pet.winCount === undefined
            ? []
            : [{ trait_type: 'Wins', value: pet.winCount, display_type: 'number' } as const]),
        ...(pet.lossCount === undefined
            ? []
            : [{ trait_type: 'Losses', value: pet.lossCount, display_type: 'number' } as const]),
    ];

    return {
        name: pet.name || `Pet #${pet.tokenId}`,
        description: summarisePet(traits),
        image: options.imageUrl,
        ...(options.externalUrl ? { external_url: options.externalUrl } : {}),
        attributes,
    };
};

const GENE_NAMES = ['HP', 'ATK', 'DEF', 'INT', 'MDEF', 'SPD'] as const;
const TRAINED_KEYS = ['hp', 'atk', 'def', 'int', 'mdef', 'spd'] as const;

/**
 * A 3.0 pet's metadata. Its picture is composed (compose.ts) and its frame follows its current
 * tier, so the document names both tiers, and the image link carries the current one: when a
 * pet trains up a tier, a marketplace told to refresh (PetCore.refreshMetadata) finds a new link
 * and fetches the new picture rather than serving the one it cached.
 *
 * Level, record, Bond and trained genes come from the backend (progress.ts), since a 3.0 pet's
 * progress lives off chain. Without them the document reports what the chain knows and leaves
 * the rest out, rather than stating zeros the backend never claimed.
 */
export const buildComposedPetMetadata = (
    pet: OnChainPet,
    composed: ComposedPet,
    progress: PetProgress | null,
    options: MetadataOptions,
): PetMetadata => {
    const { traits, currentTier, birthTier, bornFable } = composed;
    const animal = ANIMAL_NAMES[traits.body]![traits.animal]!;
    const element = ELEMENT_NAMES[traits.element]!;
    const genes = STAT_GENE_PAIRS.map((pair, i) =>
        Number(digitPair(pet.dna, pair)) + (progress?.trainedGenes?.[TRAINED_KEYS[i]!] ?? 0));

    const attributes: MetadataAttribute[] = [
        { trait_type: 'Animal', value: animal },
        { trait_type: 'Element', value: element },
        { trait_type: 'Body', value: BODY_NAMES[traits.body]! },
        { trait_type: 'Tier', value: TIER_NAMES[currentTier - 1]! },
        { trait_type: 'Birth Tier', value: TIER_NAMES[birthTier - 1]! },
        ...(bornFable ? [{ trait_type: 'Born Fable', value: 'Yes' }] : []),
        { trait_type: 'Range', value: RANGE_NAMES[traits.range]! },
        { trait_type: 'Temperament', value: TEMPERAMENT_NAMES[traits.temperament]! },
        { trait_type: 'Level', value: progress?.level ?? pet.level, display_type: 'number' },
        { trait_type: 'Generation', value: pet.generation, display_type: 'number' },
        ...GENE_NAMES.map((name, i) => ({ trait_type: `${name} Gene`, value: genes[i]!, display_type: 'number' })),
        ...(progress?.bond == null ? [] : [{ trait_type: 'Bond', value: progress.bond, display_type: 'number' }]),
        ...(progress ? [
            { trait_type: 'Wins', value: progress.winCount, display_type: 'number' },
            { trait_type: 'Losses', value: progress.lossCount, display_type: 'number' },
        ] : []),
    ];

    const tierLine = currentTier === birthTier
        ? TIER_NAMES[currentTier - 1]!
        : `${TIER_NAMES[currentTier - 1]!}, born ${TIER_NAMES[birthTier - 1]!}`;
    return {
        name: pet.name || `Pet #${pet.tokenId}`,
        description: `${element} ${animal}, ${tierLine}.`,
        image: options.imageUrl,
        ...(options.externalUrl ? { external_url: options.externalUrl } : {}),
        attributes,
    };
};
