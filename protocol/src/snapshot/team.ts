import { assertAttributesPet, type AttributesConfig, type AttributesPet, resolveAttributes } from '../combat/attrs';
import { bonusFromEquipment } from '../combat/equipment';
import { simulateTeam, SQUAD_SIZE, type TeamFighter, type TeamOutcome } from '../combat/team';
import { assertProtocolDomain, type ProtocolDomain, writeHeader } from '../domain/deployment';
import { assertPlacements, type Placement, writePlacement } from '../domain/placement';
import {
    ATTRIBUTES_TEAM_SCHEMA_VERSIONS,
    isTeamSnapshotVersion,
    petLayoutOf,
    TEAM_SCHEMA_VERSIONS,
} from '../domain/schemaVersions';
import type { Hex } from '../encoding/bytes';
import { DOMAIN_TAGS } from '../encoding/domain';
import { keccak256Hex } from '../encoding/hash';
import { CanonicalWriter } from '../encoding/writer';
import type { Ruleset } from '../ruleset/types';

import { hashBattleSnapshot, writePetSnapshot } from './hash';
import { assertBattleSnapshot, assertPetSnapshot, type BattleSnapshot, type PetSnapshot } from './types';

/**
 * Every pet in a team battle, frozen at acceptance: snapshot schema version 3, or 5 under
 * Attributes 2.0 (ruleset layout 4).
 *
 * The duel snapshot's two jobs, for six pets: the three attackers and the defender's three,
 * the roster their plan names. Each pet is frozen exactly as a duel freezes one, with its
 * placement: at version 3 in the duel's pet layout 2 (equipment included), at version 5 in
 * pet layout 4 (equipment, trained points and Bond).
 */
export interface TeamBattleSnapshot {
    domain: ProtocolDomain;
    /** Exactly three, in slot order. */
    attackers: SquadMember[];
    /** The defenders: exactly three, in the plan's roster order, which is their slot order. */
    roster: SquadMember[];
    takenAt: number;
    /** 3, or 5 under Attributes 2.0. Required rather than defaulted: an absent version means a
     *  version 1 duel. */
    schemaVersion: number;
}

export interface SquadMember extends Placement {
    pet: PetSnapshot;
}

/** Validates an untrusted team snapshot, returning a normalized copy. */
export function assertTeamBattleSnapshot(snapshot: TeamBattleSnapshot): TeamBattleSnapshot {
    const domain = assertProtocolDomain(snapshot.domain);
    const version = snapshot.schemaVersion;
    if (!isTeamSnapshotVersion(version)) {
        throw new Error(
            `a team snapshot is schema version ${TEAM_SCHEMA_VERSIONS.snapshot} or ${ATTRIBUTES_TEAM_SCHEMA_VERSIONS.snapshot}, got ${version}`,
        );
    }
    const petLayout = petLayoutOf(version);
    if (!Array.isArray(snapshot.attackers) || snapshot.attackers.length !== SQUAD_SIZE) {
        throw new Error(`a team snapshot has exactly ${SQUAD_SIZE} attackers`);
    }
    if (!Array.isArray(snapshot.roster) || snapshot.roster.length !== SQUAD_SIZE) {
        throw new Error(`a team snapshot has exactly ${SQUAD_SIZE} defenders`);
    }

    const member = (m: SquadMember, label: string): SquadMember => ({
        pet: assertPetSnapshot(m.pet, label, petLayout),
        col: m.col,
        row: m.row,
        tactic: m.tactic,
    });
    const attackers = snapshot.attackers.map((m, i) => member(m, `attackers[${i}]`));
    const roster = snapshot.roster.map((m, i) => member(m, `roster[${i}]`));
    assertPlacements(attackers, 'attackers');
    assertPlacements(roster, 'roster');

    const ids = [...attackers, ...roster].map((m) => m.pet.petId);
    if (new Set(ids).size !== ids.length) {
        throw new Error('a pet appears twice in one team battle');
    }
    // One owner a side, and not the same owner on both: the snapshot freezes who owned each
    // pet, and a battle the intent and plan could never have authorized is not one to hash.
    const attackerOwner = attackers[0]?.pet.owner;
    const defenderOwner = roster[0]?.pet.owner;
    if (attackers.some((m) => m.pet.owner !== attackerOwner) || roster.some((m) => m.pet.owner !== defenderOwner)) {
        throw new Error('every pet on one side of a team battle must have the same owner');
    }
    if (attackerOwner === defenderOwner) {
        throw new Error('a team battle cannot pit one owner against themselves');
    }

    if (!Number.isSafeInteger(snapshot.takenAt) || snapshot.takenAt < 1 || snapshot.takenAt > 0xffffffffffff) {
        throw new Error(`takenAt must be a unix-seconds integer >= 1, got ${snapshot.takenAt}`);
    }
    return { domain, attackers, roster, takenAt: snapshot.takenAt, schemaVersion: version };
}

/**
 * Canonical encoding: header at version 3 (or 5), the attackers in slot order, then the
 * defenders in slot order (each pet in the duel's pet layout 2, or 4 at version 5, then its
 * placement), and `takenAt`.
 */
