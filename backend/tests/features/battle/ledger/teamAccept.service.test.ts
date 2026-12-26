import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    EFFECT_KINDS,
    EFFECTS_SOURCE_DEFAULT_RULESET,
    hashRuleset,
    hashTeamBattleSnapshot,
    QUICKNET,
    roundTime,
    TEAM_SOURCE_DEFAULT_RULESET,
} from '@cryptopets/protocol';

const battleEnv = vi.hoisted(() => ({ enabled: true, teamEnabled: true, deploymentId: 'base-sepolia-live', chainIds: ['eip155:84532'] }));
vi.mock('@config/env', () => ({ env: { battle: battleEnv } }));

vi.mock('@config/prisma', () => ({
    prisma: {
        battleIntent: { findUnique: vi.fn() },
        defensePlan: { findUnique: vi.fn() },
        battleRuleset: { findUnique: vi.fn(), create: vi.fn() },
        battleCommitment: { findFirst: vi.fn() },
    },
}));

vi.mock('../../../../src/features/battle/ledger/ruleset.builder', async () => {
    const protocol = await vi.importActual<typeof import('@cryptopets/protocol')>('@cryptopets/protocol');
    return {
        servedRuleset: vi.fn(async () => protocol.SOURCE_DEFAULT_RULESET),
        servedRulesetHash: vi.fn(async () => protocol.hashRuleset(protocol.SOURCE_DEFAULT_RULESET)),
        servedTeamRuleset: vi.fn(async () => protocol.TEAM_SOURCE_DEFAULT_RULESET),
        servedTeamRulesetHash: vi.fn(async () => protocol.hashRuleset(protocol.TEAM_SOURCE_DEFAULT_RULESET)),
    };
});
vi.mock('../../../../src/features/battle/ledger/snapshot.builder', () => ({ buildPetSnapshot: vi.fn() }));
vi.mock('../../../../src/features/battle/ledger/defensePlan.service', async () => ({
    ...(await vi.importActual<object>('../../../../src/features/battle/ledger/defensePlan.service')),
    consumePlanDailyBudget: vi.fn(),
    refundPlanDailyBudget: vi.fn(),
}));
vi.mock('../../../../src/features/battle/randomness', () => ({
    chooseCommitmentRound: vi.fn(),
    roundPublishTime: vi.fn((round: number) => new Date(roundTime(QUICKNET, round) * 1000)),
}));
vi.mock('../../../../src/features/battle/signer', () => ({
    activeSigningKey: vi.fn(),
    sign: vi.fn(),
    SignerRefusedError: class SignerRefusedError extends Error {},
}));
vi.mock('../../../../src/features/battle/ledger/transitions', () => ({ openBattle: vi.fn(), applyTransition: vi.fn() }));

import { prisma } from '@config/prisma';
import { acceptChallenge, acceptTeamBattle } from '@features/battle/ledger';
import { DEFENDERS_CONCEALED } from '../../../../src/features/battle/ledger/teamAccept.service';
import { chooseCommitmentRound } from '@features/battle/randomness';
import { activeSigningKey, sign , SignerRefusedError } from '@features/battle/signer';
import { consumePlanDailyBudget, refundPlanDailyBudget } from '../../../../src/features/battle/ledger/defensePlan.service';
import { decodeStoredTeamSnapshot } from '../../../../src/features/battle/ledger/snapshot.codec';
import { buildPetSnapshot } from '../../../../src/features/battle/ledger/snapshot.builder';
import { applyTransition, openBattle } from '../../../../src/features/battle/ledger/transitions';
import { servedTeamRuleset, servedTeamRulesetHash } from '../../../../src/features/battle/ledger/ruleset.builder';

const NOW = roundTime(QUICKNET, 1000) + 1;
const ATTACKER = '0xabcdef0123456789abcdef0123456789abcdef01';
const DEFENDER = '0x2222222222222222222222222222222222222222';
const TEAM_HASH = hashRuleset(TEAM_SOURCE_DEFAULT_RULESET);
const PLAN_HASH = `0x${'77'.repeat(32)}`;
const INTENT_HASH = `0x${'aa'.repeat(32)}`;

const pet = (petId: bigint, owner: string, level = 10) => ({
    petId, owner, dna: 1234567890123456n + petId, rarity: 2, level, skill: 99, xp: 0,
    lastOpponentId: 0n, streak: 0, readyAt: NOW - 100, sourceVersion: BigInt(NOW - 50),
});
let pets: Map<string, ReturnType<typeof pet>>;

