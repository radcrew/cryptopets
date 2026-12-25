import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clearPublishedRulesetCache } from '@features/battle/ledger/rulesetBundle.store';

import {
    ATTRIBUTES_DUEL_SCHEMA_VERSIONS,
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    computeProgression,
    deriveBattleSeed,
    hashBattleSnapshot,
    hashCombatLog,
    hashRuleset,
    publishRuleset,
    QUICKNET,
    replayDuelBattle,
    roundTime,
    simulate,
    SOURCE_DEFAULT_RULESET,
} from '@cryptopets/protocol';

vi.mock('@config/prisma', () => ({
    prisma: {
        battleLedger: { findUnique: vi.fn() },
        battleRuleset: { findUnique: vi.fn() },
    },
}));

// The snapshot codec is pure and stays real. Stubbing it would let these tests pass
// against a decoder production does not use, which is exactly how the signing worker's
// schemaVersion bug survived a green suite.
vi.mock('@features/battle/ledger', async () => ({
    applyTransition: vi.fn(),
    completeOutbox: vi.fn(),
    OUTBOX_TOPICS: { sign: 'sign' },
    ...(await vi.importActual<typeof import('@features/battle/ledger/rulesetBundle.store')>(
        '@features/battle/ledger/rulesetBundle.store',
    )),
    ...(await vi.importActual<typeof import('@features/battle/ledger/snapshot.codec')>(
        '@features/battle/ledger/snapshot.codec',
    )),
}));

// Only the network call is replaced; verifyPetInputs is a pure mapping and stays real.
vi.mock('@grpc-client/verifyBattle', async () => ({
    ...(await vi.importActual<object>('@grpc-client/verifyBattle')),
    callVerifyBattle: vi.fn(),
}));

vi.mock('@ws/battleRoomSocket', () => ({
    notifyBattleRoomIfPresent: vi.fn(),
}));

import { prisma } from '@config/prisma';
import { applyTransition, completeOutbox } from '@features/battle/ledger';
import { processVerifyMessage } from '@features/battle/worker';
import { callVerifyBattle } from '@grpc-client/verifyBattle';
import { notifyBattleRoomIfPresent } from '@ws/battleRoomSocket';

const RULESET_HASH = hashRuleset(SOURCE_DEFAULT_RULESET);
const NOW = roundTime(QUICKNET, 1000) + 5;
const DOMAIN = { chainId: 'eip155:84532', deploymentId: 'base-sepolia-live' };

const ATTACKER_FIXTURE = {
    petId: '1',
    owner: '0xabcdef0123456789abcdef0123456789abcdef01',
    dna: '1234567890123456',
    rarity: 3,
    level: 10,
    skill: 4,
    xp: 120,
    lastOpponentId: '0',
    streak: 0,
    readyAt: NOW - 100,
    sourceVersion: '1000',
};
const DEFENDER_FIXTURE = {
    ...ATTACKER_FIXTURE,
    petId: '2',
    owner: '0x2222222222222222222222222222222222222222',
    dna: '6543210987654321',
    rarity: 2,
    level: 11,
    skill: 7,
    lastOpponentId: '1',
    streak: 2,
};

const SNAPSHOT = { domain: DOMAIN, attacker: ATTACKER_FIXTURE, defender: DEFENDER_FIXTURE, takenAt: NOW - 6 };

const seed = deriveBattleSeed({
    domain: DOMAIN as never,
    drandRandomness: '0xfe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd',
    battleId: 'btl_1',
    snapshotHash: `0x${'11'.repeat(32)}`,
    rulesetHash: RULESET_HASH,
});

