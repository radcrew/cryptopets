import { type AttributesConfig, DEFAULT_ATTRIBUTES_CONFIG } from '../combat/attrs';
import { assertItemEffect, DEFAULT_EFFECT_CONFIG, EFFECT_CONFIG_FIELDS, type EffectConfig, type ItemEffect } from '../combat/effects';
import { DEFAULT_SKILL_CONFIG, type SkillConfig } from '../combat/skills';
import { DEFAULT_TEAM_CONFIG, type TeamConfig } from '../combat/team';
import { MAX_ROUNDS } from '../combat/sim';
import { DEFAULT_MAX_LEVEL } from '../combat/xp';
import { assertSupportedSchemaVersion } from '../domain/schemaVersions';

/**
 * What one item type does to a pet's attributes (roadmap §4).
 *
 * Part of the ruleset rather than a separate artifact, so a rebalance changes
 * `rulesetHash` on its own. That is the mechanism §4 asks for: outstanding defence
 * authorizations are bound to the hash, so re-pricing a sword invalidates consent given
 * under the old numbers instead of silently re-interpreting it.
 *
 * Only equipment appears here. A potion or a badge cannot change a fight, and listing
 * one would make adding a collectible invalidate every player's consent for nothing.
 */
export interface ItemModifier {
    /** ERC-1155 token id. */
    itemType: bigint;
    /** Equip slot 0-2, matching ItemCore.SLOT_*. */
    slot: number;
    hp: number;
    atk: number;
    def: number;
    int: number;
    mdef: number;
}

/**
 * A versioned, content-addressed statement of the rules a battle was fought under.
 *
 * Every receipt records `rulesetVersion` and `rulesetHash`, and defence consent is
 * bound to the hash. That is what makes "I agreed to the old combat rules" a
 * checkable claim rather than an argument: the rules a battle used are named in the
 * receipt, and the named bundle is published so anyone can replay against exactly
 * those numbers years later (§F, §H).
 *
 * Three kinds of thing live here, and the distinctions matter:
 *
 * - **Parameters the engine reads at runtime**: the skill/balance config and the
 *   level cap. These come from `GameConfig` on chain and are owner-tunable, so they
 *   have to travel with the receipt.
 * - **Engine identity**: `engineId` and `engineVersion`, plus `maxRounds` as a
 *   declared constant. The engine's own code cannot hash itself, so a fight-math
 *   change is recorded by bumping `engineVersion`. That bump is a manual step, and
 *   skipping it is how two different implementations end up claiming one ruleset.
 * - **Content that changes outcomes**: the item catalog (§4). Off-chain and
 *   owner-editable like the balance knobs, and in here for the same reason: a fight it
 *   could have changed has to name the version it ran under.
 */
/** One item type's effect and second bonus (layout 5, docs/battle-protocol.md §F, "Item effects"). */
export interface ItemEffectRow extends ItemEffect {
    /** ERC-1155 token id; must be in `itemCatalog`. */
    itemType: bigint;
}

export interface Ruleset {
    /** Monotonic ruleset version. The number a receipt reports. */
    version: number;
    /** Which engine implements the fight. */
    engineId: string;
    /** Bumped whenever fight math or progression logic changes. */
    engineVersion: number;
    /** Round cap the engine enforces. Declared here so a bundle is self-describing. */
    maxRounds: number;
    /** Skill balance values, sourced from `GameConfig` on chain. */
    skillConfig: SkillConfig;
    /** Level cap, sourced from `GameConfig.maxLevel`. */
    maxLevel: number;
    /**
     * Every combat-affecting item, ordered by `itemType` (schema v2+).
     *
     * Absent or empty on a deployment with no equipment, which is what every version 1
     * ruleset is. The values here are the *declared* effects; a snapshot carries the
     * modifiers actually applied, and a verifier compares the two.
     */
    itemCatalog?: ItemModifier[];
    /**
     * The team rules' tunable values (schema v3+, docs/battle-protocol.md §F).
     *
     * Required from version 3 and refused before it, like the catalog. Inside the hash for
     * the same reason the skill config is: a defender's consent covers how hard a combo
     * hits as much as how hard a crit does. A duel never reads it.
     */
    teamConfig?: TeamConfig;
    /**
     * The Attributes 2.0 values (schema v4+, docs/battle-protocol.md §F, "Attributes 2.0:
     * ruleset layout 4"): tier cuts, gene points, Bond, Potential and Range.
     *
     * Required from version 4 and refused before it, like the team rules. Inside the hash for
     * the same reason: they decide every layout 4 pet's stats, so a defender's consent has to
     * cover them. A layout 4 ruleset is served for duels and team battles alike.
     */
    attributes?: AttributesConfig;
    /**
     * The item effects' caps and durations (schema v5+, docs/battle-protocol.md §F, "Item
     * effects: ruleset layout 5"). Required from version 5 and refused before it.
     */
    effectConfig?: EffectConfig;
    /**
     * Every equipment item's effect, ordered by `itemType` (schema v5+). Each type must be in
     * `itemCatalog`. Inside the hash, so re-tuning an effect asks defenders to consent again.
     */
    itemEffects?: ItemEffectRow[];
    /**
     * Which layout this ruleset was written under. Absent means 1.
     *
     * Same rule as the snapshot's, for the same reason: published bundles predate this
     * field, and re-encoding one at the current version would change the `rulesetHash`
     * every receipt naming it was signed against.
     */
    schemaVersion?: number;
}

