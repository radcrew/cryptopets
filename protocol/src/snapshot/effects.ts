import { assertAttributesPet, resolveAttributes } from '../combat/attrs';
import { type EffectFighter, type EffectsOutcome, type ItemEffect, simulateEffects } from '../combat/effects';
import { bonusFromEquipment } from '../combat/equipment';
import { SQUAD_SIZE } from '../combat/team';
import { ATTRIBUTES_DUEL_SCHEMA_VERSIONS, ATTRIBUTES_TEAM_SCHEMA_VERSIONS } from '../domain/schemaVersions';
import type { Hex } from '../encoding/bytes';
import { EFFECTS_RULESET_SCHEMA_VERSION, type Ruleset } from '../ruleset/types';

import { type AnyBattleSnapshot, assertTeamBattleSnapshot, attributesPetOf, isTeamBattleSnapshot, toAttributesFighter } from './team';
import { assertBattleSnapshot, type EquipEntry, type PetSnapshot } from './types';

/**
 * Replaying a battle under ruleset layout 5, the Pulse Armory's item effects
 * (docs/battle-protocol.md §F, "Item effects: ruleset layout 5").
 *
 * The one replay the backend computes a layout 5 battle with and the verifier re-runs it with,
 * so the two cannot build the engine's inputs differently. A layout 5 battle's snapshot is a
 * layout 4 one (duel snapshot 4, team snapshot 5): the pets' trained points and Bond, and each
 * equipped item's type and flat modifiers. The effects are not in the snapshot; they come from
 * the ruleset by item type, so the rules a defender consented to are the rules the fight ran.
 */

/** Whether a ruleset is layout 5 or later, which only `replayEffectsBattle` replays. */
export function isEffectsRuleset(ruleset: Ruleset): boolean {
    return (ruleset.schemaVersion ?? 1) >= EFFECTS_RULESET_SCHEMA_VERSION;
}

/** A pet's effects: one row for each equipped item type the ruleset gives an effect, in slot order. */
export function itemEffectsOf(equipment: readonly EquipEntry[] | undefined, ruleset: Ruleset): ItemEffect[] {
    const rows = new Map((ruleset.itemEffects ?? []).map((row) => [row.itemType, row]));
    const effects: ItemEffect[] = [];
    for (const entry of equipment ?? []) {
        const row = rows.get(entry.itemType);
        if (row) effects.push({ kind: row.kind, a: row.a, b: row.b, c: row.c, bonusKind: row.bonusKind, bonus: row.bonus });
    }
    return effects;
}

/**
 * Pets wearing two items of one effect kind, which the specification refuses: the second would
 * have nowhere to act. Reported beside `findEquipmentMismatches` so a refused snapshot reads as
 * such rather than as a replay that would not run.
 */
export function findEffectConflicts(bearers: readonly { role: string; equipment?: readonly EquipEntry[] | undefined }[], ruleset: Ruleset): string[] {
    const conflicts: string[] = [];
    for (const { role, equipment } of bearers) {
        const seen = new Map<number, bigint>();
        for (const entry of equipment ?? []) {
            const row = (ruleset.itemEffects ?? []).find((r) => r.itemType === entry.itemType);
            if (!row || row.kind === 0) continue;
            const first = seen.get(row.kind);
            if (first !== undefined) {
                conflicts.push(`${role}: items ${first} and ${entry.itemType} both have effect kind ${row.kind}`);
            } else {
                seen.set(row.kind, entry.itemType);
            }
        }
    }
    return conflicts;
}

/** Replays a layout 5 duel or team battle. Throws for any other ruleset or snapshot. */
export function replayEffectsBattle(snapshot: AnyBattleSnapshot, seed: Hex, ruleset: Ruleset): EffectsOutcome {
    if (!isEffectsRuleset(ruleset)) {
        throw new Error(`ruleset layout ${ruleset.schemaVersion ?? 1} has no item effects; replay it with replayDuelBattle or replayTeamBattle`);
    }
    const { attributes, teamConfig, effectConfig } = ruleset;
    if (!attributes || !teamConfig || !effectConfig) {
        throw new Error(`ruleset version ${ruleset.version} is missing its layout 5 values`);
    }

    if (isTeamBattleSnapshot(snapshot)) {
        const checked = assertTeamBattleSnapshot(snapshot);
        if (checked.schemaVersion !== ATTRIBUTES_TEAM_SCHEMA_VERSIONS.snapshot) {
            throw new Error(`a version ${checked.schemaVersion} team snapshot cannot be replayed under ruleset layout 5`);
        }
        [...checked.attackers, ...checked.roster].forEach((m, i) =>
            assertAttributesPet(attributesPetOf(m.pet), attributes, i < SQUAD_SIZE ? `attackers[${i}]` : `roster[${i - SQUAD_SIZE}]`),
        );
        const fighter = (m: (typeof checked.attackers)[number]): EffectFighter => ({
            ...toAttributesFighter(m, attributes),
            effects: itemEffectsOf(m.pet.equipment, ruleset),
        });
        return simulateEffects(checked.attackers.map(fighter), checked.roster.map(fighter), BigInt(seed), ruleset.skillConfig, teamConfig, effectConfig);
    }

    const checked = assertBattleSnapshot(snapshot);
    if (checked.schemaVersion !== ATTRIBUTES_DUEL_SCHEMA_VERSIONS.snapshot) {
        throw new Error(`a version ${checked.schemaVersion ?? 1} duel snapshot cannot be replayed under ruleset layout 5`);
    }
    // A duel's two fighters stand at col 2, row 1 as Focus with no temperament, as the
    // specification places them, so with no items this is a layout 4 duel strike for strike.
    const duelFighter = (pet: PetSnapshot, label: string): EffectFighter => {
        const pet4 = attributesPetOf(pet);
        assertAttributesPet(pet4, attributes, label);
        const resolved = resolveAttributes(pet4, attributes);
        return {
            dna: pet.dna,
            rarity: pet.rarity,
            level: pet.level,
            skill: pet.skill,
            bonus: bonusFromEquipment(pet.equipment),
            col: 2,
            row: 1,
            tactic: 'focus',
            range: resolved.range,
            temperament: 'none',
            speed: Number(resolved.spd),
            attrs: resolved.attrs,
            effects: itemEffectsOf(pet.equipment, ruleset),
        };
    };
    return simulateEffects(
        [duelFighter(checked.attacker, 'attacker')],
        [duelFighter(checked.defender, 'defender')],
        BigInt(seed),
        ruleset.skillConfig,
        teamConfig,
        effectConfig,
    );
}