const outcome = simulate(
    BigInt(ATTACKER_FIXTURE.dna),
    ATTACKER_FIXTURE.rarity,
    ATTACKER_FIXTURE.level,
    ATTACKER_FIXTURE.skill,
    BigInt(DEFENDER_FIXTURE.dna),
    DEFENDER_FIXTURE.rarity,
    DEFENDER_FIXTURE.level,
    DEFENDER_FIXTURE.skill,
    seed.value,
    SOURCE_DEFAULT_RULESET.skillConfig,
);
const combatLogHash = hashCombatLog(outcome);
const progression = computeProgression(
    {
        domain: DOMAIN as never,
        attacker: {
            ...ATTACKER_FIXTURE,
            petId: 1n,
            dna: BigInt(ATTACKER_FIXTURE.dna),
            lastOpponentId: 0n,
            sourceVersion: BigInt(ATTACKER_FIXTURE.sourceVersion),
        } as never,
        defender: {
            ...DEFENDER_FIXTURE,
            petId: 2n,
            dna: BigInt(DEFENDER_FIXTURE.dna),
            lastOpponentId: 1n,
            sourceVersion: BigInt(DEFENDER_FIXTURE.sourceVersion),
        } as never,
        takenAt: SNAPSHOT.takenAt,
    },
    outcome.result.firstWins,
);

const BATTLE = {
    battleId: 'btl_1',
    rulesetHash: RULESET_HASH,
    snapshot: SNAPSHOT,
    seed: seed.hex,
    state: 'computed',
    attackerWon: outcome.result.firstWins,
    rounds: outcome.result.rounds,
    winnerHpRemaining: outcome.result.winnerHpRemaining,
    combatLogHash,
    progression: JSON.parse(JSON.stringify(progression, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))),
    roomId: 'room_1',
};

const MESSAGE = { id: 'msg_1', battleId: 'btl_1', topic: 'verify', payload: {}, attempts: 1 };

/** Converts the real TS outcome/progression into the shape Go's wire response takes. */
function goWireAgreeing() {
    return {
        firstWins: outcome.result.firstWins,
        rounds: outcome.result.rounds,
        winnerHpRemaining: outcome.result.winnerHpRemaining,
        startHp1: Number(outcome.startHp1),
        startHp2: Number(outcome.startHp2),
        log: outcome.log.map((e) => ({
            round: e.round,
            attacker: e.attacker,
            isMagic: e.isMagic,
            crit: e.crit,
            damage: e.damage.toString(),
            heal: e.heal.toString(),
            elementMult: e.elementMult,
            furyTriggered: e.furyTriggered,
            rebirthTriggered: e.rebirthTriggered,
            hp1After: Number(e.hp1After),
            hp2After: Number(e.hp2After),
        })),
        attacker: {
            petId: progression.attacker.petId.toString(),
            won: progression.attacker.won,
            decayShift: progression.attacker.decayShift,
            xpAwarded: progression.attacker.xpAwarded,
            lastOpponentId: progression.attacker.lastOpponentId.toString(),
            streak: progression.attacker.streak,
            level: progression.attacker.level,
            xp: progression.attacker.xp,
            leveledUp: progression.attacker.leveledUp,
        },
        defender: {
            petId: progression.defender.petId.toString(),
            won: progression.defender.won,
            decayShift: progression.defender.decayShift,
            xpAwarded: progression.defender.xpAwarded,
            lastOpponentId: progression.defender.lastOpponentId.toString(),
            streak: progression.defender.streak,
            level: progression.defender.level,
            xp: progression.defender.xp,
            leveledUp: progression.defender.leveledUp,
        },
    };
}

beforeEach(() => {
    clearPublishedRulesetCache();
    vi.clearAllMocks();
    vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue(BATTLE as never);
    const { json } = publishRuleset(SOURCE_DEFAULT_RULESET);
    vi.mocked(prisma.battleRuleset.findUnique).mockResolvedValue({ bundle: JSON.parse(json) } as never);
});

