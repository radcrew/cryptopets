type PetLike = {
    dna: bigint;
    level: number;
    winCount: number;
    rarity: number;
    /** v2 XP toward the next level (threshold = 100 × level); absent on v1/Solana. */
    xp?: number;
    /** v2 breeding generation; absent on v1/Solana. */
    generation?: number;
};

type BattlePetLike = {
    level: number;
    winCount: number;
    lossCount: number;
};

/**
 * A pet's element, 0 to 5: DNA pair 0 (its last two digits) modulo 6. This is how the art
 * service and the contract read it. Pair 0 is drawn from 0 to 95, so each element is equally
 * likely; the whole DNA modulo 6 would disagree with the picture for most pets.
 */
export const petElementIndex = (dna: bigint): number => Number((dna % 100n) % 6n);

export const getPetElement = (dna: bigint): string => {
    const elements = ['fire', 'water', 'electric', 'nature', 'shadow', 'cosmic'];
    return elements[petElementIndex(dna)];
};

/** The emoji for a pet's element, used where there is no picture. */
export const getPetAvatar = (dna: bigint): string => {
    const avatars = ['🦊', '🐉', '🐈', '🐇', '🐺', '🦉'];
    return avatars[petElementIndex(dna)];
};

/** XP threshold to reach the next level (PetCore: 100 × current level). */
const xpThreshold = (level: number): number => 100 * Math.max(1, level);

export const getXpPercent = (pet: PetLike): number => {
    // v2: real XP toward the next level. Fall back to the synthetic estimate
    // when the chain doesn't surface xp (v1/Solana).
    if (pet.xp != null) {
        return Math.max(0, Math.min(100, (pet.xp / xpThreshold(pet.level)) * 100));
    }
    const value = pet.level * 12 + pet.winCount * 18 + pet.rarity * 10;
    return Math.max(0, Math.min(100, value % 101));
};

export const getXpNumbers = (pet: PetLike) => {
    if (pet.xp != null) {
        return { xpCurrent: pet.xp, xpMax: xpThreshold(pet.level) };
    }
    const xpMax = Math.max(300, pet.level * 80 + 400);
    const xpCurrent = Math.floor((getXpPercent(pet) / 100) * xpMax);
    return { xpCurrent, xpMax };
};

export const getGeneration = (dna: bigint): number => {
    return Number(dna % 3n) + 1;
};

export const getPetProperties = (pet: Pick<PetLike, 'dna'>) => {
    const dna = Number(pet.dna % 10000n);
    const seedA = Math.floor(dna / 3);
    const seedB = Math.floor(dna / 5);
    const seedC = Math.floor(dna / 7);

    return {
        life: 60 + (dna % 41),
        attack: 25 + (seedA % 51),
        defense: 20 + (seedB % 61),
        intelligence: 20 + (seedC % 61),
    };
};

export const getPropertyEmoji = (key: string): string => {
    const emojiMap: Record<string, string> = {
        life: '❤️',
        attack: '⚔️',
        defense: '🛡️',
        intelligence: '🧠',
    };
    return emojiMap[key] ?? '✨';
};

export const getLifePercent = (pet?: BattlePetLike): number => {
    if (!pet) return 0;
    const base = 50 + pet.level * 3 + pet.winCount * 4 - pet.lossCount * 2;
    return Math.max(10, Math.min(100, base));
};