const ROSTER = [21, 22, 23].map((id, i) => ({ petId: String(id), col: i, row: 1, tactic: 'focus' }));
const PLAN = {
    planHash: PLAN_HASH, chainId: 'eip155:84532', deploymentId: 'base-sepolia-live', defenderOwner: DEFENDER, roster: ROSTER,
    rulesetHash: TEAM_HASH, minLevel: 1, maxLevel: 12, maxBattlesPerDay: 5, notBefore: BigInt(NOW - 1000),
    expiresAt: BigInt(NOW + 100000), revocationNonce: 0, revokedAt: null as Date | null,
};
const INTENT = {
    intentHash: INTENT_HASH, kind: 'team', chainId: 'eip155:84532', deploymentId: 'base-sepolia-live',
    attackerOwner: ATTACKER, defenderOwner: DEFENDER, attackerPetId: null, defenderPetId: null,
    attackers: [
        { petId: '11', col: 2, row: 1, tactic: 'focus' },
        { petId: '12', col: 1, row: 1, tactic: 'breaker' },
        { petId: '13', col: 1, row: 2, tactic: 'hunter' },
    ],
    defensePlanHash: PLAN_HASH, rulesetHash: TEAM_HASH, consumedAt: null as Date | null, expiresAt: BigInt(NOW + 300),
};

const accept = () => acceptTeamBattle({ intentHash: INTENT_HASH, nowSeconds: NOW });

beforeEach(() => {
    vi.clearAllMocks();
    // Back to the module's own stubs, dropping any value a block queued with mockResolvedValueOnce
    // that its test never read: a battle refused before the hash is read leaves one behind, and
    // clearAllMocks keeps it for the next test.
    vi.mocked(servedTeamRuleset).mockReset();
    vi.mocked(servedTeamRulesetHash).mockReset();
    battleEnv.enabled = true;
    battleEnv.teamEnabled = true;
    pets = new Map(
        [pet(11n, ATTACKER), pet(12n, ATTACKER, 11), pet(13n, ATTACKER), ...[21n, 22n, 23n].map((id) => pet(id, DEFENDER))].map((p) => [
            p.petId.toString(),
            p,
        ]),
    );
    vi.mocked(prisma.battleIntent.findUnique).mockResolvedValue(INTENT as never);
    vi.mocked(prisma.defensePlan.findUnique).mockResolvedValue(PLAN as never);
    vi.mocked(prisma.battleRuleset.findUnique).mockResolvedValue({} as never);
    vi.mocked(prisma.battleCommitment.findFirst).mockResolvedValue(null);
    vi.mocked(buildPetSnapshot).mockImplementation((async (_chain: string, petId: string) => pets.get(petId) ?? null) as never);
    vi.mocked(consumePlanDailyBudget).mockResolvedValue({ ok: true });
    vi.mocked(chooseCommitmentRound).mockResolvedValue({ ok: true, round: 1002, latestVerified: 1000 });
    vi.mocked(activeSigningKey).mockReturnValue({ keyId: 'battle-signer-test' } as never);
    vi.mocked(openBattle).mockImplementation((async (req: { ledger: { battleId: string } }) => ({ ok: true, battleId: req.ledger.battleId })) as never);
    vi.mocked(sign).mockImplementation((async () => ({
        digest: `0x${'33'.repeat(32)}`, signature: `0x${'44'.repeat(65)}`, keyId: 'battle-signer-test',
    })) as never);
    vi.mocked(applyTransition).mockImplementation((async (req: { onApplied?: (tx: unknown) => Promise<void> }) => {
        await req.onApplied?.({ battleCommitment: { create: vi.fn().mockResolvedValue({}) } });
        return { applied: true, state: 'committed' };
    }) as never);
});

