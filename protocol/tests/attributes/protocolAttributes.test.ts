import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
    assertBattleReceipt,
    assertBattleSnapshot,
    assertRuleset,
    assertTeamBattleReceipt,
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    type BattleCommitment,
    type BattleReceipt,
    computeProgression,
    hashBattleCommitment,
    hashBattleReceipt,
    hashBattleSnapshot,
    hashCombatLog,
    hashRuleset,
    hashTeamBattleReceipt,
    hashTeamBattleSnapshot,
    hashTeamCombatLog,
    parseRulesetBundle,
    type PetSnapshot,
    receiptFromWire,
    replayDuelBattle,
    replayTeamBattle,
    type Ruleset,
    SCHEMA_VERSIONS,
    serializeRuleset,
    SOURCE_DEFAULT_RULESET,
    type TeamBattleReceipt,
    TEAM_SOURCE_DEFAULT_RULESET,
    teamReceiptFromWire,
    verifyPetReceiptChain,
    verifyReceiptChain,
    verifyReceiptProgression,
    verifyTeamReceiptProgression,
    type WireBattleReceipt,
    type WireTeamBattleReceipt,
} from '../../src';

/**
 * contracts/test-vectors/protocol-attributes.json: every protocol object Attributes 2.0 added
 * (ruleset layout 4, duel snapshot 4, team snapshot 5, duel receipt 3, team receipt 4), rebuilt
 * from its wire form and hashed. A failure means an encoding drifted; fix the code, never the
 * vector (`AGENTS.md`). The older layouts are held by their own vector files, all unchanged.
 */
interface Named {
    name: string;
    note: string;
}
interface Vectors {
    rulesets: (Named & { bundle: string; expectedRulesetHash: string })[];
    duelSnapshots: (Named & { snapshot: unknown; expectedSnapshotHash: string })[];
    teamSnapshots: (Named & { snapshot: unknown; expectedSnapshotHash: string })[];
    commitments: (Named & { commitment: unknown; expectedCommitmentHash: string })[];
    duelReceipts: (Named & { receipt: WireBattleReceipt; expectedReceiptHash: string })[];
    teamReceipts: (Named & { receipt: WireTeamBattleReceipt; expectedReceiptHash: string })[];
}

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, '../../../contracts/test-vectors/protocol-attributes.json'), 'utf8')) as Vectors;

// The receipt converters are the public wire path for snapshots; the progression is a placeholder.
const placeholder = { petId: '0', lastOpponentId: '0' };
/** A copy of a pet without the named optional fields. */
function without(p: PetSnapshot, ...keys: ('trained' | 'bond' | 'equipment')[]): PetSnapshot {
    const copy = { ...p };
    for (const key of keys) delete copy[key];
    return copy;
}
const duelSnapshotFromWire = (w: unknown) =>
    receiptFromWire({ snapshot: w, progression: { attacker: placeholder, defender: placeholder } } as unknown as WireBattleReceipt).snapshot;
const teamSnapshotFromWire = (w: unknown) => teamReceiptFromWire({ snapshot: w, progression: [] } as unknown as WireTeamBattleReceipt).snapshot;

const RULESET = parseRulesetBundle(vectors.rulesets.find((r) => r.name === 'attributes-geared')!.bundle);
const PARAMS = { maxLevel: RULESET.maxLevel, attributes: RULESET.attributes! };
const duels = vectors.duelReceipts.map((c) => receiptFromWire(c.receipt));
const teams = vectors.teamReceipts.map((c) => teamReceiptFromWire(c.receipt));
const [firstDuel, linkedDuel] = duels as [BattleReceipt, BattleReceipt];
const [firstTeam] = teams as [TeamBattleReceipt];