/** The engine this package implements. */
export const ENGINE_ID = 'cryptopets-combat-ts';

/**
 * The layout `SOURCE_DEFAULT_RULESET` declares. Absent means 1, for published bundles that
 * predate the field.
 *
 * Held at 2 although this build implements 3, and deliberately: the backend serves this
 * ruleset (plus its item catalog), and defence consent is bound to its hash. Moving it to
 * 3 would cancel every defender's consent on the next deploy, which is the team-battle
 * rollout's job to do on purpose, not a side effect of the code existing.
 */
export const RULESET_SCHEMA_VERSION = 2;

/**
 * The layout that carries the team rules. Pinned rather than read from the registry: layout 4
 * raised the registry's number without changing what a layout 3 ruleset is, and the team
 * rules' published hash must not move with it.
 */
export const TEAM_RULESET_SCHEMA_VERSION = 3;

/** The layout that carries the Attributes 2.0 values (EVM battles under the 3.0 contracts). */
export const ATTRIBUTES_RULESET_SCHEMA_VERSION = 4;

/** The layout that carries the item effects, the Pulse Armory (EVM battles). */
export const EFFECTS_RULESET_SCHEMA_VERSION = 5;

/**
 * Bumped when `src/combat/` changes what a fight or a progression delta produces.
 *
 * Not bumped for refactors that cannot change output, which is exactly the judgement
 * call that makes this dangerous: when in doubt, bump. A missed bump means two
 * implementations disagree while both claim the same `rulesetHash`, and the golden
 * vectors are the only thing that would notice.
 *
 * 2: the engine reads equipment modifiers (roadmap §4). An ungeared fight resolves
 * identically, which the unchanged golden vectors prove, but the engine is no longer the
 * same function of its inputs, so the version moves.
 *
 * Not bumped for team battles (§F). A duel resolves exactly as before, which team.json's
 * one-on-one replays prove, and the team rules are identified by ruleset layout 3: a build
 * without the team engine refuses that layout outright, so no two implementations can
 * disagree under one `rulesetHash`. A later change to how a team fight resolves bumps this.
 *
 * Still 2 for every ruleset before layout 4, and deliberately not bumped in place: it is inside
 * the hash of `SOURCE_DEFAULT_RULESET` and `TEAM_SOURCE_DEFAULT_RULESET`, which the backend
 * serves and defence consent is bound to. Layout 4 declares `ATTRIBUTES_ENGINE_VERSION`.
 */
export const ENGINE_VERSION = 2;

/**
 * The engine version a layout 4 ruleset declares: stats from trained genes, tier, Bond and
 * Potential, and the Speed turn order, all of which change what a fight produces.
 */
export const ATTRIBUTES_ENGINE_VERSION = 3;

/** The engine version a layout 5 ruleset declares: item effects, on the team engine for duels too. */
export const EFFECTS_ENGINE_VERSION = 4;

/**
 * The ruleset this build implements with source defaults.
 *
 * Source defaults, not live values: on chain the skill config and level cap come
 * from `GameConfig` and are owner-tunable, so a deployment builds its ruleset by
 * reading the contract. This constant is the local-development baseline and the
 * thing golden vectors are anchored to.
 */
