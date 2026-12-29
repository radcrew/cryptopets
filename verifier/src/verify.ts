import {
    type AnyBattleReceipt,
    anyReceiptFromWire,
    assertAnyBattleReceipt,
    type Ruleset,
    type WireBattleReceipt,
    type WireTeamBattleReceipt,
} from '@cryptopets/protocol';

import {
    checkBeaconSignature,
    checkChainContinuity,
    checkCombatReplay,
    checkEquipment,
    checkOperatorSignature,
    checkPetContinuity,
    checkProgression,
    checkSeedDerivation,
    type CheckResult,
} from './checks';
import { builtInRulesets, type RulesetRegistry, type SignedReceiptEnvelope, type TrustedSigningKey } from './io';

export interface VerifyOptions {
    /**
     * Published ruleset bundles, keyed by lowercase `rulesetHash`. Defaults to this build's
     * source-default ruleset alone, which covers every battle fought under untuned
     * `GameConfig` values.
     */
    rulesets?: RulesetRegistry;
}

export interface VerifyReceiptsReport {
    results: CheckResult[];
    ok: boolean;
}

/**
 * Runs every check §H item 1 calls for over a set of signed receipt envelopes: operator
 * signature, drand BLS beacon, seed derivation, combat replay, progression, hash-chain
 * continuity across the run, and each pet's continuity between its own receipts.
 *
 * Nothing here contacts the operator. Every input is either in the receipt itself or was
 * supplied by the caller (a trusted key list, published ruleset bundles), which is the
 * whole point — an answer that depended on the backend telling the truth would not be
 * verification.
 *
 * Every check is reported, not just the first failure. "The beacon is forged" and "the XP
 * is wrong" are different accusations, and a verifier that stopped at the first one would
 * make the second invisible.
 *
 * Two things fail closed rather than being skipped quietly:
 *
 * - A receipt that will not parse, or fails its own internal consistency
 *   (`assertBattleReceipt`), is reported as `malformed-receipt`. Only the checks that do
 *   not need a hashable receipt still run on it, and it is left out of the chain walk,
 *   which assumes well-formed members.
 * - A receipt naming a ruleset bundle the caller did not supply is reported as
 *   `ruleset-unavailable`, and its replay and progression checks do not run. Reporting
 *   those as passed would be a lie; silently omitting them would read as a clean bill of
 *   health.
 */
export function verifyReceipts(
    envelopes: readonly SignedReceiptEnvelope[],
    trustedKeys: readonly TrustedSigningKey[],
    options: VerifyOptions = {},
): VerifyReceiptsReport {
    const rulesets = options.rulesets ?? builtInRulesets();
    const results: CheckResult[] = [];
    const wellFormed: AnyBattleReceipt[] = [];

    for (const envelope of envelopes) {
        results.push(...verifyOne(envelope, trustedKeys, rulesets, wellFormed));
    }


    if (wellFormed.length > 0) {
        results.push(checkChainContinuity(wellFormed));
        // Each pet's growth between its own consecutive receipts, which no single receipt can
        // vouch for. Reported separately from the chain walk: "a receipt is missing" and "a
        // pet's Bond did not carry over" are different accusations.
        results.push(checkPetContinuity(wellFormed));
    }

    return { results, ok: results.every((result) => result.ok) };
}

function verifyOne(
    envelope: SignedReceiptEnvelope,
    trustedKeys: readonly TrustedSigningKey[],
    rulesets: RulesetRegistry,
    wellFormed: AnyBattleReceipt[],
): CheckResult[] {
    let converted: AnyBattleReceipt;
    try {
        converted = fromWire(envelope.payload);
    } catch (error) {
        // Not even structurally a receipt: nothing further can run against it, and there is
        // no readable battle id to attribute it to either.
        return [
            {
                check: 'malformed-receipt',
                ok: false,
                detail: (error as Error).message,
                subject: envelope.receiptHash,
            },
        ];
    }

    // Every result for this receipt is attributed to it, so a corpus of hundreds does not
    // print an anonymous wall of check names.
    const subject = typeof converted.battleId === 'string' ? converted.battleId : envelope.receiptHash;
    const about = (result: CheckResult): CheckResult => ({ ...result, subject });

    // Runs before the well-formedness gate on purpose. A chosen seed is the specific thing
    // `assertBattleReceipt` would reject, and reporting only "malformed" there would bury
    // the actual accusation under a shape complaint.
    const results: CheckResult[] = [about(checkSeedDerivation(converted))];

    let receipt: AnyBattleReceipt;
    try {
        receipt = assertAnyBattleReceipt(converted);
    } catch (error) {
        results.push(about({ check: 'malformed-receipt', ok: false, detail: (error as Error).message }));
        return results;
    }
    wellFormed.push(receipt);

    results.push(about(checkOperatorSignature(envelope, receipt, trustedKeys)));
    results.push(about(checkBeaconSignature(receipt)));

    const ruleset = resolveRuleset(receipt, rulesets);
    if (!ruleset) {
        results.push(
            about({
                check: 'ruleset-unavailable',
                ok: false,
                detail: `no published bundle for rulesetHash ${receipt.rulesetHash}; combat replay and progression could not be checked`,
            }),
        );
        return results;
    }
    results.push(about(checkCombatReplay(receipt, ruleset)));
    // After the replay: a mispriced item still replays perfectly, so this is what says
    // whether the numbers the replay used were the ones the items declare (roadmap §4).
    results.push(about(checkEquipment(receipt, ruleset)));
    results.push(about(checkProgression(receipt, ruleset)));
    return results;
}

/**
 * A team battle's receipt declares schema version 2, or 4 under Attributes 2.0; a duel's
 * declares nothing, 1, or 3. The protocol's own conversion decides, so a new team layout is
 * recognised here the moment the protocol knows it.
 */
function fromWire(payload: WireBattleReceipt | WireTeamBattleReceipt): AnyBattleReceipt {
    return anyReceiptFromWire(payload);
}

function resolveRuleset(receipt: AnyBattleReceipt, rulesets: RulesetRegistry): Ruleset | undefined {
    return rulesets.get(receipt.rulesetHash.toLowerCase());
}
