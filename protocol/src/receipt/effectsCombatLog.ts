import { type EffectEvent, type EffectsOutcome, NO_SLOT } from '../combat/effects';
import { EFFECTS_TEAM_SCHEMA_VERSIONS } from '../domain/schemaVersions';
import type { Hex } from '../encoding/bytes';
import { DOMAIN_TAGS } from '../encoding/domain';
import { keccak256Hex } from '../encoding/hash';
import { CanonicalWriter } from '../encoding/writer';

/**
 * A layout 5 battle's combat log: combat log schema version 3, for duels and team battles
 * alike (docs/battle-protocol.md §F, "Item effects: ruleset layout 5").
 *
 * Its job is the other logs' (see `./combatLog`): binding its hash into the receipt stops the
 * playback and the result telling two different stories. Effects add events a log of one row a
 * strike has no room for (a burn at round start, thorns, an area hit, a save), so this one is a
 * list of events, each naming the side and slot of its actor and of the pet it reached.
 */
export function encodeEffectsCombatLog(outcome: EffectsOutcome): Uint8Array {
    const writer = CanonicalWriter.withDomain(DOMAIN_TAGS.COMBAT_LOG).u16(EFFECTS_TEAM_SCHEMA_VERSIONS.combatLog);
    for (const side of outcome.startHp) {
        writer.array(side, (w, hp) => w.u32(Number(hp)));
    }
    return writer.array(outcome.log, (w, event) => writeEvent(w, event)).build();
}

/** A layout 5 battle's `combatLogHash`. */
export function hashEffectsCombatLog(outcome: EffectsOutcome): Hex {
    return keccak256Hex(encodeEffectsCombatLog(outcome));
}

function writeEvent(writer: CanonicalWriter, e: EffectEvent): void {
    writer
        .u32(e.round)
        .u8(e.kind)
        .u8(e.side)
        .u8(e.actor === NO_SLOT ? NO_SLOT : e.actor)
        .u8(e.victimSide)
        .u8(e.target)
        .u8(e.victim)
        .u32(e.flags >>> 0)
        .u32(Number(e.damage))
        .u32(Number(e.absorbed))
        .u16(e.elementMult)
        .u8(e.combo)
        .u32(Number(e.heal))
        .optional(e.healed, (w, slot) => w.u8(slot))
        .u32(Number(e.victimHpAfter));
}