export const SOURCE_DEFAULT_RULESET: Ruleset = {
    version: 1,
    engineId: ENGINE_ID,
    engineVersion: ENGINE_VERSION,
    maxRounds: MAX_ROUNDS,
    skillConfig: DEFAULT_SKILL_CONFIG,
    maxLevel: DEFAULT_MAX_LEVEL,
    // Empty, and it has to be: the item catalog is content owned by a PolyForm package,
    // and this one is MIT and cannot import it. A deployment builds its ruleset by reading
    // its own catalog, exactly as it already reads skillConfig from GameConfig rather than
    // trusting the constant beside it.
    itemCatalog: [],
    schemaVersion: RULESET_SCHEMA_VERSION,
};

/**
 * The source-default ruleset with the team rules: layout 3 and the launch team
 * configuration. What a deployment serves once team battles roll out, with its own skill
 * values and catalog joined on exactly as it does for `SOURCE_DEFAULT_RULESET`.
 */
export const TEAM_SOURCE_DEFAULT_RULESET: Ruleset = {
    ...SOURCE_DEFAULT_RULESET,
    version: 2,
    teamConfig: DEFAULT_TEAM_CONFIG,
    schemaVersion: TEAM_RULESET_SCHEMA_VERSION,
};

/**
 * The source-default ruleset under Attributes 2.0: layout 4, the speed turn order, and the
 * launch Attributes 2.0 values. What the backend serves for EVM duels and team battles alike
 * once step 5b switches it on, with its own skill values and catalog joined on exactly as for
 * the others. Solana battles stay on the rulesets above.
 */
export const ATTRIBUTES_SOURCE_DEFAULT_RULESET: Ruleset = {
    ...SOURCE_DEFAULT_RULESET,
    version: 3,
    engineVersion: ATTRIBUTES_ENGINE_VERSION,
    teamConfig: { ...DEFAULT_TEAM_CONFIG, turnOrder: 'speed' },
    attributes: DEFAULT_ATTRIBUTES_CONFIG,
    schemaVersion: ATTRIBUTES_RULESET_SCHEMA_VERSION,
};

/**
 * The source-default ruleset with item effects: layout 5, on layout 4's values. Its effect rows
 * are empty for the same reason the catalog is: the catalog is content a deployment joins on.
 */
export const EFFECTS_SOURCE_DEFAULT_RULESET: Ruleset = {
    ...ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    version: 4,
    engineVersion: EFFECTS_ENGINE_VERSION,
    effectConfig: DEFAULT_EFFECT_CONFIG,
    itemEffects: [],
    schemaVersion: EFFECTS_RULESET_SCHEMA_VERSION,
};

/**
 * Field order for `attributes`, which is also its canonical encoding order, with each field's
 * width in bytes. `tierCuts` (six u16) is written before all of them.
 */
export const ATTRIBUTES_CONFIG_FIELDS = [
    ['genePointsPerLevel', 1],
    ['geneMax', 1],
    ['bondMax', 2],
    ['bondStep', 1],
    ['bondLoyalStep', 1],
    ['bondMaxPermille', 2],
    ['potentialMin', 1],
    ['potentialSpan', 1],
    ['reachMin', 1],
    ['rangedMin', 1],
] as const satisfies readonly (readonly [Exclude<keyof AttributesConfig, 'tierCuts'>, 1 | 2])[];

/** Field order for `teamConfig`'s numbers, which is also their canonical encoding order. */
export const TEAM_CONFIG_FIELDS = [
    'comboStepPct',
    'exposePct',
    'auraPct',
    'tailwindBps',
    'longShotPct',
    'temperamentPct',
] as const satisfies readonly (keyof TeamConfig)[];

/** `teamConfig.turnOrder` as one byte. */
export const TURN_ORDER_CODES = { int: 0, speed: 1 } as const;

/** Field order for `skillConfig`, which is also its canonical encoding order. */
export const SKILL_CONFIG_FIELDS = [
    'tankHpMult',
    'shellDefMult',
    'swiftCritBonus',
    'cunningCritCap',
    'furyDmgMult',
    'furyHpThreshold',
    'sageMdefMult',
    'bloodlustBps',
] as const satisfies readonly (keyof SkillConfig)[];

/**
 * Sanity bounds, not game-design opinions.
 *
 * Multipliers are x/100 and must be positive: a zero HP multiplier would produce a
 * pet that cannot exist. Basis-point fields cap at 10000 (100%), since a crit chance
 * above certainty is not a tuning choice, it is a typo. Anything inside these bounds
 * is the owner's call.
 */
