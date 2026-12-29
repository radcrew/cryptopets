import { type GeneSet, STAT_GENE_PAIRS, STAT_GENES } from '../progression/genes';

import { type Attrs, digitPair, toUint16 } from './dna';
import type { Range, Temperament } from './team';

/**
 * Attributes 2.0: how a pet's stats are resolved under ruleset layout 4
 * (docs/battle-protocol.md §F, "Attributes 2.0: ruleset layout 4").
 *
 * That section is the specification, and indexer-go's attrs.go implements it independently;
 * contracts/test-vectors/attributes.json holds the two together. Every value is an unsigned
 * integer and every division rounds down, so the arithmetic runs on bigints exactly as
 * `extract` does.
 *
 * Layouts 1 to 3 never come through here. A battle fought under them resolves its stats with
 * `extract`, as it always has, so every receipt signed under them replays unchanged.
 */

/** The Attributes 2.0 values a layout 4 ruleset carries, in their canonical encoding order. */
export interface AttributesConfig {
    /** The lowest gene total of tiers 2 to 7: six values, ascending. */
    tierCuts: readonly number[];
    /** Gene points a pet earns for each level after the first. */
    genePointsPerLevel: number;
    /** The highest any gene can be, birth plus trained. */
    geneMax: number;
    /** The highest Bond. */
    bondMax: number;
    /** Bond a fighter gains from a battle. */
    bondStep: number;
    /** Bond a Loyal fighter gains from a battle. */
    bondLoyalStep: number;
    /** The stat bonus at `bondMax`, in tenths of a percent. */
    bondMaxPermille: number;
    /** Growth per level at Potential 0, in percent. */
    potentialMin: number;
    /** Extra growth at Potential 99, in percent. */
    potentialSpan: number;
    /** The lowest Range gene that is Reach. */
    reachMin: number;
    /** The lowest Range gene that is Ranged. */
    rangedMin: number;
}

/** The launch values: the spec's defaults, which the user's decisions set (Potential 90 to 110). */
export const DEFAULT_ATTRIBUTES_CONFIG: AttributesConfig = {
    tierCuts: [298, 347, 390, 430, 459, 492],
    genePointsPerLevel: 3,
    geneMax: 99,
    bondMax: 1000,
    bondStep: 1,
    bondLoyalStep: 2,
    bondMaxPermille: 50,
    potentialMin: 90,
    potentialSpan: 20,
    reachMin: 60,
    rangedMin: 90,
};

/** DNA pair of each non-stat Attributes 2.0 gene, matching DnaLib.sol. */
export const RANGE_PAIR = 9;
export const POTENTIAL_PAIR = 10;
export const TEMPERAMENT_PAIR = 11;

/** Temperament for `pair(11) % 5` equal to 0, 1, 2, 3 or 4. */
export const TEMPERAMENTS: readonly Temperament[] = ['brave', 'clever', 'wild', 'steady', 'loyal'];

/** The per-tier step of the stat multiplier, in tenths of a percent. Fixed by the spec. */
const TIER_STEP_PERMILLE = 50n;

/** What a layout 4 pet needs for its stats: DNA, level, trained points and Bond. */
export interface AttributesPet {
    dna: bigint;
    level: number;
    trained: GeneSet;
    bond: number;
}

/** A layout 4 pet's resolved stats and the numbers behind them. */
export interface ResolvedAttributes {
    /** HP, ATK, DEF, INT, MDEF and element, before equipment and skills. */
    attrs: Attrs;
    /** SPD, which sets the turn order. Equipment never adds to it. */
    spd: bigint;
    /** Birth gene plus trained points, stat by stat. */
    genes: GeneSet;
    total: number;
    /** The current tier, 1 to 7. */
    tier: number;
    /** Bond's share of the multiplier, in tenths of a percent. */
    bondPermille: number;
    /** `m`: 1000 plus the tier and Bond bonuses, in tenths of a percent. */
    multiplier: number;
    /** `g`: growth per level, in percent. */
    growth: number;
    lvHp: number;
    lv: number;
    range: Range;
    temperament: Temperament;
}

/**
 * The tier a gene total gives: 1, raised to i + 2 for every i (0 to 5) with
 * `total ≥ tierCuts[i]`. Written as the spec words it rather than stopping at the first cut
 * missed; the ruleset refuses cuts that are not ascending, and with ascending cuts the two
 * readings agree.
 */
export function attributesTier(total: number, tierCuts: readonly number[]): number {
    let tier = 1;
    tierCuts.forEach((cut, i) => {
        if (total >= cut) tier = i + 2;
    });
    return tier;
}

/** Melee below `reachMin`, Reach from `reachMin` and below `rangedMin`, Ranged from `rangedMin`. */
export function rangeFromDna(dna: bigint, config: AttributesConfig): Range {
    const gene = Number(digitPair(dna, RANGE_PAIR));
    if (gene < config.reachMin) return 'melee';
    return gene < config.rangedMin ? 'reach' : 'ranged';
}