describe('agreement', () => {
    it('moves to verified and enqueues sign when everything matches', async () => {
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: goWireAgreeing() as never });

        await processVerifyMessage(MESSAGE, NOW);

        const call = vi.mocked(applyTransition).mock.calls[0]![0] as { from: string; to: string; outbox: { topic: string }[] };
        expect(call.from).toBe('computed');
        expect(call.to).toBe('verified');
        expect(call.outbox[0]!.topic).toBe('sign');
        expect(completeOutbox).toHaveBeenCalled();
        expect(notifyBattleRoomIfPresent).toHaveBeenCalledWith('room_1', {
            type: 'battle-updated',
            battleId: 'btl_1',
            state: 'verified',
        });
    });

    it('recomputes the combat-log hash from Go structured log using the real canonical encoder', async () => {
        // Not comparing a hash Go sent — Go never sends one. This is the property that
        // makes the check meaningful: the same encoder, fed two engines' outputs.
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: goWireAgreeing() as never });
        await processVerifyMessage(MESSAGE, NOW);
        expect(vi.mocked(applyTransition).mock.calls[0]![0]).toMatchObject({ to: 'verified' });
    });
});

describe('disagreement', () => {
    it('moves to verification_failed and retains both outputs when the winner disagrees', async () => {
        const wire = goWireAgreeing();
        wire.firstWins = !wire.firstWins;
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: wire as never });

        await processVerifyMessage(MESSAGE, NOW);

        const call = vi.mocked(applyTransition).mock.calls.at(-1)![0] as {
            to: string;
            patch: { failureReason: string; verificationDetail: { mismatches: string[] } };
        };
        expect(call.to).toBe('verification_failed');
        expect(call.patch.failureReason).toContain('winner');
        expect(call.patch.verificationDetail.mismatches.length).toBeGreaterThan(0);
        expect(notifyBattleRoomIfPresent).toHaveBeenCalledWith('room_1', {
            type: 'battle-updated',
            battleId: 'btl_1',
            state: 'verification_failed',
        });
    });

    it('flags a progression mismatch even when the fight result agrees', async () => {
        const wire = goWireAgreeing();
        wire.attacker.xp = wire.attacker.xp + 9999;
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: wire as never });

        await processVerifyMessage(MESSAGE, NOW);

        const call = vi.mocked(applyTransition).mock.calls[0]![0] as { to: string; patch: { failureReason: string } };
        expect(call.to).toBe('verification_failed');
        expect(call.patch.failureReason).toContain('attacker.xp');
    });

    it('flags a combat-log divergence even when the summary result agrees', async () => {
        const wire = goWireAgreeing();
        wire.log[0]!.damage = String(BigInt(wire.log[0]!.damage) + 1n);
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: wire as never });

        await processVerifyMessage(MESSAGE, NOW);

        const call = vi.mocked(applyTransition).mock.calls[0]![0] as { to: string; patch: { failureReason: string } };
        expect(call.to).toBe('verification_failed');
        expect(call.patch.failureReason).toContain('combatLogHash');
    });

    it('never signs on a mismatch: no sign message is ever enqueued', async () => {
        const wire = goWireAgreeing();
        wire.rounds = wire.rounds + 1;
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: wire as never });

        await processVerifyMessage(MESSAGE, NOW);

        const call = vi.mocked(applyTransition).mock.calls[0]![0] as { outbox?: unknown[] };
        expect(call.outbox ?? []).toEqual([]);
    });
});

describe('a verification failure is not a disagreement', () => {
    it('throws when indexer-go is unreachable, rather than treating it as a mismatch', async () => {
        vi.mocked(callVerifyBattle).mockResolvedValue({
            ok: false,
            reason: 'transport-error',
            detail: 'deadline exceeded',
        });

        await expect(processVerifyMessage(MESSAGE, NOW)).rejects.toThrow(/deadline exceeded/);
        // A real failure must go through the dispatcher's backoff, not be recorded as a
        // verified/verification_failed transition.
        expect(applyTransition).not.toHaveBeenCalled();
    });

    it('throws when indexer-go is not configured', async () => {
        vi.mocked(callVerifyBattle).mockResolvedValue({
            ok: false,
            reason: 'not-configured',
            detail: 'INDEXER_GRPC_ADDR is not set',
        });
        await expect(processVerifyMessage(MESSAGE, NOW)).rejects.toThrow(/not-configured|not set/);
    });
});