export function encodeTeamBattleSnapshot(snapshot: TeamBattleSnapshot): Uint8Array {
    const checked = assertTeamBattleSnapshot(snapshot);
    const petLayout = petLayoutOf(checked.schemaVersion);
    const writeMember = (w: CanonicalWriter, m: SquadMember) => {
        writePetSnapshot(w, m.pet, petLayout);
        writePlacement(w, m);
    };
    const writer = CanonicalWriter.withDomain(DOMAIN_TAGS.SNAPSHOT);
    writeHeader(writer, 'snapshot', checked.domain, checked.schemaVersion)
        .array(checked.attackers, writeMember)
        .array(checked.roster, writeMember);
    return writer.u64(checked.takenAt).build();
}

/** A team battle's `snapshotHash`: carried by the commitment and the receipt, and an input
 *  to the battle seed exactly as a duel's is. */
export function hashTeamBattleSnapshot(snapshot: TeamBattleSnapshot): Hex {
    return keccak256Hex(encodeTeamBattleSnapshot(snapshot));
}

/** A snapshot of either kind, for the objects that carry one by hash: the commitment. */
export type AnyBattleSnapshot = BattleSnapshot | TeamBattleSnapshot;

export function isTeamBattleSnapshot(snapshot: AnyBattleSnapshot): snapshot is TeamBattleSnapshot {
    return isTeamSnapshotVersion(snapshot.schemaVersion);
}

export function assertAnyBattleSnapshot(snapshot: AnyBattleSnapshot): AnyBattleSnapshot {
    return isTeamBattleSnapshot(snapshot) ? assertTeamBattleSnapshot(snapshot) : assertBattleSnapshot(snapshot);
}

export function hashAnyBattleSnapshot(snapshot: AnyBattleSnapshot): Hex {
    return isTeamBattleSnapshot(snapshot) ? hashTeamBattleSnapshot(snapshot) : hashBattleSnapshot(snapshot);
}

/**
 * Replays a team battle from its snapshot, seed and ruleset through the team engine.
 *
 * The one place a snapshot becomes engine inputs, so the backend that computes a battle and
 * the verifier that checks it cannot build them differently. Ruleset layout 3 has no
 * Attributes 2.0 data, so every pet fights neutral: Melee, no temperament, and the `int`
 * turn order the ruleset is required to name. Under layout 4 each fighter's stats come from
 * `resolveAttributes`, its speed is its SPD, its range and temperament come from its DNA, and
 * the ruleset names the `speed` order (docs/battle-protocol.md §F, "Attributes 2.0").
 *
 * The snapshot and the ruleset must agree: a version 5 snapshot fights only under layout 4,
 * and a version 3 snapshot only before it. A mismatch is refused, because each pairing the
 * other way round would fight with numbers neither side consented to.
 */
export function replayTeamBattle(snapshot: TeamBattleSnapshot, seed: Hex, ruleset: Ruleset): TeamOutcome {
    const checked = assertTeamBattleSnapshot(snapshot);
    if (!ruleset.teamConfig) {
        throw new Error(`ruleset version ${ruleset.version} has no team rules`);
    }
    const layout = ruleset.schemaVersion ?? 1;
    if (layout >= 5) {
        // Layout 5 runs another engine; replaying it here would quietly use layout 4's rules.
        throw new Error('a ruleset layout 5 battle is replayed with replayEffectsBattle');
    }
    const attributes = checked.schemaVersion === ATTRIBUTES_TEAM_SCHEMA_VERSIONS.snapshot;
    if (attributes !== layout >= 4) {
        throw new Error(`a version ${checked.schemaVersion} team snapshot cannot be replayed under ruleset layout ${layout}`);
    }
    let fighters = (m: SquadMember) => toFighter(m);
    if (attributes) {
        const config = ruleset.attributes;
        if (!config) {
            throw new Error(`ruleset version ${ruleset.version} has no Attributes 2.0 values`);
        }
        fighters = (m: SquadMember) => toAttributesFighter(m, config);
        [...checked.attackers, ...checked.roster].forEach((m, i) =>
            assertAttributesPet(attributesPetOf(m.pet), config, i < SQUAD_SIZE ? `attackers[${i}]` : `roster[${i - SQUAD_SIZE}]`),
        );
    }
    return simulateTeam(
        checked.attackers.map(fighters),
        checked.roster.map(fighters),
        BigInt(seed),
        ruleset.skillConfig,
        ruleset.teamConfig,
    );
}

/** The inputs `resolveAttributes` reads from a layout 4 pet. */
export function attributesPetOf(pet: PetSnapshot): AttributesPet {
    if (!pet.trained || pet.bond === undefined) {
        throw new Error(`pet ${pet.petId} carries no trained points or Bond; it is not a layout 4 pet`);
    }
    return { dna: pet.dna, level: pet.level, trained: pet.trained, bond: pet.bond };
}

/** A layout 4 team fighter from a squad member: shared with the layout 5 replay (`./effects`). */
export function toAttributesFighter(member: SquadMember, config: AttributesConfig): TeamFighter {
    const resolved = resolveAttributes(attributesPetOf(member.pet), config);
    return {
        ...toFighter(member),
        attrs: resolved.attrs,
        range: resolved.range,
        temperament: resolved.temperament,
        speed: Number(resolved.spd),
    };
}

function toFighter(member: SquadMember): TeamFighter {
    const { pet } = member;
    return {
        dna: pet.dna,
        rarity: pet.rarity,
        level: pet.level,
        skill: pet.skill,
        bonus: bonusFromEquipment(pet.equipment),
        col: member.col,
        row: member.row,
        tactic: member.tactic,
        range: 'melee',
        temperament: 'none',
        speed: 0,
    };
}