/** Brave, Clever, Wild, Steady or Loyal for `pair(11) % 5` equal to 0 to 4. */
export function temperamentFromDna(dna: bigint): Temperament {
    return TEMPERAMENTS[Number(digitPair(dna, TEMPERAMENT_PAIR) % 5n)] as Temperament;
}

/** Whether a pet is Loyal (`pair(11) % 5 = 4`), which doubles the Bond it gains. */
export function isLoyal(dna: bigint): boolean {
    return digitPair(dna, TEMPERAMENT_PAIR) % 5n === 4n;
}

/** The Bond a fighter leaves a battle with, winner or loser: `min(bondMax, bond + step)`. */
export function bondAfterBattle(bond: number, dna: bigint, config: AttributesConfig): number {
    const step = isLoyal(dna) ? config.bondLoyalStep : config.bondStep;
    return Math.min(config.bondMax, bond + step);
}

/**
 * Refuses a pet the spec says cannot fight: a gene above `geneMax`, more trained points than
 * its levels earned, or Bond above `bondMax`. The battle is refused rather than played with
 * clamped numbers, because no honest progression produces such a pet.
 */
export function assertAttributesPet(pet: AttributesPet, config: AttributesConfig, label: string): void {
    let spent = 0;
    for (const stat of STAT_GENES) {
        const trained = pet.trained[stat];
        if (!Number.isSafeInteger(trained) || trained < 0) {
            throw new Error(`${label}.trained.${stat} must be a non-negative integer, got ${trained}`);
        }
        const gene = Number(digitPair(pet.dna, STAT_GENE_PAIRS[stat])) + trained;
        if (gene > config.geneMax) {
            throw new Error(`${label}: ${stat} gene ${gene} is above geneMax ${config.geneMax}`);
        }
        spent += trained;
    }
    // A level below 1 earns nothing, never a negative number of points.
    const earned = config.genePointsPerLevel * Math.max(pet.level - 1, 0);
    if (spent > earned) {
        throw new Error(`${label}: ${spent} trained points exceed the ${earned} its level ${pet.level} earned`);
    }
    if (!Number.isSafeInteger(pet.bond) || pet.bond < 0 || pet.bond > config.bondMax) {
        throw new Error(`${label}.bond must be 0-${config.bondMax}, got ${pet.bond}`);
    }
}

/**
 * Resolves a layout 4 pet's stats, exactly as the spec writes them:
 *
 * ```
 * gene(x)  = pair(x) + trained(x)
 * tier     = from the gene total and tierCuts
 * bondPm   = bond · bondMaxPermille / bondMax
 * m        = 1000 + 50 · (tier − 1) + bondPm
 * g        = potentialMin + potentialSpan · pair(10) / 99
 * lvHp     = 6 · level · g / 100,   lv = 2 · level · g / 100
 * HP       = (100 + 4 · gene(HP) + lvHp) · m / 1000
 * ATK..SPD = (10 + gene(x) + lv) · m / 1000
 * ```
 *
 * each stat truncated to 16 bits as `extract` does. Equipment and skills are the caller's next
 * steps, in that order, exactly as in layout 2. Does not validate; `assertAttributesPet` does.
 */
export function resolveAttributes(pet: AttributesPet, config: AttributesConfig): ResolvedAttributes {
    const genes = {} as GeneSet;
    let total = 0;
    for (const stat of STAT_GENES) {
        genes[stat] = Number(digitPair(pet.dna, STAT_GENE_PAIRS[stat])) + pet.trained[stat];
        total += genes[stat];
    }
    const tier = attributesTier(total, config.tierCuts);
    const bondPermille = Number((BigInt(pet.bond) * BigInt(config.bondMaxPermille)) / BigInt(config.bondMax));
    const m = 1000n + TIER_STEP_PERMILLE * BigInt(tier - 1) + BigInt(bondPermille);

    const potential = digitPair(pet.dna, POTENTIAL_PAIR);
    const g = BigInt(config.potentialMin) + (BigInt(config.potentialSpan) * potential) / 99n;
    const level = BigInt(pet.level);
    const lvHp = (6n * level * g) / 100n;
    const lv = (2n * level * g) / 100n;

    const stat = (gene: number) => toUint16(((10n + BigInt(gene) + lv) * m) / 1000n);
    return {
        attrs: {
            hp: toUint16(((100n + 4n * BigInt(genes.hp) + lvHp) * m) / 1000n),
            atk: stat(genes.atk),
            def: stat(genes.def),
            int: stat(genes.int),
            mdef: stat(genes.mdef),
            element: digitPair(pet.dna, 0) % 6n,
        },
        spd: stat(genes.spd),
        genes,
        total,
        tier,
        bondPermille,
        multiplier: Number(m),
        growth: Number(g),
        lvHp: Number(lvHp),
        lv: Number(lv),
        range: rangeFromDna(pet.dna, config),
        temperament: temperamentFromDna(pet.dna),
    };
}
