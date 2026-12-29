import { beforeEach, describe, expect, it, vi } from 'vitest';

const catalog = vi.fn();
const battleEnv = vi.hoisted(() => ({ pulseArmoryEnabled: false }));
vi.mock('@config/env', () => ({ env: { battle: battleEnv } }));
// The catalog module is stubbed wholesale here, so no generation is ever bumped and
// `resetServedRuleset` is the seam these cases use. A fixed generation keeps the memo
// behaving as it does in production between seeder runs.
vi.mock('@features/inventory', () => ({ getCombatCatalog: () => catalog(), itemCatalogGeneration: () => 0 }));

import {
    ATTRIBUTES_DUEL_SCHEMA_VERSIONS,
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    ATTRIBUTES_TEAM_SCHEMA_VERSIONS,
    DUEL_SCHEMA_VERSIONS,
    EFFECT_KINDS,
    EFFECTS_DUEL_SCHEMA_VERSIONS,
    EFFECTS_SOURCE_DEFAULT_RULESET,
    hashRuleset,
    SOURCE_DEFAULT_RULESET,
    TEAM_SCHEMA_VERSIONS,
    TEAM_SOURCE_DEFAULT_RULESET,
} from '@cryptopets/protocol';

import {
    resetServedRuleset,
    servedRuleset,
    servedRulesetHash,
    servedTeamRuleset,
    servedTeamRulesetHash,
} from '@features/battle/ledger/ruleset.builder';
import { duelSchemaFor, isAttributesRuleset, teamSchemaFor } from '@features/battle/ledger/rulesetLayout';
import { ITEM_CATALOG } from '@features/inventory/catalog.data';
import { SLOT } from '@features/inventory/catalog';

/** A Solana chain, which keeps the rulesets it has always fought under. */
const SOLANA = 'solana:devnet';
/** An EVM chain, whose 3.0 pets fight under the Attributes 2.0 ruleset. */
const EVM = 'eip155:84532';

/**
 * The ruleset a deployment fights under (roadmap §4).
 *
 * What matters here is which catalog rows reach the hash, because `rulesetHash` is what
 * defence consent is bound to: anything that moves it re-prompts every defender.
 */

const BLADE = {
    itemType: '1',
    key: 'iron_fang',
    category: 'equipment',
    slot: 0,
    rarity: 1,
    effect: { kind: 'stat_bonus' as const, hp: 0, atk: 4, def: 0, int: 0, mdef: 0 },
    name: 'Iron Fang',
    description: '',
};

const PLATE = {
    ...BLADE,
    itemType: '11',
    key: 'scale_mail',
    slot: 1,
    effect: { kind: 'stat_bonus' as const, hp: 30, atk: 0, def: 10, int: 0, mdef: 0 },
};

const POTION = {
    ...BLADE,
    itemType: '100',
    key: 'xp_potion_i',
    category: 'consumable',
    slot: null,
    effect: { kind: 'grant_xp' as const, amount: 50 },
};

const BADGE = { ...POTION, itemType: '201', key: 'founders_badge', category: 'collectible', effect: null };

beforeEach(() => {
    vi.clearAllMocks();
    resetServedRuleset();
    battleEnv.pulseArmoryEnabled = false;
});

describe('servedRuleset', () => {
    it('carries the equipment catalog into the ruleset', async () => {
        catalog.mockResolvedValue([BLADE, PLATE]);

        const ruleset = await servedRuleset(SOLANA);

        expect(ruleset.itemCatalog).toEqual([
            { itemType: 1n, slot: 0, hp: 0, atk: 4, def: 0, int: 0, mdef: 0 },
            { itemType: 11n, slot: 1, hp: 30, atk: 0, def: 10, int: 0, mdef: 0 },
        ]);
    });

    // A potion cannot change a fight, and listing one would move rulesetHash — which
    // invalidates every outstanding defence authorization. Re-prompting every defender
    // because a badge was added would train players to click through the prompt that
    // actually matters.
    it('leaves out anything that cannot change a fight', async () => {
        catalog.mockResolvedValue([BLADE, POTION, BADGE]);

        const ruleset = await servedRuleset(SOLANA);

        expect(ruleset.itemCatalog?.map((i) => i.itemType)).toEqual([1n]);
    });

    it('produces the source-default hash on a deployment with no equipment', async () => {
        catalog.mockResolvedValue([POTION, BADGE]);

        expect(hashRuleset(await servedRuleset(SOLANA))).toBe(hashRuleset(SOURCE_DEFAULT_RULESET));
    });

    // Order is part of the ruleset digest, and assertRuleset refuses to sort silently, so
    // a catalog returned in any order still has to hash the same.
    it('sorts by item type, so catalog ordering cannot move the hash', async () => {
        catalog.mockResolvedValue([PLATE, BLADE]);
        const forward = hashRuleset(await servedRuleset(SOLANA));

        resetServedRuleset();
        catalog.mockResolvedValue([BLADE, PLATE]);

        expect(hashRuleset(await servedRuleset(SOLANA))).toBe(forward);
    });

    // The whole mechanism §4 asks for: a rebalance has to move the hash, so consent given
    // under the old numbers stops covering battles fought under the new ones.
    it('moves the hash when an item is re-priced', async () => {
        catalog.mockResolvedValue([BLADE]);
        const before = hashRuleset(await servedRuleset(SOLANA));

        resetServedRuleset();
        catalog.mockResolvedValue([{ ...BLADE, effect: { ...BLADE.effect, atk: 5 } }]);

        expect(hashRuleset(await servedRuleset(SOLANA))).not.toBe(before);
    });

    // Read on every accept, so re-querying per battle would put a table scan on the hot
    // path to answer a question that changes at deploy time.
    it('reads the catalog once and caches it', async () => {
        catalog.mockResolvedValue([BLADE]);

        await servedRuleset(SOLANA);
        await servedRuleset(SOLANA);

        expect(catalog).toHaveBeenCalledTimes(1);
    });
});

