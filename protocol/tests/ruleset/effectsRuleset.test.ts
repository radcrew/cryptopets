import { describe, expect, it } from 'vitest';

import {
    assertRuleset,
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    DEFAULT_EFFECT_CONFIG,
    EFFECT_KINDS,
    EFFECTS_DUEL_SCHEMA_VERSIONS,
    EFFECTS_ENGINE_VERSION,
    EFFECTS_SOURCE_DEFAULT_RULESET,
    EFFECTS_TEAM_SCHEMA_VERSIONS,
    hashRuleset,
    parseRulesetBundle,
    type Ruleset,
    SCHEMA_VERSIONS,
    serializeRuleset,
} from '../../src';

/** Ruleset layout 5 (docs/battle-protocol.md §F, "Item effects: ruleset layout 5"). */
const SWORD = 1001n;
const SHIELD = 1002n;
const catalog = [
    { itemType: SWORD, slot: 0, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
    { itemType: SHIELD, slot: 1, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
];
const geared: Ruleset = {
    ...EFFECTS_SOURCE_DEFAULT_RULESET,
    itemCatalog: catalog,
    itemEffects: [
        { itemType: SWORD, kind: EFFECT_KINDS.lifesteal, a: 900, b: 0, c: 0, bonusKind: 0, bonus: 0 },
        { itemType: SHIELD, kind: EFFECT_KINDS.damageCut, a: 1100, b: 0, c: 0, bonusKind: 0, bonus: 0 },
    ],
};

describe('ruleset layout 5', () => {
    it('registers layout 5, combat log 3 and their schema tables', () => {
        expect(SCHEMA_VERSIONS.ruleset).toBe(5);
        expect(SCHEMA_VERSIONS.combatLog).toBe(3);
        expect(EFFECTS_DUEL_SCHEMA_VERSIONS).toEqual({ intent: 1, snapshot: 4, receipt: 3, combatLog: 3 });
        expect(EFFECTS_TEAM_SCHEMA_VERSIONS).toEqual({ intent: 2, defensePlan: 2, snapshot: 5, receipt: 4, combatLog: 3 });
    });

    it('builds on layout 4 and declares engine version 4', () => {
        const checked = assertRuleset(EFFECTS_SOURCE_DEFAULT_RULESET);
        expect(checked.schemaVersion).toBe(5);
        expect(checked.engineVersion).toBe(EFFECTS_ENGINE_VERSION);
        expect(checked.attributes).toEqual(ATTRIBUTES_SOURCE_DEFAULT_RULESET.attributes);
        expect(checked.effectConfig).toEqual(DEFAULT_EFFECT_CONFIG);
        expect(checked.itemEffects).toEqual([]);
    });

    it('leaves the layout 4 ruleset and its hash where they were', () => {
        expect(ATTRIBUTES_SOURCE_DEFAULT_RULESET.schemaVersion).toBe(4);
        expect(ATTRIBUTES_SOURCE_DEFAULT_RULESET).not.toHaveProperty('effectConfig');
        expect(hashRuleset(ATTRIBUTES_SOURCE_DEFAULT_RULESET)).not.toBe(hashRuleset(EFFECTS_SOURCE_DEFAULT_RULESET));
    });

    it('requires the effect configuration and rows at layout 5 and refuses them before', () => {
        const { effectConfig, ...noConfig } = EFFECTS_SOURCE_DEFAULT_RULESET;
        expect(effectConfig).toBeDefined();
        expect(() => assertRuleset(noConfig)).toThrow(/requires effectConfig/);
        const { itemEffects, ...noRows } = EFFECTS_SOURCE_DEFAULT_RULESET;
        expect(itemEffects).toBeDefined();
        expect(() => assertRuleset(noRows)).toThrow(/requires itemEffects/);
        expect(() => assertRuleset({ ...ATTRIBUTES_SOURCE_DEFAULT_RULESET, effectConfig: DEFAULT_EFFECT_CONFIG })).toThrow(/use version 5/);
        expect(() => assertRuleset({ ...ATTRIBUTES_SOURCE_DEFAULT_RULESET, itemEffects: [] })).toThrow(/use version 5/);
    });

    it('refuses rows for items outside the catalog, out of order, or malformed', () => {
        const rows = geared.itemEffects ?? [];
        const [sword, shield] = rows;
        if (!sword || !shield) throw new Error('fixture');
        expect(() => assertRuleset({ ...geared, itemEffects: [{ ...sword, itemType: 9999n }] })).toThrow(/not in itemCatalog/);
        expect(() => assertRuleset({ ...geared, itemEffects: [shield, sword] })).toThrow(/strictly ascending/);
        expect(() => assertRuleset({ ...geared, itemEffects: [{ ...sword, kind: 99 }] })).toThrow(/unknown effect kind/);
        expect(() => assertRuleset({ ...geared, itemEffects: [{ ...sword, kind: 0, bonusKind: 0 }] })).toThrow(/an effect or a bonus/);
        expect(() => assertRuleset({ ...geared, itemEffects: [{ ...sword, a: 70000 }] })).toThrow(/must be a u16/);
        expect(() => assertRuleset({ ...geared, effectConfig: { ...DEFAULT_EFFECT_CONFIG, healCap: 10001 } })).toThrow(/healCap/);
        expect(() => assertRuleset({ ...geared, effectConfig: { ...DEFAULT_EFFECT_CONFIG, burnRounds: 0 } })).toThrow(/burnRounds/);
    });

    it('moves the hash when an effect is retuned, so defenders consent again', () => {
        const retuned = { ...geared, itemEffects: (geared.itemEffects ?? []).map((r) => (r.itemType === SWORD ? { ...r, a: 1000 } : r)) };
        expect(hashRuleset(retuned)).not.toBe(hashRuleset(geared));
        expect(hashRuleset({ ...geared, effectConfig: { ...DEFAULT_EFFECT_CONFIG, cutCap: 5000 } })).not.toBe(hashRuleset(geared));
    });

    it('round-trips through the published bundle to the same hash', () => {
        const parsed = parseRulesetBundle(serializeRuleset(geared));
        expect(parsed.itemEffects).toEqual(geared.itemEffects);
        expect(hashRuleset(parsed)).toBe(hashRuleset(geared));
        const tampered = JSON.parse(serializeRuleset(geared)) as Record<string, unknown>;
        (tampered.itemEffects as Record<string, unknown>[])[0] = { ...(tampered.itemEffects as Record<string, unknown>[])[0], extra: 1 };
        expect(() => parseRulesetBundle(JSON.stringify(tampered))).toThrow(/unexpected keys/);
    });
});
