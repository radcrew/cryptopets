import { type BattleReceipt, type BattleSnapshot, hashBattleReceipt, hashRuleset } from '@cryptopets/protocol';
import { describe, expect, it } from 'vitest';

import { checkPetContinuity } from '../../src/checks';
import { verifyReceipts } from '../../src/verify';
import {
    ATTRIBUTES_RULESET,
    attributesSnapshot,
    buildReceipt,
    buildSignedReceipt,
    envelopeFor,
    testTrustedKey,
} from '../fixtures/signedReceipt';

/**
 * Each pet's growth between its consecutive receipts (docs/battle-protocol.md §F, "Attributes 2.0"):
 * Bond carries over, or resets to zero when the owner changed; trained points and level never go
 * down. No single receipt can vouch for these, because they are about the gap between two.
 */

const rulesets = new Map([[hashRuleset(ATTRIBUTES_RULESET).toLowerCase(), ATTRIBUTES_RULESET]]);

/** A first layout 4 duel, and the snapshot an honest operator would take for the pair's rematch. */
function firstAndRematch(): { first: BattleReceipt; rematch: BattleSnapshot } {
    const first = buildReceipt({ battleId: 'btl_0001', snapshot: attributesSnapshot(), ruleset: ATTRIBUTES_RULESET });
    const after = first.progression;
    const base = attributesSnapshot();
    const rematch: BattleSnapshot = {
        ...base,
        attacker: {
            ...base.attacker,
            level: after.attacker.level,
            xp: after.attacker.xp,
            lastOpponentId: after.attacker.lastOpponentId,
            streak: after.attacker.streak,
            // Every layout 4 receipt carries each pet's new Bond.
            bond: after.attacker.bond ?? 0,
        },
        defender: {
            ...base.defender,
            level: after.defender.level,
            xp: after.defender.xp,
            lastOpponentId: after.defender.lastOpponentId,
            streak: after.defender.streak,
            bond: after.defender.bond ?? 0,
        },
    };
    return { first, rematch };
}

/** The rematch receipt, linked to the first for the key and for both pets. */
function second(first: BattleReceipt, snapshot: BattleSnapshot): BattleReceipt {
    const link = hashBattleReceipt(first);
    return buildReceipt({
        battleId: 'btl_0002',
        snapshot,
        ruleset: ATTRIBUTES_RULESET,
        sequence: 2,
        previousReceiptHash: link,
        attackerPreviousReceiptHash: link,
        defenderPreviousReceiptHash: link,
        createdAt: first.createdAt + 1,
    });
}

describe('checkPetContinuity', () => {
    it('passes an honest rematch: Bond carried over, training and level kept', () => {
        const { first, rematch } = firstAndRematch();
        expect(rematch.attacker.bond).toBe(432);
        expect(checkPetContinuity([first, second(first, rematch)])).toEqual({ check: 'pet-continuity', ok: true });
    });

    it('fails when Bond did not carry over', () => {
        const { first, rematch } = firstAndRematch();
        const snapshot = { ...rematch, attacker: { ...rematch.attacker, bond: 900 } };
        const result = checkPetContinuity([first, second(first, snapshot)]);
        expect(result.ok).toBe(false);
        expect(result.detail).toMatch(/Bond 900, expected 432/);
    });

    it('passes a Bond of zero after a sale, and fails a Bond kept through one', () => {
        const { first, rematch } = firstAndRematch();
        const buyer = '0x3333333333333333333333333333333333333333';
        const sold = { ...rematch, attacker: { ...rematch.attacker, owner: buyer, bond: 0 } };
        expect(checkPetContinuity([first, second(first, sold)]).ok).toBe(true);

        const kept = { ...rematch, attacker: { ...rematch.attacker, owner: buyer } };
        const result = checkPetContinuity([first, second(first, kept)]);
        expect(result.ok).toBe(false);
        expect(result.detail).toMatch(/reset by a change of owner/);
    });

    it('fails when trained points went down', () => {
        const { first, rematch } = firstAndRematch();
        const snapshot = { ...rematch, attacker: { ...rematch.attacker, trained: { ...rematch.attacker.trained!, atk: 11 } } };
        const result = checkPetContinuity([first, second(first, snapshot)]);
        expect(result.ok).toBe(false);
        expect(result.detail).toMatch(/trained atk fell from 12 to 11/);
    });

    it('fails when the level went down', () => {
        const { first, rematch } = firstAndRematch();
        const snapshot = { ...rematch, defender: { ...rematch.defender, level: rematch.defender.level - 1 } };
        const result = checkPetContinuity([first, second(first, snapshot)]);
        expect(result.ok).toBe(false);
        expect(result.detail).toMatch(/level fell/);
    });

    it('does not judge receipts from before layout 4', () => {
        const first = buildReceipt({ battleId: 'btl_0001' });
        const link = hashBattleReceipt(first);
        const later = buildReceipt({
            battleId: 'btl_0002',
            sequence: 2,
            previousReceiptHash: link,
            attackerPreviousReceiptHash: link,
            createdAt: first.createdAt + 1,
        });
        expect(checkPetContinuity([first, later]).ok).toBe(true);
    });

    it('skips a pet whose previous receipt is not in the run', () => {
        const { first, rematch } = firstAndRematch();
        expect(checkPetContinuity([second(first, { ...rematch, attacker: { ...rematch.attacker, bond: 7 } })]).ok).toBe(true);
    });
});

describe('verifying layout 4 receipts end to end', () => {
    it('passes every check, the Bond in each progression included', () => {
        const { first, rematch } = firstAndRematch();
        const report = verifyReceipts([envelopeFor(first), envelopeFor(second(first, rematch))], [testTrustedKey()], { rulesets });

        expect(report.results.filter((result) => !result.ok)).toEqual([]);
        expect(report.results.map((result) => result.check)).toContain('pet-continuity');
    });

    it('catches a receipt that claims more Bond than the battle gave', () => {
        const first = buildReceipt({ battleId: 'btl_0001', snapshot: attributesSnapshot(), ruleset: ATTRIBUTES_RULESET });
        const inflated: BattleReceipt = {
            ...first,
            progression: { ...first.progression, attacker: { ...first.progression.attacker, bond: 500 } },
        };
        const report = verifyReceipts([envelopeFor(inflated)], [testTrustedKey()], { rulesets });

        const progression = report.results.find((result) => result.check === 'progression');
        expect(progression?.ok).toBe(false);
        expect(progression?.detail).toMatch(/bond/i);
        // The fight itself still replays: only the Bond is wrong.
        expect(report.results.find((result) => result.check === 'combat-replay')?.ok).toBe(true);
    });

    it('signs and verifies through the same envelope helpers the corpus uses', () => {
        const { envelope, trustedKey } = buildSignedReceipt({ snapshot: attributesSnapshot(), ruleset: ATTRIBUTES_RULESET });
        expect(envelope.payload.schemaVersion).toBe(3);
        expect(verifyReceipts([envelope], [trustedKey], { rulesets }).ok).toBe(true);
    });
});