const MULTIPLIER_BOUNDS = { min: 1, max: 10000 } as const;
const BPS_BOUNDS = { min: 0, max: 10000 } as const;

const MULTIPLIER_FIELDS: readonly (keyof SkillConfig)[] = [
    'tankHpMult',
    'shellDefMult',
    'furyDmgMult',
    'sageMdefMult',
];

const SAFE_ENGINE_ID_PATTERN = /^[a-z0-9][a-z0-9.-]{0,63}$/;

/** Validates an untrusted ruleset, returning a normalized copy. */
export function assertRuleset(ruleset: Ruleset): Ruleset {
    // Absent means 1, matching the snapshot's rule and for the same reason: bundles
    // published before the item catalog existed are named by receipts already signed.
    const schemaVersion = ruleset.schemaVersion ?? 1;
    assertSupportedSchemaVersion('ruleset', schemaVersion);
    assertPositiveInt(ruleset.version, 'version');
    assertPositiveInt(ruleset.engineVersion, 'engineVersion');
    assertPositiveInt(ruleset.maxRounds, 'maxRounds');
    assertPositiveInt(ruleset.maxLevel, 'maxLevel');

    if (typeof ruleset.engineId !== 'string' || !SAFE_ENGINE_ID_PATTERN.test(ruleset.engineId)) {
        throw new Error(`engineId is not a valid identifier: ${JSON.stringify(ruleset.engineId)}`);
    }
    if (ruleset.maxRounds > 0xffff) {
        throw new Error(`maxRounds must fit in 16 bits, got ${ruleset.maxRounds}`);
    }
    if (ruleset.maxLevel > 0xffff) {
        throw new Error(`maxLevel must fit in 16 bits, got ${ruleset.maxLevel}`);
    }

    const skillConfig = {} as SkillConfig;
    for (const field of SKILL_CONFIG_FIELDS) {
        const value = ruleset.skillConfig?.[field];
        const bounds = MULTIPLIER_FIELDS.includes(field) ? MULTIPLIER_BOUNDS : BPS_BOUNDS;
        if (!Number.isSafeInteger(value) || value < bounds.min || value > bounds.max) {
            throw new Error(
                `skillConfig.${field} must be an integer between ${bounds.min} and ${bounds.max}, got ${value}`,
            );
        }
        skillConfig[field] = value;
    }

    const itemCatalog = assertItemCatalog(ruleset.itemCatalog);
    if (schemaVersion < 2 && itemCatalog.length > 0) {
        // Refused rather than dropped: version 1 has nowhere to put the catalog, so
        // encoding this would publish rules that omit the gear they were meant to price.
        throw new Error('ruleset schema version 1 cannot carry an item catalog; use version 2');
    }
    const teamConfig = assertTeamConfig(ruleset.teamConfig, schemaVersion);
    const attributes = assertAttributesConfig(ruleset.attributes, schemaVersion);
    const effectConfig = assertEffectConfig(ruleset.effectConfig, schemaVersion);
    const itemEffects = assertItemEffects(ruleset.itemEffects, schemaVersion, itemCatalog);

    return {
        version: ruleset.version,
        engineId: ruleset.engineId,
        engineVersion: ruleset.engineVersion,
        maxRounds: ruleset.maxRounds,
        skillConfig,
        maxLevel: ruleset.maxLevel,
        itemCatalog,
        ...(teamConfig && { teamConfig }),
        ...(attributes && { attributes }),
        ...(effectConfig && { effectConfig }),
        ...(itemEffects && { itemEffects }),
        schemaVersion,
    };
}

/** The effect configuration's round counts; every other field is a share, at most 10000. */
const EFFECT_ROUND_FIELDS: readonly (keyof EffectConfig)[] = ['burnRounds', 'healCutRounds', 'stunGapRounds', 'slowRounds', 'breakRounds'];

/** Validates the effect configuration: required from layout 5, refused before it. */
function assertEffectConfig(config: EffectConfig | undefined, schemaVersion: number): EffectConfig | undefined {
    if (schemaVersion < 5) {
        if (config !== undefined) {
            throw new Error(`ruleset schema version ${schemaVersion} cannot carry the effect configuration; use version 5`);
        }
        return undefined;
    }
    if (typeof config !== 'object' || config === null) {
        throw new Error('ruleset schema version 5 requires effectConfig');
    }
    const checked = {} as EffectConfig;
    for (const field of EFFECT_CONFIG_FIELDS) {
        const value = config[field];
        const rounds = EFFECT_ROUND_FIELDS.includes(field);
        const min = rounds ? 1 : 0;
        const max = rounds ? MAX_ROUNDS : 10000;
        if (!Number.isSafeInteger(value) || value < min || value > max) {
            throw new Error(`effectConfig.${field} must be an integer between ${min} and ${max}, got ${value}`);
        }
        checked[field] = value;
    }
    return checked;
}