describe('accepting a team challenge', () => {
    it('freezes and locks all six pets, spends one plan use, and signs a commitment over the team snapshot', async () => {
        const result = await accept();
        expect(result.ok).toBe(true);

        const opened = vi.mocked(openBattle).mock.calls[0]?.[0] as unknown as {
            petIds: string[];
            expectedProgress: unknown[];
            ledger: Record<string, unknown>;
        };
        expect(opened.petIds).toEqual(['11', '12', '13', '21', '22', '23']);
        expect(opened.expectedProgress).toHaveLength(6);
        expect(opened.ledger).toMatchObject({ kind: 'team', defensePlanHash: PLAN_HASH, attackerOwner: ATTACKER, defenderOwner: DEFENDER, rulesetHash: TEAM_HASH });
        expect(opened.ledger).not.toHaveProperty('authorizationHash');
        const snapshot = decodeStoredTeamSnapshot(opened.ledger.snapshot);
        expect(snapshot.schemaVersion).toBe(3);
        expect(opened.ledger.snapshotHash).toBe(hashTeamBattleSnapshot(snapshot));
        expect(snapshot.roster.map((m) => m.pet.petId)).toEqual([21n, 22n, 23n]);

        expect(consumePlanDailyBudget).toHaveBeenCalledTimes(1);
        // The commitment layout is shared: its consent field carries the plan, its snapshot the team one.
        const committed = vi.mocked(sign).mock.calls[0]?.[0] as unknown as {
            commitment: { defenseAuthorizationHash: string; snapshot: { schemaVersion: number; roster: unknown[] } };
        };
        expect(committed.commitment.defenseAuthorizationHash).toBe(PLAN_HASH);
        expect(committed.commitment.snapshot.schemaVersion).toBe(3);
        expect(committed.commitment.snapshot.roster).toHaveLength(3);
    });

    it('is refused once team battles are switched off', async () => {
        battleEnv.teamEnabled = false;
        expect(await accept()).toMatchObject({ ok: false, reason: 'team-battles-disabled' });
    });

    it('needs the plan to exist and still stand', async () => {
        vi.mocked(prisma.defensePlan.findUnique).mockResolvedValue(null);
        expect(await accept()).toMatchObject({ ok: false, reason: 'no-authorization' });
        vi.mocked(prisma.defensePlan.findUnique).mockResolvedValue({ ...PLAN, revokedAt: new Date(0) } as never);
        expect(await accept()).toMatchObject({ ok: false, reason: 'revoked' });
    });

    it('refuses a pet that changed hands, on either side', async () => {
        pets.set('23', { ...pets.get('23')!, owner: ATTACKER });
        expect(await accept()).toMatchObject({ ok: false, reason: 'pet-owner-changed' });
        pets.set('23', { ...pets.get('23')!, owner: DEFENDER });
        pets.set('12', { ...pets.get('12')!, owner: DEFENDER });
        expect(await accept()).toMatchObject({ ok: false, reason: 'pet-owner-changed' });
    });

    it('needs every pet on both sides off cooldown', async () => {
        pets.set('23', { ...pets.get('23')!, readyAt: NOW + 60 });
        expect(await accept()).toMatchObject({ ok: false, reason: 'defender-not-ready' });
        pets.set('23', { ...pets.get('23')!, readyAt: NOW - 1 });
        pets.set('13', { ...pets.get('13')!, readyAt: NOW + 60 });
        expect(await accept()).toMatchObject({ ok: false, reason: 'attacker-not-ready' });
    });

    it('bands the squad by its highest level, so a strong pet cannot hide behind weak ones', async () => {
        pets.set('13', { ...pets.get('13')!, level: 13 });
        expect(await accept()).toMatchObject({ ok: false, reason: 'attacker-level-above-band' });
    });

    it('refuses a challenge signed under rules that are no longer served', async () => {
        vi.mocked(prisma.battleIntent.findUnique).mockResolvedValue({ ...INTENT, rulesetHash: `0x${'ab'.repeat(32)}` } as never);
        expect(await accept()).toMatchObject({ ok: false, reason: 'intent-ruleset-stale' });
    });

    it('checks the gear of every defending pet, not only the first', async () => {
        // Item type 9 is in no catalog: the ruleset cannot price it, so verification would fail.
        pets.set('23', { ...pets.get('23')!, equipment: [{ slot: 0, itemType: 9n, hp: 0, atk: 5, def: 0, int: 0, mdef: 0 }] } as never);
        expect(await accept()).toMatchObject({ ok: false, reason: 'equipment-catalog-mismatch' });
        expect(openBattle).not.toHaveBeenCalled();
    });
});

