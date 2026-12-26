import type { Hex } from '../encoding/bytes';
import { DOMAIN_TAGS } from '../encoding/domain';
import { keccak256Hex } from '../encoding/hash';
import { CanonicalWriter } from '../encoding/writer';
import { EFFECT_CONFIG_FIELDS } from '../combat/effects';

import {
    assertRuleset,
    ATTRIBUTES_CONFIG_FIELDS,
    type Ruleset,
    SKILL_CONFIG_FIELDS,
    TEAM_CONFIG_FIELDS,
    TURN_ORDER_CODES,
} from './types';

/**
 * Canonical encoding of a ruleset.
 *
 * No chain id or deployment id, unlike every other hashed object here. A ruleset is
 * portable by design: the same rules can run on either chain, and binding the hash to
 * a deployment would give one set of rules as many identities as it has environments,
 * which would make consent bound to `rulesetHash` mean less rather than more. Where a
 * deployment matters, the object referencing the ruleset already carries it.
 *
 * The schema version is written directly for the same reason: `writeHeader` bundles
 * version with domain, and there is no domain here. It comes from the ruleset rather than
 * from this build, so re-encoding a bundle published before the item catalog existed
 * reproduces the bytes it was hashed under.
 */
export function encodeRuleset(ruleset: Ruleset): Uint8Array {
    const checked = assertRuleset(ruleset);
    const version = checked.schemaVersion ?? 1;
    const writer = CanonicalWriter.withDomain(DOMAIN_TAGS.RULESET)
        .u16(version)
        .u32(checked.version)
        .text(checked.engineId)
        .u32(checked.engineVersion)
        .u16(checked.maxRounds)
        .u16(checked.maxLevel);
    for (const field of SKILL_CONFIG_FIELDS) {
        writer.u32(checked.skillConfig[field]);
    }

    if (version < 2) {
        return writer.build();
    }

    // The catalog is inside the hash rather than beside it as a digest of its own. A
    // separate `itemCatalogHash` field would be a second thing to keep in step for no
    // gain: the bundle already publishes these rows, so hashing them directly is both the
    // identity and the content.
    writer.array(checked.itemCatalog ?? [], (w, item) => {
        w.u256(item.itemType)
            .u8(item.slot)
            .u16(item.hp)
            .u16(item.atk)
            .u16(item.def)
            .u16(item.int)
            .u16(item.mdef);
    });
    if (version < 3) {
        return writer.build();
    }

    // Layout 3 appends the team rules after the catalog, so layouts 1 and 2 stay prefixes of
    // it and nothing published before team battles hashes differently.
    const team = checked.teamConfig;
    if (!team) {
        throw new Error('ruleset schema version 3 requires teamConfig'); // unreachable after assertRuleset
    }
    writer.u8(TURN_ORDER_CODES[team.turnOrder]);
    for (const field of TEAM_CONFIG_FIELDS) {
        writer.u32(team[field]);
    }
    if (version < 4) {
        return writer.build();
    }

    // Layout 4 appends the Attributes 2.0 values after the team rules, in the spec's order:
    // the six tier cuts as u16, then each value at its own width. Layouts 1 to 3 stay prefixes.
    const attributes = checked.attributes;
    if (!attributes) {
        throw new Error('ruleset schema version 4 requires attributes'); // unreachable after assertRuleset
    }
    for (const cut of attributes.tierCuts) {
        writer.u16(cut);
    }
    for (const [field, width] of ATTRIBUTES_CONFIG_FIELDS) {
        if (width === 1) writer.u8(attributes[field]);
        else writer.u16(attributes[field]);
    }
    if (version < 5) {
        return writer.build();
    }

    // Layout 5 appends the effect configuration, each value a u16 in the spec's order, and then
    // the item effect rows. Layouts 1 to 4 stay prefixes, so nothing published before hashes
    // differently.
    const effectConfig = checked.effectConfig;
    if (!effectConfig) {
        throw new Error('ruleset schema version 5 requires effectConfig'); // unreachable after assertRuleset
    }
    for (const field of EFFECT_CONFIG_FIELDS) {
        writer.u16(effectConfig[field]);
    }
    writer.array(checked.itemEffects ?? [], (w, row) => {
        w.u256(row.itemType).u8(row.kind).u16(row.a).u16(row.b).u16(row.c).u8(row.bonusKind).u16(row.bonus);
    });
    return writer.build();
}

/** `rulesetHash`: recorded in every receipt, and what defence consent is bound to. */
export function hashRuleset(ruleset: Ruleset): Hex {
    return keccak256Hex(encodeRuleset(ruleset));
}

/** Throws unless `ruleset` hashes to `expected`. */
export function assertRulesetHash(ruleset: Ruleset, expected: Hex): void {
    const actual = hashRuleset(ruleset);
    if (actual.toLowerCase() !== expected.toLowerCase()) {
        throw new Error(`ruleset hash mismatch: expected ${expected}, computed ${actual}`);
    }
}