/**
 * The hash and the ruleset come from one place (§D, and the bug that motivated it).
 *
 * Four call sites used to run `hashRuleset(await servedRuleset(SOLANA))` themselves, and one of
 * them hashed `SOURCE_DEFAULT_RULESET` instead. Defenders sign against the served ruleset,
 * so matchmaking's consent filter matched no authorization ever written and the opponent
 * list came back empty on a deployment full of consenting pets — silently, because an empty
 * list is also the correct answer when nobody has consented.
 */
describe('servedRulesetHash', () => {
    beforeEach(() => {
        catalog.mockResolvedValue([BLADE]);
    });

    it('is the hash of the ruleset actually served', async () => {

        expect(await servedRulesetHash(SOLANA)).toBe(hashRuleset(await servedRuleset(SOLANA)));
    });

    it('follows the catalog rather than the source constant', async () => {
        // The distinction the bug turned on: with items seeded, the served hash and the
        // constant's hash are different values, and consent is bound to the former.
        const served = await servedRulesetHash(SOLANA);
        expect(served).not.toBe(hashRuleset(SOURCE_DEFAULT_RULESET));
    });

    it('derives once per catalog generation rather than per caller', async () => {
        const first = await servedRulesetHash(SOLANA);
        const second = await servedRulesetHash(SOLANA);

        expect(second).toBe(first);
        // One build, however many callers ask. This also keeps a keccak over the whole
        // ruleset off the matchmaking query path, which ran it per request.
        expect(catalog).toHaveBeenCalledTimes(1);
    });
});

/**
 * Which rules a chain is served (docs/battle-protocol.md §F, "Attributes 2.0"). EVM pets come from
 * the 3.0 contracts, so EVM duels and team battles share the one layout 4 ruleset; Solana pets
 * keep 16-digit DNA with no Speed or Potential genes, so Solana keeps layouts 2 and 3.
 */
describe('rulesets by chain', () => {
    beforeEach(() => {
        catalog.mockResolvedValue([BLADE]);
    });

    it('serves EVM duels the Attributes 2.0 ruleset, with the catalog joined on', async () => {
        const ruleset = await servedRuleset(EVM);

        expect(ruleset.schemaVersion).toBe(4);
        expect(ruleset.attributes).toEqual(ATTRIBUTES_SOURCE_DEFAULT_RULESET.attributes);
        expect(ruleset.teamConfig?.turnOrder).toBe('speed');
        expect(ruleset.itemCatalog?.map((i) => i.itemType)).toEqual([1n]);
        expect(isAttributesRuleset(ruleset)).toBe(true);
    });

    // One hash, so a defender consents once and a team challenge and a duel name the same rules.
    it('serves EVM team battles the very same ruleset as EVM duels', async () => {
        expect(await servedTeamRuleset(EVM)).toBe(await servedRuleset(EVM));
        expect(await servedTeamRulesetHash(EVM)).toBe(await servedRulesetHash(EVM));
    });

    it('keeps Solana on layout 2 for duels and layout 3 for team battles', async () => {
        const duel = await servedRuleset(SOLANA);
        const team = await servedTeamRuleset(SOLANA);

        expect(duel).toEqual({ ...SOURCE_DEFAULT_RULESET, itemCatalog: duel.itemCatalog });
        expect(team).toEqual({ ...TEAM_SOURCE_DEFAULT_RULESET, itemCatalog: team.itemCatalog });
        expect(duel.attributes).toBeUndefined();
        expect(team.attributes).toBeUndefined();
        expect(isAttributesRuleset(duel)).toBe(false);
        expect(isAttributesRuleset(team)).toBe(false);
    });

    it('never gives an EVM chain and a Solana chain the same hash', async () => {
        expect(await servedRulesetHash(EVM)).not.toBe(await servedRulesetHash(SOLANA));
        expect(await servedTeamRulesetHash(EVM)).not.toBe(await servedTeamRulesetHash(SOLANA));
    });

    it('answers any id that is not eip155 with the earlier rules', async () => {
        expect(await servedRulesetHash('not-a-chain')).toBe(await servedRulesetHash(SOLANA));
    });

    it('builds every chain from one catalog read', async () => {
        await servedRuleset(EVM);
        await servedRuleset(SOLANA);
        await servedTeamRuleset(SOLANA);

        expect(catalog).toHaveBeenCalledTimes(1);
    });
});

