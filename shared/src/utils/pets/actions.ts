import type { Pet, PetChain } from '../../types/pet';
import { levelUpCost } from '../ethereum/fees';

/**
 * The rules the paid pet actions (level up, train, rename, and the names given at a mint or a
 * breed) are checked against, written once so the web app and the mobile app price and gate them
 * exactly as the chain does. A screen that checks against anything else offers an action the
 * transaction then reverts.
 */

/**
 * The highest level a pet can reach. Both chains hold it as a setting rather than a constant
 * (`GameConfig.maxLevel` on EVM, `GlobalState.max_level` on Solana), and neither client reads it
 * yet, so this is the value both are deployed with: `maxLevel = 100` in `GameConfig.sol` and
 * `DEFAULT_MAX_LEVEL` in the Solana program's `state/global.rs`.
 */
export const MAX_PET_LEVEL = 100;

/**
 * How many bytes a pet's name may take: `GameConfig.maxNameLength` on EVM and
 * `PetAccount::MAX_NAME_LEN` on Solana are both 32. Bytes, not characters, so a name in a
 * script outside Latin reaches the limit sooner than its length suggests.
 */
export const PET_NAME_MAX_BYTES = 32;

/** How many characters a name field takes, for the counter beside it. The chains count bytes. */
export const PET_NAME_MAX_CHARS = 20;

/**
 * A pet as the player's own list carries it. `chainLevel` is the level the chain holds, which is
 * the one every paid action reads; `level` may be the higher level its battles earned, merged in
 * from the backend (`useBattleProgress`). Absent where no progression was merged, when the two
 * are the same.
 */
export type OwnPet = Pet & { chainLevel?: number };

/** The level the chain holds for this pet, which prices and gates every paid action on it. */
export const chainLevelOf = (pet: OwnPet): number => pet.chainLevel ?? pet.level;

/**
 * What a level-up costs, as the transaction will send it. PetCore scales its fee with the level
 * (`levelUpCost`); the Solana program charges its flat `level_up_fee_lamports` at every level.
 */
export const levelUpPrice = (chain: PetChain | null | undefined, baseFee: bigint, chainLevel: number): bigint =>
    chain === 'solana' ? baseFee : levelUpCost(baseFee, chainLevel);

/**
 * Why a paid level-up cannot help this pet now, in plain words, or null when it can. A pet at the
 * cap is refused by both chains. A pet whose battles took it above its level on chain would pay
 * to raise a number nobody sees, because the backend keeps the higher of the two.
 */
export const levelUpBlockReason = (pet: OwnPet): string | null => {
    const chainLevel = chainLevelOf(pet);
    if (chainLevel >= MAX_PET_LEVEL) {
        return `${pet.name} is at the highest level there is, ${MAX_PET_LEVEL}.`;
    }
    if (pet.level > chainLevel) {
        return `${pet.name} is level ${pet.level} from battles. A paid level-up raises the level kept on chain, which is ${chainLevel}, so it would not change anything yet.`;
    }
    return null;
};

/** Why this pet cannot be renamed yet, or null when it can: the chain checks its own level. */
export const renameBlockReason = (pet: OwnPet, minLevel: number): string | null => {
    const chainLevel = chainLevelOf(pet);
    if (chainLevel >= minLevel) return null;
    if (pet.level >= minLevel) {
        return `Renaming needs level ${minLevel} on chain. ${pet.name} is level ${pet.level} from battles, but level ${chainLevel} on chain, which a paid level-up raises.`;
    }
    return `Renaming needs a level ${minLevel} pet. Level ${pet.name} up first.`;
};

/** How many bytes a name takes once encoded, which is what both chains measure. */
export const nameByteLength = (name: string): number => new TextEncoder().encode(name).length;

/**
 * Why a name cannot be given, or null when it can: too short for the field's rule, or longer than
 * the 32 bytes the chains store. Checked on the trimmed name, which is what is sent.
 */
export const petNameProblem = (name: string, minChars = 1): string | null => {
    const trimmed = name.trim();
    if (trimmed.length < minChars) {
        return minChars <= 1 ? 'Give it a name.' : `A name needs at least ${minChars} letters.`;
    }
    if (nameByteLength(trimmed) > PET_NAME_MAX_BYTES) {
        return 'That name is too long to keep on chain. Try a shorter one.';
    }
    return null;
};