describe('protocol-attributes.json', () => {
    it.each(vectors.rulesets)('ruleset layout 4: $name', (c) => {
        const ruleset = parseRulesetBundle(c.bundle);
        expect(ruleset.schemaVersion).toBe(4);
        expect(hashRuleset(ruleset)).toBe(c.expectedRulesetHash);
        expect(serializeRuleset(ruleset)).toBe(c.bundle);
    });

    it.each(vectors.duelSnapshots)('duel snapshot 4: $name', (c) => {
        const snapshot = duelSnapshotFromWire(c.snapshot);
        expect(snapshot.schemaVersion).toBe(4);
        expect(hashBattleSnapshot(snapshot)).toBe(c.expectedSnapshotHash);
    });

    it.each(vectors.teamSnapshots)('team snapshot 5: $name', (c) => {
        const snapshot = teamSnapshotFromWire(c.snapshot);
        expect(snapshot.schemaVersion).toBe(5);
        expect(hashTeamBattleSnapshot(snapshot)).toBe(c.expectedSnapshotHash);
    });

    it.each(vectors.commitments)('commitment: $name', (c) => {
        const w = c.commitment as BattleCommitment;
        expect(hashBattleCommitment({ ...w, snapshot: duelSnapshotFromWire(w.snapshot) })).toBe(c.expectedCommitmentHash);
    });

    it.each(vectors.duelReceipts)('duel receipt 3: $name', (c) => {
        expect(hashBattleReceipt(receiptFromWire(c.receipt))).toBe(c.expectedReceiptHash);
    });

    it.each(vectors.teamReceipts)('team receipt 4: $name', (c) => {
        expect(hashTeamBattleReceipt(teamReceiptFromWire(c.receipt))).toBe(c.expectedReceiptHash);
    });

    // The receipts are only worth pinning if they are true. Replay each one from scratch.
    it.each(duels.map((r) => [r.battleId, r] as const))('replays duel %s to its result, log and Bond', (_id, r) => {
        expect(hashRuleset(RULESET)).toBe(r.rulesetHash);
        const outcome = replayDuelBattle(r.snapshot, r.seed, RULESET);
        expect(outcome.result.firstWins).toBe(r.result.attackerWon);
        expect(outcome.result.rounds).toBe(r.result.rounds);
        expect(outcome.result.winnerHpRemaining).toBe(r.result.winnerHpRemaining);
        expect(hashCombatLog(outcome)).toBe(r.combatLogHash);
        expect(verifyReceiptProgression(r, PARAMS)).toEqual({ ok: true });
        // Every fighter leaves with one more Bond, or two for a Loyal pet.
        expect(r.progression.attacker.bond).toBe(Math.min(1000, (r.snapshot.attacker.bond ?? 0) + 2));
        expect(r.progression.defender.bond).toBe(Math.min(1000, (r.snapshot.defender.bond ?? 0) + 1));
    });

    it('replays the team receipt to its result, log and Bond', () => {
        const outcome = replayTeamBattle(firstTeam.snapshot, firstTeam.seed, RULESET);
        expect(outcome.result.attackerWins).toBe(firstTeam.result.attackerWon);
        expect(hashTeamCombatLog(outcome)).toBe(firstTeam.combatLogHash);
        expect(verifyTeamReceiptProgression(firstTeam, PARAMS)).toEqual({ ok: true });
        expect(firstTeam.progression.every((p) => typeof p.bond === 'number')).toBe(true);
    });

    it('chains duel and team receipts under one key, and per pet', () => {
        expect(verifyReceiptChain([firstDuel, linkedDuel, firstTeam])).toEqual({ ok: true });
        expect(verifyPetReceiptChain(41n, [firstDuel, linkedDuel])).toEqual({ ok: true });
    });

    it('catches a Bond the battle did not earn', () => {
        const forged = { ...linkedDuel, progression: { ...linkedDuel.progression, attacker: { ...linkedDuel.progression.attacker, bond: 1000 } } };
        const result = verifyReceiptProgression(forged, PARAMS);
        expect(result.ok).toBe(false);
        expect(JSON.stringify(result)).toMatch(/attacker\.bond: expected \d+, got 1000/);
    });
});

