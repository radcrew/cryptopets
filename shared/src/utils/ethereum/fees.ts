/**
 * The level-scaled fees the EVM contracts charge, written once so the price a screen shows and
 * the value a transaction sends cannot drift apart. Each mirrors its contract exactly, integer
 * division included.
 */

/** PetCore.levelUp: `levelUpFee × (100 + (level - 1)²) / 100`, so a level-1 pet pays the base fee. */
export const levelUpCost = (baseFee: bigint, level: number): bigint => {
    const diff = BigInt(Math.max(level - 1, 0));
    return (baseFee * (100n + diff * diff)) / 100n;
};

/** GameLogic.train: `trainFee × (100 + 2 × level) / 100`, about 1× at level 1 and 3× at level 100. */
export const trainCost = (baseFee: bigint, level: number): bigint => (baseFee * BigInt(100 + 2 * level)) / 100n;
