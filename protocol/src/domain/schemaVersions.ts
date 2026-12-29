/**
 * Schema versions for every signed or hashed protocol object.
 *
 * Each object carries its own version inside the bytes that get hashed, so a
 * digest states which field list produced it. Two rules make that useful:
 *
 * - **Bump on any encoding change.** Adding, removing, reordering, or retyping a
 *   field changes what a digest means. Reusing the version would leave two
 *   incompatible layouts claiming to be the same thing, and no verifier could
 *   tell which one a historical receipt used.
 * - **An unknown version is a hard error.** Never parse an object at a version
 *   this build does not implement, and never fall back to the nearest known
 *   layout. Refusing is recoverable (upgrade the verifier); a best-effort read
 *   produces a confident wrong answer.
 *
 * Old versions stay listed here as they accumulate, because historical receipts
 * must keep verifying.
 *
 * **Some kinds have two live layouts.** Team battles (docs/battle-protocol.md §F) arrived
 * as new versions of the intent, snapshot, receipt and combat log, while duels carry on
 * in the layouts they always had. For those kinds the highest version here is not "the
 * one to write": a duel writes `DUEL_SCHEMA_VERSIONS`, a team battle writes
 * `TEAM_SCHEMA_VERSIONS`, and every producer names one of the two explicitly.
 *
 * **Attributes 2.0 added a second pair of tables** (docs/battle-protocol.md §F, "Attributes
 * 2.0: ruleset layout 4"). A battle fought under ruleset layout 4 writes
 * `ATTRIBUTES_DUEL_SCHEMA_VERSIONS` or `ATTRIBUTES_TEAM_SCHEMA_VERSIONS`, whose snapshots carry
 * trained points and Bond and whose receipts carry each pet's new Bond. The first pair is not
 * retired by this: layout 4 is served for EVM battles only, and Solana battles keep writing
 * the layouts they always have, so all four tables stay live.
 */
export const SCHEMA_VERSIONS = {
    /** 2 is a team battle's intent; duels still write 1. */
    intent: 2,
    defenseAuthorization: 1,
    /** A team battle's defence plan: the roster, its tiles and tactics, and consent. 2 adds a
     *  random salt, so the public plan hash cannot be matched by trying every roster. */
    defensePlan: 2,
    /** Delegated battle-intent signing (§D). Not carried by any receipt. */
    sessionDelegation: 1,
    /** 2 adds per-pet equipment (roadmap §4). Version 1 snapshots carry none. 3 is a team
     *  battle's snapshot; duels still write 2. 4 and 5 are the Attributes 2.0 duel and team
     *  snapshots, whose pets add trained points and Bond. */
    snapshot: 5,
    /** 2 adds the combat-affecting item catalog (roadmap §4). 3 adds the team rules. 4 adds
     *  the Attributes 2.0 values (tier cuts, gene points, Bond, Potential, Range). 5 adds the
     *  item effects (the Pulse Armory). */
    ruleset: 5,
    /** One layout serves both battle types: its snapshot and consent fields are hashes,
     *  and each of those names its own kind and version. */
    commitment: 1,
    /** 2 is a team battle's receipt; duels still write 1. 3 and 4 are the Attributes 2.0 duel
     *  and team receipts, whose progression carries each pet's Bond. */
    receipt: 4,
    /** 2 is a team battle's log; duels still write 1. 3 is the layout 5 event log, for duels
     *  and team battles alike. */
    combatLog: 3,
    merkleLeaf: 1,
    merkleRewardLeaf: 1,
} as const;

/** Kinds of object this protocol versions. */
export type SchemaKind = keyof typeof SCHEMA_VERSIONS;

/** Versions this build can produce and verify, per kind. */
const SUPPORTED_VERSIONS: Record<SchemaKind, readonly number[]> = {
    intent: [1, 2],
    defenseAuthorization: [1],
    // 1 stays supported: plans saved before the salt existed are named by battles already fought.
    defensePlan: [1, 2],
    sessionDelegation: [1],
    // 1 stays supported: every receipt signed before equipment existed names a v1
    // snapshot, and those have to keep verifying forever (§H).
    snapshot: [1, 2, 3, 4, 5],
    // 1 stays supported for the same reason: bundles published before equipment
    // existed are named by receipts that must keep verifying.
    ruleset: [1, 2, 3, 4, 5],
    commitment: [1],
    receipt: [1, 2, 3, 4],
    combatLog: [1, 2, 3],
    merkleLeaf: [1],
    merkleRewardLeaf: [1],
};

