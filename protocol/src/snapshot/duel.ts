import { assertAttributesPet, resolveAttributes } from '../combat/attrs';
import { bonusFromEquipment } from '../combat/equipment';
import { simulate, simulateAttrs, type SimOutcome } from '../combat/sim';
import { ATTRIBUTES_DUEL_SCHEMA_VERSIONS } from '../domain/schemaVersions';
import type { Hex } from '../encoding/bytes';
import type { Ruleset } from '../ruleset/types';

import { attributesPetOf } from './team';
import { assertBattleSnapshot, type BattleSnapshot } from './types';

/**
 * Replays a duel from its snapshot, seed and ruleset: the duel counterpart of
 * `replayTeamBattle`, and the one place a duel snapshot becomes engine inputs, so the backend
 * that computes a duel and the verifier that checks it cannot build them differently.
 *
 * Before ruleset layout 4 this is exactly what both have always run: `simulate` on each pet's
 * DNA, rarity, level and skill, with the equipment the snapshot froze. Under layout 4
 * (docs/battle-protocol.md §F, "Attributes 2.0") each pet's stats come from
 * `resolveAttributes` instead, equipment and skills follow in the same order, and the higher
 * SPD strikes first. Range and temperament play no part in a duel.
 *
 * The snapshot and the ruleset must agree: a version 4 snapshot fights only under layout 4,
 * and a version 1 or 2 snapshot only before it. A mismatch is refused.
 */
export function replayDuelBattle(snapshot: BattleSnapshot, seed: Hex, ruleset: Ruleset): SimOutcome {
    const checked = assertBattleSnapshot(snapshot);
    const { attacker, defender } = checked;
    const layout = ruleset.schemaVersion ?? 1;
    if (layout >= 5) {
        // Layout 5 runs another engine; replaying it here would quietly use layout 4's rules.
        throw new Error('a ruleset layout 5 battle is replayed with replayEffectsBattle');
    }
    const attributes = checked.schemaVersion === ATTRIBUTES_DUEL_SCHEMA_VERSIONS.snapshot;
    if (attributes !== layout >= 4) {
        throw new Error(`a version ${checked.schemaVersion ?? 1} duel snapshot cannot be replayed under ruleset layout ${layout}`);
    }

    const bonus1 = bonusFromEquipment(attacker.equipment);
    const bonus2 = bonusFromEquipment(defender.equipment);
    if (!attributes) {
        return simulate(
            attacker.dna,
            attacker.rarity,
            attacker.level,
            attacker.skill,
            defender.dna,
            defender.rarity,
            defender.level,
            defender.skill,
            BigInt(seed),
            ruleset.skillConfig,
            bonus1,
            bonus2,
        );
    }

    const config = ruleset.attributes;
    if (!config) {
        throw new Error(`ruleset version ${ruleset.version} has no Attributes 2.0 values`);
    }
    const a = attributesPetOf(attacker);
    const b = attributesPetOf(defender);
    assertAttributesPet(a, config, 'attacker');
    assertAttributesPet(b, config, 'defender');
    const ra = resolveAttributes(a, config);
    const rb = resolveAttributes(b, config);
    return simulateAttrs(ra.attrs, attacker.skill, rb.attrs, defender.skill, BigInt(seed), ruleset.skillConfig, bonus1, bonus2, {
        spd1: ra.spd,
        spd2: rb.spd,
    });
}
