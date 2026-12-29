import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clearPublishedRulesetCache } from '@features/battle/ledger/rulesetBundle.store';

import {
    EFFECT_KINDS,
    EFFECTS_SOURCE_DEFAULT_RULESET,
    type EffectsOutcome,
    hashEffectsCombatLog,
    type Hex,
    parseRulesetBundle,
    type PetProgression,
    publishRuleset,
    replayEffectsBattle,
    type Ruleset,
} from '@cryptopets/protocol';

vi.mock('@config/env', () => ({ env: { battle: { cooldownSeconds: 900 }, inventory: { dropsEnabled: true } } }));
vi.mock('@config/prisma', () => ({
    prisma: {
        battleLedger: { findUnique: vi.fn() },
        battleRuleset: { findUnique: vi.fn() },
    },
}));
vi.mock('@features/battle/ledger', async () => {
    const codec = await vi.importActual<typeof import('../../../../src/features/battle/ledger/snapshot.codec')>(
        '../../../../src/features/battle/ledger/snapshot.codec',
    );
    return {
        applyTransition: vi.fn(),
        completeOutbox: vi.fn(),
        decodeStoredSnapshot: codec.decodeStoredSnapshot,
        decodeStoredTeamSnapshot: codec.decodeStoredTeamSnapshot,
        OUTBOX_TOPICS: { verify: 'verify', sign: 'sign', publish: 'publish' },
        ...(await vi.importActual<typeof import('@features/battle/ledger/rulesetBundle.store')>(
            '@features/battle/ledger/rulesetBundle.store',
        )),
    };
});
vi.mock('@features/battle/signer', () => ({
    activeSigningKey: vi.fn(),
    sign: vi.fn(),
    signerBackendError: vi.fn(),
    SignerRefusedError: class SignerRefusedError extends Error {},
}));
vi.mock('@features/inventory', () => ({ recordBattleDrops: vi.fn() }));
vi.mock('@grpc-client/verifyBattle', async () => ({
    ...(await vi.importActual<object>('@grpc-client/verifyBattle')),
    callVerifyBattle: vi.fn(),
    callVerifyTeamBattle: vi.fn(),
    callVerifyEffectsBattle: vi.fn(),
}));
vi.mock('@ws/battleRoomSocket', () => ({ notifyBattleRoomIfPresent: vi.fn() }));

import { prisma } from '@config/prisma';
import { applyTransition, decodeStoredSnapshot, decodeStoredTeamSnapshot } from '@features/battle/ledger';
import { callVerifyBattle, callVerifyEffectsBattle, callVerifyTeamBattle } from '@grpc-client/verifyBattle';
import { processComputeMessage } from '../../../../src/features/battle/worker/compute.worker';
import { processTeamCompute, processTeamVerify } from '../../../../src/features/battle/worker/team.worker';
import { processVerifyMessage } from '../../../../src/features/battle/worker/verify.worker';

/**
 * The compute and verify stages under ruleset layout 5 (docs/battle-protocol.md §F, "Item
 * effects: ruleset layout 5"), driven with the layout 4 duel and team receipts in
 * protocol-attributes.json, their pets dressed in items whose effects a small layout 5 ruleset
 * declares. Both kinds must leave the layout 4 engines alone and fight on the item effects one.
 */
const vectors = JSON.parse(readFileSync(join(__dirname, '../../../../../contracts/test-vectors/protocol-attributes.json'), 'utf8')) as {
    rulesets: { name: string; bundle: string }[];
    duelReceipts: { receipt: Record<string, any> }[];
    teamReceipts: { receipt: Record<string, any> }[];
};
const GEARED = parseRulesetBundle(vectors.rulesets.find((r) => r.name === 'attributes-geared')!.bundle);
const bare = (itemType: bigint, slot: number) => ({ itemType, slot, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 });
const RULESET: Ruleset = {
    ...EFFECTS_SOURCE_DEFAULT_RULESET,
    itemCatalog: [...GEARED.itemCatalog, bare(1001n, 1), bare(1002n, 2), bare(1003n, 2)],
    itemEffects: [
        { itemType: 1001n, kind: EFFECT_KINDS.lifesteal, a: 2500, b: 2, c: 0, bonusKind: 0, bonus: 0 },
        { itemType: 1002n, kind: EFFECT_KINDS.thorns, a: 2000, b: 0, c: 0, bonusKind: 0, bonus: 0 },
        { itemType: 1003n, kind: EFFECT_KINDS.lifesteal, a: 1000, b: 2, c: 0, bonusKind: 0, bonus: 0 },
    ],
};
const PUBLISHED = publishRuleset(RULESET);