/**
 * Validates the item effect rows: required from layout 5 (an empty list is fine), refused
 * before it. Rows ascend by item type, and each type must be in the catalog, so an effect can
 * never be served for an item the equipment check does not know.
 */
function assertItemEffects(rows: ItemEffectRow[] | undefined, schemaVersion: number, catalog: ItemModifier[]): ItemEffectRow[] | undefined {
    if (schemaVersion < 5) {
        if (rows !== undefined) {
            throw new Error(`ruleset schema version ${schemaVersion} cannot carry item effects; use version 5`);
        }
        return undefined;
    }
    if (!Array.isArray(rows)) throw new Error('ruleset schema version 5 requires itemEffects');
    const known = new Set(catalog.map((item) => item.itemType));
    let previous: bigint | null = null;
    return rows.map((row, index) => {
        const where = `itemEffects[${index}]`;
        if (typeof row.itemType !== 'bigint' || row.itemType < 0n) throw new Error(`${where}.itemType is not a valid item type: ${row.itemType}`);
        if (previous !== null && row.itemType <= previous) {
            throw new Error(`${where}.itemType must be strictly ascending; got ${row.itemType} after ${previous}`);
        }
        previous = row.itemType;
        if (!known.has(row.itemType)) throw new Error(`${where}.itemType ${row.itemType} is not in itemCatalog`);
        assertItemEffect(row, where);
        return { itemType: row.itemType, kind: row.kind, a: row.a, b: row.b, c: row.c, bonusKind: row.bonusKind, bonus: row.bonus };
    });
}

/**
 * Validates the Attributes 2.0 values: required from layout 4, refused before it.
 *
 * Bounds are sanity, not design: each value must fit its encoded width, `bondMax` must be at
 * least 1 because Bond's share divides by it, `geneMax` must be at least 99 because a birth
 * gene can already be 99, the cuts must ascend, and Reach must start no later than Ranged.
 */
function assertAttributesConfig(config: AttributesConfig | undefined, schemaVersion: number): AttributesConfig | undefined {
    if (schemaVersion < 4) {
        if (config !== undefined) {
            throw new Error(`ruleset schema version ${schemaVersion} cannot carry the Attributes 2.0 values; use version 4`);
        }
        return undefined;
    }
    if (typeof config !== 'object' || config === null) {
        throw new Error('ruleset schema version 4 requires attributes');
    }
    if (!Array.isArray(config.tierCuts) || config.tierCuts.length !== 6) {
        throw new Error('attributes.tierCuts must list six cuts');
    }
    let previous = -1;
    const tierCuts: number[] = config.tierCuts.map((cut: number, i: number) => {
        if (!Number.isSafeInteger(cut) || cut < 0 || cut > 0xffff) {
            throw new Error(`attributes.tierCuts[${i}] must be 0-65535, got ${cut}`);
        }
        if (cut <= previous) {
            throw new Error(`attributes.tierCuts must ascend; got ${cut} after ${previous}`);
        }
        previous = cut;
        return cut;
    });
    const checked: AttributesConfig = { ...DEFAULT_ATTRIBUTES_CONFIG, tierCuts };
    for (const [field, width] of ATTRIBUTES_CONFIG_FIELDS) {
        const value = config[field];
        const max = width === 1 ? 0xff : 0xffff;
        if (!Number.isSafeInteger(value) || value < 0 || value > max) {
            throw new Error(`attributes.${field} must be an integer between 0 and ${max}, got ${value}`);
        }
        checked[field] = value;
    }
    if (checked.bondMax < 1) {
        throw new Error('attributes.bondMax must be at least 1');
    }
    if (checked.geneMax < 99) {
        throw new Error(`attributes.geneMax must be at least 99, the highest birth gene, got ${checked.geneMax}`);
    }
    if (checked.reachMin > checked.rangedMin || checked.rangedMin > 100) {
        throw new Error(`attributes.reachMin (${checked.reachMin}) must not exceed rangedMin (${checked.rangedMin}), which must not exceed 100`);
    }
    return checked;
}

