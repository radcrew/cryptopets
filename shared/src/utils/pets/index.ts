export { mapEvmPet, type EvmRawPet } from './mapEvmPet';
export { mapSolanaPet, type SolanaPetAccountRow } from './mapSolanaPet';
export { getItemRarityColor, getItemRarityName, getRarityColor, getRarityName, isPetReadyAt } from './cosmetics';
export { getPetSkill, type PetSkill } from './skills';
export { servedSpeciesId } from './servedSpeciesId';
export { PET_ELEMENT_NAMES, petKindName } from './kindName';
export {
    achievementsOf,
    bestiaryOf,
    BESTIARY_KINDS,
    BESTIARY_SIZE,
    BESTIARY_SKILLS,
    trainerTotals,
    type Achievement,
    type AchievementId,
    type Bestiary,
    type BestiaryEntry,
    type ProgressRecord,
} from './progression';
export { petArtUrl, type PetArtIdentity } from './petArtUrl';
export { hasKnownSpecies, PET_ANIMALS, PET_FEATURES, PET_PERSONAS, petVisualTraits, type PetVisualInput, type PetVisualTraits } from './visualTraits';
export { getReadyPets as getReadyPetsUnified, type ReadyPet } from './readyPets';
export {
    chainLevelOf,
    MAX_PET_LEVEL,
    nameByteLength,
    PET_NAME_MAX_BYTES,
    PET_NAME_MAX_CHARS,
    petNameProblem,
    renameBlockReason,
    trainPrice,
    type OwnPet,
} from './actions';
export { NoActiveChainError } from './errors';
export { battleStats, usesAttributes, type BattleStats, type StatPet } from './battleStats';
export {
    BOND_MAX,
    BOND_MAX_PERMILLE,
    bondBonusPercent,
    emptyGenes,
    GENE_MAX,
    STAT_GENES,
    type GeneSet,
    type StatGene,
    nextTierCut,
    petGrowth,
    planGeneSpend,
    roomFor,
    type GrowthRow,
    type PetGrowth,
    type SpendPlan,
} from './growth';
/**
 * Canonical wallet-address normalization, re-exported from the MIT protocol package so
 * clients compare accounts the same way the backend groups and hashes them.
 *
 * Shape-based, so it needs no chain argument: EVM addresses fold to lowercase, base58
 * Solana pubkeys pass through untouched. Comparing two accounts with `toLowerCase()`
 * instead would let two distinct Solana pubkeys read as the same player.
 */
export { normalizeAccount } from '@cryptopets/protocol';