const wireItem = (itemType: string, slot: number) => ({ slot, itemType, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 });
const DUEL = vectors.duelReceipts[0]!.receipt;
const DUEL_SNAPSHOT = {
    ...DUEL.snapshot,
    // The attacker keeps its stat sword and adds an armour with lifesteal; the defender wears thorns.
    attacker: { ...DUEL.snapshot.attacker, equipment: [...DUEL.snapshot.attacker.equipment, wireItem('1001', 1)] },
    defender: { ...DUEL.snapshot.defender, equipment: [wireItem('1002', 2)] },
};
const TEAM = vectors.teamReceipts[0]!.receipt;
const TEAM_SNAPSHOT = {
    ...TEAM.snapshot,
    attackers: TEAM.snapshot.attackers.map((m: any, i: number) => (i === 0 ? { ...m, pet: { ...m.pet, equipment: [wireItem('1002', 2)] } } : m)),
};
const MESSAGE = { id: 'msg_1', battleId: 'battle_1' } as never;

function row(kind: 'duel' | 'team', state: string, patch: Record<string, unknown> = {}) {
    const receipt = kind === 'duel' ? DUEL : TEAM;
    return {
        battleId: 'battle_1',
        kind,
        state,
        snapshot: kind === 'duel' ? DUEL_SNAPSHOT : TEAM_SNAPSHOT,
        rulesetHash: PUBLISHED.hash,
        seed: receipt.seed,
        roomId: null,
        ...patch,
    } as never;
}

/** The TypeScript side's own answer for a kind, computed here rather than by the worker. */
function expected(kind: 'duel' | 'team'): EffectsOutcome {
    const snapshot = kind === 'duel' ? decodeStoredSnapshot(DUEL_SNAPSHOT) : decodeStoredTeamSnapshot(TEAM_SNAPSHOT);
    return replayEffectsBattle(snapshot, (kind === 'duel' ? DUEL : TEAM).seed as Hex, RULESET);
}

/** What an honest Go port answers: the same fight and progression, in the wire's shape. */
function goWire(outcome: EffectsOutcome, progression: PetProgression[]) {
    return {
        attackerWins: outcome.result.attackerWins,
        rounds: outcome.result.rounds,
        winnerHpRemaining: outcome.result.winnerHpRemaining,
        attackerStartHp: outcome.startHp[0].map(Number),
        defenderStartHp: outcome.startHp[1].map(Number),
        log: outcome.log.map((e) => ({
            ...e,
            damage: String(e.damage),
            absorbed: String(e.absorbed),
            heal: String(e.heal),
            healed: e.healed ?? -1,
            victimHpAfter: String(e.victimHpAfter),
        })),
        progression: progression.map((p) => ({ ...p, petId: String(p.petId), lastOpponentId: String(p.lastOpponentId), bond: p.bond ?? 0 })),
    };
}

let transitions: Record<string, any>[];

beforeEach(() => {
    clearPublishedRulesetCache();
    vi.clearAllMocks();
    transitions = [];
    vi.mocked(prisma.battleRuleset.findUnique).mockResolvedValue({ bundle: JSON.parse(PUBLISHED.json) } as never);
    vi.mocked(applyTransition).mockImplementation((async (request: Record<string, unknown>) => {
        transitions.push(request);
        return { applied: true, state: request.to };
    }) as never);
});

/** Runs compute for a kind through its worker's own entry point, and returns the stored patch. */
async function compute(kind: 'duel' | 'team'): Promise<Record<string, any>> {
    if (kind === 'duel') {
        vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue(row('duel', 'seeded'));
        await processComputeMessage(MESSAGE, 1_700_000_000);
    } else {
        await processTeamCompute(row('team', 'seeded'), MESSAGE, 1_700_000_000);
    }
    expect(transitions[0]).toMatchObject({ from: 'seeded', to: 'computed', outbox: [{ topic: 'verify' }] });
    return transitions[0]!.patch;
}

describe('compute', () => {
    it('fights a duel on the item effects engine and stores combat log 3 with its start HP', async () => {
        const patch = await compute('duel');
        const outcome = expected('duel');
        expect(patch).toMatchObject({
            attackerWon: outcome.result.attackerWins,
            rounds: outcome.result.rounds,
            winnerHpRemaining: outcome.result.winnerHpRemaining,
            combatLogHash: hashEffectsCombatLog(outcome),
        });
        expect(patch.combatLog.startHp).toEqual(outcome.startHp.map((side) => side.map(String)));
        expect(patch.combatLog.log).toHaveLength(outcome.log.length);
        // The duel's progression keeps the shape the duel sign stage reads, with Bond.
        expect(Object.keys(patch.progression)).toEqual(['attacker', 'defender']);
        expect(typeof patch.progression.attacker.bond).toBe('number');
        // The effects really reached the fight: the defender's thorns answer a strike.
        expect(outcome.log.some((e) => e.kind === 7)).toBe(true);
    });

    it('fights a team battle on the same engine, with six progressions', async () => {
        const patch = await compute('team');
        const outcome = expected('team');
        expect(patch.combatLogHash).toBe(hashEffectsCombatLog(outcome));
        expect(patch.progression).toHaveLength(6);
    });
});