/**
 * Validates the team rules: required from layout 3, refused before it.
 *
 * Refused rather than dropped below 3, like the catalog: an older layout has nowhere to put
 * them, so encoding one would publish rules that silently omit the team rules.
 *
 * Layout 3 accepts only the `int` turn order: the `speed` order needs a speed for every pet,
 * which only a layout 4 snapshot supplies. Layout 4 accepts only `speed`, the order its spec
 * names; one layout 4 ruleset serves duels and team battles, and a duel reads SPD whatever the
 * team configuration says.
 */
function assertTeamConfig(config: TeamConfig | undefined, schemaVersion: number): TeamConfig | undefined {
    if (schemaVersion < 3) {
        if (config !== undefined) {
            throw new Error(`ruleset schema version ${schemaVersion} cannot carry team rules; use version 3`);
        }
        return undefined;
    }
    if (typeof config !== 'object' || config === null) {
        throw new Error(`ruleset schema version ${schemaVersion} requires teamConfig`);
    }
    if (schemaVersion < 4 && config.turnOrder !== 'int') {
        throw new Error(`teamConfig.turnOrder must be 'int' until Attributes 2.0 (ruleset layout 4), got ${JSON.stringify(config.turnOrder)}`);
    }
    if (schemaVersion >= 4 && config.turnOrder !== 'speed') {
        throw new Error(`teamConfig.turnOrder must be 'speed' under ruleset layout 4, got ${JSON.stringify(config.turnOrder)}`);
    }
    const checked: TeamConfig = { ...DEFAULT_TEAM_CONFIG, turnOrder: config.turnOrder };
    for (const field of TEAM_CONFIG_FIELDS) {
        const value = config[field];
        // The two bonus steps may be switched off with 0. The rest are multipliers, where 0
        // would erase the strike rather than tune it.
        const min = field === 'comboStepPct' || field === 'tailwindBps' ? 0 : 1;
        if (!Number.isSafeInteger(value) || value < min || value > 10000) {
            throw new Error(`teamConfig.${field} must be an integer between ${min} and 10000, got ${value}`);
        }
        checked[field] = value;
    }
    return checked;
}

/** Highest slot index the protocol accepts, matching ItemCore's three gear slots. */
const MAX_SLOT = 2;
/** Sanity bound on a declared bonus, mirroring the snapshot's. */
const MAX_BONUS = 0xffff;

/**
 * Validates the item catalog.
 *
 * Ordered strictly by `itemType`, which makes the encoding canonical without an implicit
 * sort and rejects one item type declared twice — two prices for one sword is not a
 * ruleset anyone can be held to.
 */
function assertItemCatalog(items: ItemModifier[] | undefined): ItemModifier[] {
    if (items === undefined) {
        return [];
    }
    if (!Array.isArray(items)) {
        throw new Error('itemCatalog must be an array');
    }

    let previous = -1n;
    return items.map((item, index) => {
        const where = `itemCatalog[${index}]`;
        if (typeof item.itemType !== 'bigint' || item.itemType <= 0n || item.itemType >= 1n << 256n) {
            throw new Error(`${where}.itemType is not a valid item type: ${item.itemType}`);
        }
        if (item.itemType <= previous) {
            throw new Error(`${where}.itemType must be strictly ascending; got ${item.itemType} after ${previous}`);
        }
        previous = item.itemType;

        if (!Number.isSafeInteger(item.slot) || item.slot < 0 || item.slot > MAX_SLOT) {
            throw new Error(`${where}.slot must be 0-${MAX_SLOT}, got ${item.slot}`);
        }

        const bonuses = {} as Record<'hp' | 'atk' | 'def' | 'int' | 'mdef', number>;
        for (const field of ['hp', 'atk', 'def', 'int', 'mdef'] as const) {
            const value = item[field];
            if (!Number.isSafeInteger(value) || value < 0 || value > MAX_BONUS) {
                throw new Error(`${where}.${field} must be 0-${MAX_BONUS}, got ${value}`);
            }
            bonuses[field] = value;
        }

        return { itemType: item.itemType, slot: item.slot, ...bonuses };
    });
}

function assertPositiveInt(value: number, field: string): void {
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error(`${field} must be a positive integer, got ${value}`);
    }
}