describe('idempotence', () => {
    it('completes without acting when the battle has already moved on', async () => {
        vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue({ ...BATTLE, state: 'verified' } as never);
        await processVerifyMessage(MESSAGE, NOW);
        expect(applyTransition).not.toHaveBeenCalled();
        expect(completeOutbox).toHaveBeenCalled();
    });

    it('completes without acting when the battle no longer exists', async () => {
        vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue(null);
        await processVerifyMessage(MESSAGE, NOW);
        expect(applyTransition).not.toHaveBeenCalled();
        expect(completeOutbox).toHaveBeenCalled();
    });

    it('throws if computed but missing a computed field, rather than verifying garbage', async () => {
        vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue({ ...BATTLE, combatLogHash: null } as never);
        await expect(processVerifyMessage(MESSAGE, NOW)).rejects.toThrow(/missing a computed field/);
    });
});

/**
 * Bond is part of what the two engines must agree on under layout 4 (docs/battle-protocol.md §F,
 * "Attributes 2.0"), so a disagreement holds the battle the way an XP disagreement does. Before
 * layout 4 the TypeScript side carries no Bond and Go reports the proto default of zero, which
 * must not read as a disagreement.
 */
describe('Bond', () => {
    const LAYOUT4_HASH = hashRuleset(ATTRIBUTES_SOURCE_DEFAULT_RULESET);
    const trained = { hp: 3, atk: 12, def: 0, int: 6, mdef: 0, spd: 9 };
    const A = { ...ATTACKER_FIXTURE, dna: '398173550000187130456207', rarity: 1, level: 21, trained, bond: 430 };
    const D = { ...DEFENDER_FIXTURE, dna: '150104034124040404040000', rarity: 1, level: 21, trained: { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 }, bond: 0 };
    const stored = { domain: DOMAIN, attacker: A, defender: D, takenAt: NOW - 6, schemaVersion: ATTRIBUTES_DUEL_SCHEMA_VERSIONS.snapshot };
    const pet = (p: typeof A) => ({ ...p, petId: BigInt(p.petId), dna: BigInt(p.dna), lastOpponentId: BigInt(p.lastOpponentId), sourceVersion: BigInt(p.sourceVersion) });
    const decoded = { domain: DOMAIN as never, attacker: pet(A) as never, defender: pet(D) as never, takenAt: stored.takenAt, schemaVersion: stored.schemaVersion };
    const layoutSeed = deriveBattleSeed({
        domain: DOMAIN as never,
        drandRandomness: `0x${'ab'.repeat(32)}`,
        battleId: 'btl_1',
        snapshotHash: hashBattleSnapshot(decoded),
        rulesetHash: LAYOUT4_HASH,
    });
    const fight = replayDuelBattle(decoded, layoutSeed.hex, ATTRIBUTES_SOURCE_DEFAULT_RULESET);
    const grown = computeProgression(decoded, fight.result.firstWins, {
        maxLevel: ATTRIBUTES_SOURCE_DEFAULT_RULESET.maxLevel,
        attributes: ATTRIBUTES_SOURCE_DEFAULT_RULESET.attributes!,
    });
    const LAYOUT4_BATTLE = {
        ...BATTLE,
        rulesetHash: LAYOUT4_HASH,
        snapshot: stored,
        seed: layoutSeed.hex,
        attackerWon: fight.result.firstWins,
        rounds: fight.result.rounds,
        winnerHpRemaining: fight.result.winnerHpRemaining,
        combatLogHash: hashCombatLog(fight),
        progression: JSON.parse(JSON.stringify(grown, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))),
    };
    const goPet = (p: typeof grown.attacker) => ({
        petId: p.petId.toString(),
        won: p.won,
        decayShift: p.decayShift,
        xpAwarded: p.xpAwarded,
        lastOpponentId: p.lastOpponentId.toString(),
        streak: p.streak,
        level: p.level,
        xp: p.xp,
        leveledUp: p.leveledUp,
        bond: p.bond ?? 0,
    });
    const goLayout4 = () => ({
        firstWins: fight.result.firstWins,
        rounds: fight.result.rounds,
        winnerHpRemaining: fight.result.winnerHpRemaining,
        startHp1: Number(fight.startHp1),
        startHp2: Number(fight.startHp2),
        log: fight.log.map((e) => ({
            round: e.round,
            attacker: e.attacker,
            isMagic: e.isMagic,
            crit: e.crit,
            damage: e.damage.toString(),
            heal: e.heal.toString(),
            elementMult: e.elementMult,
            furyTriggered: e.furyTriggered,
            rebirthTriggered: e.rebirthTriggered,
            hp1After: Number(e.hp1After),
            hp2After: Number(e.hp2After),
        })),
        attacker: goPet(grown.attacker),
        defender: goPet(grown.defender),
    });

    function serveLayout4() {
        vi.mocked(prisma.battleLedger.findUnique).mockResolvedValue(LAYOUT4_BATTLE as never);
        const { json } = publishRuleset(ATTRIBUTES_SOURCE_DEFAULT_RULESET);
        vi.mocked(prisma.battleRuleset.findUnique).mockResolvedValue({ bundle: JSON.parse(json) } as never);
    }

    it('sends Go the stat rules, the trained points and the Bond under layout 4', async () => {
        serveLayout4();
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: goLayout4() as never });

        await processVerifyMessage(MESSAGE, NOW);

        const params = vi.mocked(callVerifyBattle).mock.calls[0]![0];
        expect(params.statRules).toMatchObject({ layout: 4, tierCuts: [298, 347, 390, 430, 459, 492], potentialMin: 90, potentialSpan: 20 });
        expect(params.attacker).toMatchObject({ trainedHp: 3, trainedAtk: 12, trainedInt: 6, trainedSpd: 9, bond: 430 });
        expect(params.defender).toMatchObject({ trainedAtk: 0, bond: 0 });
    });

    it('verifies when the two engines agree on Bond too', async () => {
        serveLayout4();
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: goLayout4() as never });

        await processVerifyMessage(MESSAGE, NOW);

        expect((vi.mocked(applyTransition).mock.calls[0]![0] as { to: string }).to).toBe('verified');
    });

    it('holds the battle when Go computes a different Bond', async () => {
        serveLayout4();
        const wire = goLayout4();
        wire.attacker.bond += 1;
        vi.mocked(callVerifyBattle).mockResolvedValue({ ok: true, response: wire as never });

        await processVerifyMessage(MESSAGE, NOW);

        const call = vi.mocked(applyTransition).mock.calls[0]![0] as { to: string; patch: { failureReason: string } };
        expect(call.to).toBe('verification_failed');
        expect(call.patch.failureReason).toContain('attacker.bond');
    });

    it('sends no stat rules and ignores Go’s zero Bond before layout 4', async () => {
        vi.mocked(callVerifyBattle).mockResolvedValue({
            ok: true,
            response: { ...goWireAgreeing(), attacker: { ...goWireAgreeing().attacker, bond: 0 }, defender: { ...goWireAgreeing().defender, bond: 0 } } as never,
        });

        await processVerifyMessage(MESSAGE, NOW);

        expect(vi.mocked(callVerifyBattle).mock.calls[0]![0]).not.toHaveProperty('statRules');
        expect((vi.mocked(applyTransition).mock.calls[0]![0] as { to: string }).to).toBe('verified');
    });
});