describe('keeping the defenders hidden (D9)', () => {
    // The attacker reads every refusal, so none may name a defending pet or say what it wears.
    const detailOf = async () => {
        const result = await accept();
        expect(result.ok).toBe(false);
        return (result as { detail: string }).detail;
    };

    it('says the defending team cannot be challenged, never which pet or why', async () => {
        pets.set('22', { ...pets.get('22')!, readyAt: NOW + 60 });
        expect(await accept()).toMatchObject({ ok: false, reason: 'defender-not-ready', detail: DEFENDERS_CONCEALED });

        pets.set('22', { ...pets.get('22')!, readyAt: NOW - 1, owner: ATTACKER });
        expect(await detailOf()).toBe(DEFENDERS_CONCEALED);

        pets.delete('22');
        expect(await detailOf()).toBe(DEFENDERS_CONCEALED);
    });

    it("keeps a defender's gear out of the refusal, and still names the attacker's own", async () => {
        const unpriced = [{ slot: 0, itemType: 9n, hp: 0, atk: 5, def: 0, int: 0, mdef: 0 }];
        pets.set('23', { ...pets.get('23')!, equipment: unpriced } as never);
        expect(await detailOf()).toBe(DEFENDERS_CONCEALED);

        pets.set('23', { ...pets.get('23')!, equipment: [] } as never);
        pets.set('12', { ...pets.get('12')!, equipment: unpriced } as never);
        expect(await detailOf()).toMatch(/pet 12/);
    });

    it('says "a defending pet" when one of the defenders is already in a battle', async () => {
        vi.mocked(openBattle).mockResolvedValue({ ok: false, reason: 'pet-locked', petId: '21' } as never);
        const detail = await detailOf();
        expect(detail).toContain('a defending pet');
        expect(detail).not.toContain('21');
    });
});

describe("the defender's daily slot", () => {
    it('is given back when the battle does not open', async () => {
        vi.mocked(openBattle).mockResolvedValue({ ok: false, reason: 'pet-locked', petId: '11' } as never);
        expect(await accept()).toMatchObject({ ok: false, reason: 'pet-locked', detail: 'pet 11 already has an open battle' });
        expect(refundPlanDailyBudget).toHaveBeenCalledWith(PLAN_HASH, NOW);
    });

    it('is given back when the commitment cannot be signed', async () => {
        vi.mocked(sign).mockRejectedValue(new SignerRefusedError('no key'));
        expect(await accept()).toMatchObject({ ok: false, reason: 'signer-unavailable' });
        expect(refundPlanDailyBudget).toHaveBeenCalledWith(PLAN_HASH, NOW);
    });

    it('is kept when the battle opens', async () => {
        expect((await accept()).ok).toBe(true);
        expect(refundPlanDailyBudget).not.toHaveBeenCalled();
    });
});

describe('who may accept', () => {
    it('is only the challenger', async () => {
        const stranger = await acceptTeamBattle({ intentHash: INTENT_HASH, nowSeconds: NOW, callerWallet: DEFENDER });
        expect(stranger).toMatchObject({ ok: false, reason: 'not-intent-attacker' });
        expect(openBattle).not.toHaveBeenCalled();

        const own = await acceptTeamBattle({ intentHash: INTENT_HASH, nowSeconds: NOW, callerWallet: ATTACKER.toUpperCase().replace('0X', '0x') });
        expect(own.ok).toBe(true);
    });
});

describe('acceptChallenge', () => {
    it('routes a team intent to team acceptance', async () => {
        expect((await acceptChallenge({ intentHash: INTENT_HASH, nowSeconds: NOW })).ok).toBe(true);
        expect(prisma.defensePlan.findUnique).toHaveBeenCalled();
    });

    it('leaves an unknown intent to the duel flow, which refuses it', async () => {
        vi.mocked(prisma.battleIntent.findUnique).mockResolvedValue(null);
        expect(await acceptChallenge({ intentHash: INTENT_HASH, nowSeconds: NOW })).toMatchObject({ ok: false, reason: 'intent-not-found' });
    });
});

/**
 * EVM team battles under the Attributes 2.0 ruleset (docs/battle-protocol.md §F, "Attributes 2.0"):
 * all six pets are frozen with their trained points and Bond as snapshot 5, and a pet the rules
 * cannot fight with is refused, a defender's without saying which.
 */