describe('Attributes 2.0 versioning', () => {
    it('registers the new layouts and keeps every old one', () => {
        expect(SCHEMA_VERSIONS.snapshot).toBe(5);
        // Layout 5 (item effects) raised the registry past 4; what this pins is that 4 is in it.
        expect(SCHEMA_VERSIONS.ruleset).toBeGreaterThanOrEqual(4);
        expect(SCHEMA_VERSIONS.receipt).toBe(4);
    });

    it('leaves the rulesets served today exactly where they were', () => {
        expect(SOURCE_DEFAULT_RULESET.schemaVersion).toBe(2);
        expect(SOURCE_DEFAULT_RULESET.engineVersion).toBe(2);
        expect(TEAM_SOURCE_DEFAULT_RULESET.schemaVersion).toBe(3);
        expect(TEAM_SOURCE_DEFAULT_RULESET.engineVersion).toBe(2);
        expect(ATTRIBUTES_SOURCE_DEFAULT_RULESET.engineVersion).toBe(3);
    });

    it('requires the Attributes 2.0 values at layout 4, refuses them before, and requires the speed order', () => {
        const { attributes, ...withoutAttributes } = ATTRIBUTES_SOURCE_DEFAULT_RULESET;
        expect(attributes).toBeDefined();
        expect(() => assertRuleset(withoutAttributes as Ruleset)).toThrow(/requires attributes/);
        expect(() => assertRuleset({ ...TEAM_SOURCE_DEFAULT_RULESET, attributes: attributes! })).toThrow(/cannot carry the Attributes 2.0 values/);
        expect(() =>
            assertRuleset({ ...ATTRIBUTES_SOURCE_DEFAULT_RULESET, teamConfig: { ...ATTRIBUTES_SOURCE_DEFAULT_RULESET.teamConfig!, turnOrder: 'int' } }),
        ).toThrow(/must be 'speed' under ruleset layout 4/);
    });

    it('refuses cuts that do not ascend, a zero bondMax, and an unknown bundle key', () => {
        const base = ATTRIBUTES_SOURCE_DEFAULT_RULESET;
        expect(() => assertRuleset({ ...base, attributes: { ...base.attributes!, tierCuts: [298, 298, 390, 430, 459, 492] } })).toThrow(/must ascend/);
        expect(() => assertRuleset({ ...base, attributes: { ...base.attributes!, bondMax: 0 } })).toThrow(/bondMax must be at least 1/);
        const bundle = JSON.parse(serializeRuleset(base)) as { attributes: Record<string, unknown> };
        bundle.attributes.surprise = 1;
        expect(() => parseRulesetBundle(JSON.stringify(bundle))).toThrow(/attributes has unexpected keys: surprise/);
    });

    it('moves the hash with every Attributes 2.0 value', () => {
        const base = ATTRIBUTES_SOURCE_DEFAULT_RULESET;
        const hash = hashRuleset(base);
        const attributes = base.attributes!;
        for (const [field, value] of Object.entries(attributes)) {
            const moved = Array.isArray(value) ? value.map((v: number, i: number) => (i === 5 ? v + 1 : v)) : (value as number) + 1;
            expect(hashRuleset({ ...base, attributes: { ...attributes, [field]: moved } }), field).not.toBe(hash);
        }
    });

    it('holds a snapshot\'s pets to its layout', () => {
        const snapshot = duelSnapshotFromWire(vectors.duelSnapshots[0]!.snapshot);
        // Layout 4 pets need their trained points and Bond.
        expect(() => assertBattleSnapshot({ ...snapshot, attacker: without(snapshot.attacker, 'trained') })).toThrow(/trained is required/);
        expect(() => assertBattleSnapshot({ ...snapshot, defender: without(snapshot.defender, 'bond') })).toThrow(/bond is required/);
        expect(() => assertBattleSnapshot({ ...snapshot, attacker: { ...snapshot.attacker, rarity: 8 } })).toThrow(/rarity must be 1-7/);
        // An older layout has nowhere to put them, and no room for 24-digit DNA.
        expect(() => assertBattleSnapshot({ ...snapshot, schemaVersion: 2 })).toThrow();
        const legacy = (p: PetSnapshot, dna: bigint) => ({ ...without(p, 'trained', 'bond'), dna, rarity: 1 });
        expect(() =>
            assertBattleSnapshot({ ...snapshot, schemaVersion: 2, attacker: { ...legacy(snapshot.attacker, 1234567890123456n), bond: 5 }, defender: legacy(snapshot.defender, 9876543210987654n) }),
        ).toThrow(/cannot carry trained points or Bond/);
    });

    it('pairs each receipt version with its snapshot version and Bond', () => {
        // A version 1 receipt cannot carry a version 4 snapshot, nor Bond.
        expect(() => assertBattleReceipt({ ...firstDuel, schemaVersion: 1 })).toThrow(/cannot carry a version 4 snapshot/);
        const defenderWithoutBond = { ...firstDuel.progression.defender };
        delete defenderWithoutBond.bond;
        const noBond = { ...firstDuel, progression: { ...firstDuel.progression, defender: defenderWithoutBond } };
        expect(() => assertBattleReceipt(noBond)).toThrow(/bond is required/);
        // A version 4 team receipt cannot be read as version 2.
        expect(() => assertTeamBattleReceipt({ ...firstTeam, schemaVersion: 2 })).toThrow(/cannot carry a version 5 snapshot/);
    });

    it('needs the ruleset\'s Attributes 2.0 values to compute Bond', () => {
        expect(() => computeProgression(firstDuel.snapshot, true, { maxLevel: 100 })).toThrow(/Attributes 2.0 values to compute Bond/);
    });
});