describe('the layouts a ruleset writes', () => {
    it('writes snapshot 4 and receipt 3 for a layout 4 duel, and 2 and 1 otherwise', async () => {
        catalog.mockResolvedValue([]);
        expect(duelSchemaFor(await servedRuleset(EVM))).toBe(ATTRIBUTES_DUEL_SCHEMA_VERSIONS);
        expect(duelSchemaFor(await servedRuleset(SOLANA))).toBe(DUEL_SCHEMA_VERSIONS);
    });

    it('writes snapshot 5 and receipt 4 for a layout 4 team battle, and 3 and 2 otherwise', async () => {
        catalog.mockResolvedValue([]);
        expect(teamSchemaFor(await servedTeamRuleset(EVM))).toBe(ATTRIBUTES_TEAM_SCHEMA_VERSIONS);
        expect(teamSchemaFor(await servedTeamRuleset(SOLANA))).toBe(TEAM_SCHEMA_VERSIONS);
    });
});

/**
 * The Pulse Armory (docs/plan-pulse-armory.md): EVM battles are served ruleset layout 5 once it is
 * switched on. Until then its items must not reach the layout 4 ruleset, since anything that moves
 * that hash re-prompts every defender.
 */
describe('the Pulse Armory', () => {
    // A Pulse Armory armour: no flat stats, an effect the engines run.
    const THORNS = {
        ...BLADE,
        itemType: '1201',
        key: 'bramble_coat',
        slot: 1,
        rarity: 2,
        effect: { kind: 'armory' as const, effect: 'thorns' as const, a: 1500, b: 0, c: 0, bonus: 'def' as const, amount: 300 },
        name: 'Bramble Coat',
    };

    it('leaves the layout 4 ruleset and its hash alone while switched off', async () => {
        catalog.mockResolvedValue([BLADE, PLATE]);
        const without = await servedRulesetHash(EVM);
        resetServedRuleset();
        catalog.mockResolvedValue([BLADE, PLATE, THORNS]);

        expect(await servedRulesetHash(EVM)).toBe(without);
        expect((await servedRuleset(EVM)).schemaVersion).toBe(4);
    });

    it('serves EVM duels and team battles one layout 5 ruleset when switched on', async () => {
        battleEnv.pulseArmoryEnabled = true;
        catalog.mockResolvedValue([THORNS, BLADE]);
        const ruleset = await servedRuleset(EVM);

        expect(ruleset.schemaVersion).toBe(5);
        expect(ruleset.effectConfig).toEqual(EFFECTS_SOURCE_DEFAULT_RULESET.effectConfig);
        // The armour stands in the catalog with its slot and no stats, after the blade by type.
        expect(ruleset.itemCatalog).toEqual([
            { itemType: 1n, slot: 0, hp: 0, atk: 4, def: 0, int: 0, mdef: 0 },
            { itemType: 1201n, slot: 1, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
        ]);
        expect(ruleset.itemEffects).toEqual([{ itemType: 1201n, kind: EFFECT_KINDS.thorns, a: 1500, b: 0, c: 0, bonusKind: 5, bonus: 300 }]);
        expect(await servedTeamRulesetHash(EVM)).toBe(await servedRulesetHash(EVM));
        expect(await servedRulesetHash(EVM)).toBe(hashRuleset(ruleset));
        // The snapshot and receipt layouts stay layout 4's: layout 5 adds no field to either.
        expect(duelSchemaFor(ruleset).snapshot).toBe(EFFECTS_DUEL_SCHEMA_VERSIONS.snapshot);
    });

    it('leaves Solana on its own rulesets when switched on', async () => {
        battleEnv.pulseArmoryEnabled = true;
        catalog.mockResolvedValue([BLADE, THORNS]);
        expect((await servedRuleset(SOLANA)).schemaVersion ?? 1).toBeLessThan(4);
        expect((await servedTeamRuleset(SOLANA)).itemEffects).toBeUndefined();
    });

    it('builds a valid layout 5 ruleset from the shipped catalog, with all 123 effects', async () => {
        battleEnv.pulseArmoryEnabled = true;
        catalog.mockResolvedValue(
            ITEM_CATALOG.map((item) => ({ ...item, slot: item.slot === undefined ? null : SLOT[item.slot], effect: item.effect ?? null })),
        );
        const ruleset = await servedRuleset(EVM);

        expect(ruleset.itemEffects).toHaveLength(123);
        expect(() => hashRuleset(ruleset)).not.toThrow();
    });
});