describe('under the Attributes 2.0 ruleset', () => {
    const LAYOUT4_HASH = hashRuleset(ATTRIBUTES_SOURCE_DEFAULT_RULESET);
    const untrained = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };

    beforeEach(() => {
        vi.mocked(servedTeamRuleset).mockResolvedValueOnce(ATTRIBUTES_SOURCE_DEFAULT_RULESET);
        vi.mocked(servedTeamRulesetHash).mockResolvedValueOnce(LAYOUT4_HASH);
        vi.mocked(prisma.battleIntent.findUnique).mockResolvedValue({ ...INTENT, rulesetHash: LAYOUT4_HASH } as never);
        vi.mocked(prisma.defensePlan.findUnique).mockResolvedValue({ ...PLAN, rulesetHash: LAYOUT4_HASH } as never);
        // 24-digit DNA, a birth tier of 1 to 7, and the training and Bond a layout 4 pet carries.
        for (const [id, p] of pets) {
            pets.set(id, { ...p, dna: 150104034124040404040000n + p.petId, rarity: 1, trained: untrained, bond: 0 } as never);
        }
    });

    it('freezes all six pets with their training and Bond, as snapshot 5', async () => {
        pets.set('11', { ...pets.get('11')!, trained: { ...untrained, atk: 9 }, bond: 12 } as never);

        expect((await accept()).ok).toBe(true);
        expect(buildPetSnapshot).toHaveBeenCalledWith('eip155:84532', '11', { attributes: true });
        const opened = vi.mocked(openBattle).mock.calls[0]![0] as { ledger: { snapshot: unknown; rulesetHash: string } };
        const snapshot = decodeStoredTeamSnapshot(opened.ledger.snapshot);
        expect(snapshot.schemaVersion).toBe(5);
        expect(snapshot.attackers[0]!.pet).toMatchObject({ trained: { ...untrained, atk: 9 }, bond: 12 });
        expect(opened.ledger.rulesetHash).toBe(LAYOUT4_HASH);
    });

    it('names an attacking pet the rules cannot fight with', async () => {
        // Level 10 earns 27 points; 28 cannot have been spent.
        pets.set('12', { ...pets.get('12')!, level: 10, trained: { ...untrained, atk: 28 } } as never);

        expect(await accept()).toMatchObject({ ok: false, reason: 'pet-attributes-invalid', detail: expect.stringMatching(/pet 12/) });
        expect(openBattle).not.toHaveBeenCalled();
    });

    it('refuses a defending pet the rules cannot fight with without saying which', async () => {
        pets.set('22', { ...pets.get('22')!, bond: 1001 } as never);

        expect(await accept()).toMatchObject({ ok: false, reason: 'pet-attributes-invalid', detail: DEFENDERS_CONCEALED });
        expect(openBattle).not.toHaveBeenCalled();
    });
});

/**
 * Under ruleset layout 5 a pet may not wear two items whose effects share a kind, which the
 * replay would refuse after the battle was accepted. An attacker's is named; a defender's is
 * refused without saying which pet or what it wears, as every defender refusal is.
 */
describe('two items of one effect kind under ruleset layout 5', () => {
    const bare = (itemType: bigint, slot: number) => ({ itemType, slot, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 });
    const LAYOUT_5 = {
        ...EFFECTS_SOURCE_DEFAULT_RULESET,
        itemCatalog: [bare(1001n, 0), bare(1002n, 2)],
        itemEffects: [
            { itemType: 1001n, kind: EFFECT_KINDS.thorns, a: 2000, b: 0, c: 0, bonusKind: 0, bonus: 0 },
            { itemType: 1002n, kind: EFFECT_KINDS.thorns, a: 1000, b: 0, c: 0, bonusKind: 0, bonus: 0 },
        ],
    };
    const LAYOUT_5_HASH = hashRuleset(LAYOUT_5);
    const untrained = { hp: 0, atk: 0, def: 0, int: 0, mdef: 0, spd: 0 };
    const doubled = [bare(1001n, 0), bare(1002n, 2)];

    beforeEach(() => {
        vi.mocked(servedTeamRuleset).mockResolvedValueOnce(LAYOUT_5);
        vi.mocked(servedTeamRulesetHash).mockResolvedValueOnce(LAYOUT_5_HASH);
        vi.mocked(prisma.battleIntent.findUnique).mockResolvedValue({ ...INTENT, rulesetHash: LAYOUT_5_HASH } as never);
        vi.mocked(prisma.defensePlan.findUnique).mockResolvedValue({ ...PLAN, rulesetHash: LAYOUT_5_HASH } as never);
        for (const [id, p] of pets) {
            pets.set(id, { ...p, dna: 150104034124040404040000n + p.petId, rarity: 1, trained: untrained, bond: 0 } as never);
        }
    });

    it('accepts one item of each kind', async () => {
        pets.set('12', { ...pets.get('12')!, equipment: [bare(1001n, 0)] } as never);
        expect((await accept()).ok).toBe(true);
    });

    it('names an attacking pet wearing two thorns items', async () => {
        pets.set('12', { ...pets.get('12')!, equipment: doubled } as never);
        expect(await accept()).toMatchObject({ ok: false, reason: 'equipment-effect-conflict', detail: expect.stringMatching(/pet 12/) });
        expect(openBattle).not.toHaveBeenCalled();
    });

    it('refuses a defending pet wearing two thorns items without saying which', async () => {
        pets.set('22', { ...pets.get('22')!, equipment: doubled } as never);
        expect(await accept()).toMatchObject({ ok: false, reason: 'equipment-effect-conflict', detail: DEFENDERS_CONCEALED });
        expect(openBattle).not.toHaveBeenCalled();
    });
});