describe('verify', () => {
    async function verify(kind: 'duel' | 'team', tamper?: (wire: ReturnType<typeof goWire>) => void) {
        const patch = await compute(kind);
        transitions = [];
        const outcome = expected(kind);
        const progression = (kind === 'duel' ? [patch.progression.attacker, patch.progression.defender] : patch.progression) as PetProgression[];
        const wire = goWire(outcome, progression);
        tamper?.(wire);
        vi.mocked(callVerifyEffectsBattle).mockResolvedValue({ ok: true, response: wire } as never);
        const computed = row(kind, 'computed', patch);
        if (kind === 'duel') {
            vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue(computed);
            await processVerifyMessage(MESSAGE, 1_700_000_000);
        } else {
            await processTeamVerify(computed, MESSAGE, 1_700_000_000);
        }
        return vi.mocked(callVerifyEffectsBattle).mock.calls[0]?.[0];
    }

    it('sends a duel placed as the specification places it, with the effects the ruleset declares', async () => {
        const sent = await verify('duel');
        expect(sent).toMatchObject({ duel: true, effectConfig: RULESET.effectConfig, teamConfig: { turnOrder: 'speed' } });
        // Layout 4's stat block, labelled layout 4: the Go server refuses any other number there.
        expect(sent?.statRules.layout).toBe(4);
        expect(sent?.attackers.map((p) => [p.placed.col, p.placed.row, p.placed.tactic])).toEqual([[2, 1, 'focus']]);
        // The stat sword has no effect row; the armour's lifesteal comes from the ruleset by item type.
        expect(sent?.attackers[0]?.effects).toEqual([{ kind: EFFECT_KINDS.lifesteal, a: 2500, b: 2, c: 0, bonusKind: 0, bonus: 0 }]);
        expect(sent?.roster[0]?.effects).toEqual([{ kind: EFFECT_KINDS.thorns, a: 2000, b: 0, c: 0, bonusKind: 0, bonus: 0 }]);
        expect(transitions[0]).toMatchObject({ from: 'computed', to: 'verified', outbox: [{ topic: 'sign' }] });
        // The layout 4 verify calls are left alone.
        expect(callVerifyBattle).not.toHaveBeenCalled();
    });

    it('sends a team battle with every placement as frozen', async () => {
        const sent = await verify('team');
        expect(sent?.duel).toBe(false);
        expect(sent?.attackers.map((p) => [p.placed.col, p.placed.row, p.placed.tactic])).toEqual(
            TEAM_SNAPSHOT.attackers.map((m: any) => [m.col, m.row, m.tactic]),
        );
        expect(transitions[0]).toMatchObject({ to: 'verified' });
        expect(callVerifyTeamBattle).not.toHaveBeenCalled();
    });

    it('fails a duel when one event differs, even with the result unchanged', async () => {
        await verify('duel', (wire) => {
            wire.log[0] = { ...wire.log[0]!, absorbed: String(Number(wire.log[0]!.absorbed) + 1) };
        });
        expect(transitions[0]).toMatchObject({ to: 'verification_failed' });
        expect(transitions[0]!.patch.failureReason).toMatch(/combatLogHash/);
    });

    it('fails a team battle when one fighter progresses differently', async () => {
        await verify('team', (wire) => {
            wire.progression[4] = { ...wire.progression[4]!, bond: wire.progression[4]!.bond + 1 };
        });
        expect(transitions[0]!.patch.failureReason).toMatch(/fighter 4\.bond/);
    });

    it('treats an unreachable verifier as a retry, never as a pass', async () => {
        const patch = await compute('duel');
        transitions = [];
        vi.mocked(callVerifyEffectsBattle).mockResolvedValue({ ok: false, reason: 'transport-error', detail: 'down' } as never);
        vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue(row('duel', 'computed', patch));
        await expect(processVerifyMessage(MESSAGE, 1_700_000_000)).rejects.toThrow(/layout 5 verification unavailable/);
        expect(transitions).toHaveLength(0);
    });
});
