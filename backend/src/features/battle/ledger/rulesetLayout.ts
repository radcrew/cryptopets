import {
    ATTRIBUTES_DUEL_SCHEMA_VERSIONS,
    ATTRIBUTES_RULESET_SCHEMA_VERSION,
    ATTRIBUTES_TEAM_SCHEMA_VERSIONS,
    DUEL_SCHEMA_VERSIONS,
    type Ruleset,
    TEAM_SCHEMA_VERSIONS,
} from '@cryptopets/protocol';

/**
 * Which layouts a battle writes, read off the ruleset it is fought under. Pure, and kept apart
 * from `ruleset.builder`, which reads the item catalog: the battle flows test against a stubbed
 * builder, and these answers must not be stubbed with it.
 */

/** Whether a ruleset carries the Attributes 2.0 rules (layout 4). */
export function isAttributesRuleset(ruleset: Ruleset): boolean {
    return (ruleset.schemaVersion ?? 1) >= ATTRIBUTES_RULESET_SCHEMA_VERSION;
}

/**
 * The layouts a duel fought under `ruleset` writes. Named here rather than left to defaults,
 * because a duel under layout 4 writes snapshot 4 and receipt 3 while every other duel writes
 * snapshot 2 and receipt 1.
 */
export function duelSchemaFor(ruleset: Ruleset): typeof DUEL_SCHEMA_VERSIONS | typeof ATTRIBUTES_DUEL_SCHEMA_VERSIONS {
    return isAttributesRuleset(ruleset) ? ATTRIBUTES_DUEL_SCHEMA_VERSIONS : DUEL_SCHEMA_VERSIONS;
}

/** The layouts a team battle fought under `ruleset` writes. */
export function teamSchemaFor(ruleset: Ruleset): typeof TEAM_SCHEMA_VERSIONS | typeof ATTRIBUTES_TEAM_SCHEMA_VERSIONS {
    return isAttributesRuleset(ruleset) ? ATTRIBUTES_TEAM_SCHEMA_VERSIONS : TEAM_SCHEMA_VERSIONS;
}