/**
 * The layouts a duel writes. Pinned rather than read from `SCHEMA_VERSIONS`, because adding
 * team battles raised those numbers without changing what a duel is.
 */
export const DUEL_SCHEMA_VERSIONS = { intent: 1, snapshot: 2, receipt: 1, combatLog: 1 } as const;

/** The layouts a team battle writes. */
export const TEAM_SCHEMA_VERSIONS = { intent: 2, defensePlan: 2, snapshot: 3, receipt: 2, combatLog: 2 } as const;

/**
 * The layouts a duel writes under ruleset layout 4 (Attributes 2.0). The intent and combat log
 * are unchanged: the intent already names the ruleset by hash, and a layout 4 strike records
 * nothing a layout 2 strike does not.
 */
export const ATTRIBUTES_DUEL_SCHEMA_VERSIONS = { intent: 1, snapshot: 4, receipt: 3, combatLog: 1 } as const;

/** The layouts a team battle writes under ruleset layout 4 (Attributes 2.0). */
export const ATTRIBUTES_TEAM_SCHEMA_VERSIONS = { intent: 2, defensePlan: 2, snapshot: 5, receipt: 4, combatLog: 2 } as const;

/**
 * The layouts a duel writes under ruleset layout 5 (item effects). Only the combat log changes:
 * effects add events a strike-per-row log has no room for (burns, thorns, area hits, saves), and
 * one event log serves duels and team battles alike, since a layout 5 duel runs on the team engine.
 */
export const EFFECTS_DUEL_SCHEMA_VERSIONS = { intent: 1, snapshot: 4, receipt: 3, combatLog: 3 } as const;

/** The layouts a team battle writes under ruleset layout 5 (item effects). */
export const EFFECTS_TEAM_SCHEMA_VERSIONS = { intent: 2, defensePlan: 2, snapshot: 5, receipt: 4, combatLog: 3 } as const;

/** The pet layout each snapshot version writes: 1 and 2 as they always were, 4 for Attributes
 *  2.0. A team snapshot's pets use its duel counterpart's layout. */
export function petLayoutOf(snapshotVersion: number): number {
    switch (snapshotVersion) {
        case 1:
            return 1;
        case 2:
        case 3:
            return 2;
        case 4:
        case 5:
            return 4;
        default:
            throw new Error(`no pet layout for snapshot schema version ${snapshotVersion}`);
    }
}

/** Whether a snapshot version is a team battle's (3, or 5 under Attributes 2.0). */
export function isTeamSnapshotVersion(version: number | undefined): boolean {
    return version === TEAM_SCHEMA_VERSIONS.snapshot || version === ATTRIBUTES_TEAM_SCHEMA_VERSIONS.snapshot;
}

/** Whether a receipt version is a team battle's (2, or 4 under Attributes 2.0). */
export function isTeamReceiptVersion(version: number | undefined): boolean {
    return version === TEAM_SCHEMA_VERSIONS.receipt || version === ATTRIBUTES_TEAM_SCHEMA_VERSIONS.receipt;
}

/**
 * The highest version this build implements for `kind`. For a kind with a duel and a team
 * layout, write the one from `DUEL_SCHEMA_VERSIONS` or `TEAM_SCHEMA_VERSIONS` instead.
 */
export function currentSchemaVersion(kind: SchemaKind): number {
    return SCHEMA_VERSIONS[kind];
}

/**
 * Throws unless this build implements `version` of `kind`. Call before reading an
 * object that came from outside this process, including our own older receipts.
 */
export function assertSupportedSchemaVersion(kind: SchemaKind, version: number): void {
    const supported = SUPPORTED_VERSIONS[kind];
    if (!supported) {
        throw new Error(`unknown protocol object kind: ${kind}`);
    }
    if (!Number.isSafeInteger(version) || version < 1) {
        throw new Error(`${kind} schema version must be a positive integer, got ${version}`);
    }
    if (!supported.includes(version)) {
        throw new Error(
            `unsupported ${kind} schema version ${version}; this build implements ${supported.join(', ')}`,
        );
    }
}
