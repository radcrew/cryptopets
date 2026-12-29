import { EFFECTS_SOURCE_DEFAULT_RULESET, hashRuleset, type Ruleset } from '@cryptopets/protocol';
import { describe, expect, it } from 'vitest';

import { checkCombatReplay } from '../src/checks/combatReplay';
import { checkEquipment } from '../src/checks/equipment';
import { builtInRulesets } from '../src/io/loadRulesets';
import { verifyReceipts } from '../src/verify';
import { buildReceipt, buildSignedReceipt, EFFECTS_RULESET, effectsSnapshot } from './fixtures/signedReceipt';

/**
 * Receipts under ruleset layout 5, the Pulse Armory's item effects (docs/battle-protocol.md §F,
 * "Item effects: ruleset layout 5"). The effects a fight ran with come from the ruleset the
 * receipt names, by item type, so a receipt fought with an effect its rules do not declare
 * cannot replay.
 */
const registry = (...rulesets: Ruleset[]) => new Map(rulesets.map((r) => [hashRuleset(r).toLowerCase(), r]));

describe('layout 5 receipts', () => {
    it('verify end to end: signature, beacon, seed, equipment, replay and progression', () => {
        const { envelope, trustedKey } = buildSignedReceipt({ snapshot: effectsSnapshot(), ruleset: EFFECTS_RULESET });
        const report = verifyReceipts([envelope], [trustedKey], { rulesets: registry(EFFECTS_RULESET) });
        expect(report.results.filter((r) => !r.ok)).toEqual([]);
        expect(report.ok).toBe(true);
    });

    it('pins the source-default layout 5 ruleset among the built-in bundles', () => {
        expect(builtInRulesets().has(hashRuleset(EFFECTS_SOURCE_DEFAULT_RULESET).toLowerCase())).toBe(true);
    });

    it('rejects a fight run with stronger effects than the ruleset it names declares', () => {
        // The operator fights with a lifesteal of 35% but names the bundle that declares 25%.
        const stronger: Ruleset = {
            ...EFFECTS_RULESET,
            itemEffects: (EFFECTS_RULESET.itemEffects ?? []).map((r) => (r.itemType === 1001n ? { ...r, a: 3500 } : r)),
        };
        const forged = buildReceipt({ snapshot: effectsSnapshot(), ruleset: stronger, rulesetHash: hashRuleset(EFFECTS_RULESET) });
        const result = checkCombatReplay(forged, EFFECTS_RULESET);
        expect(result.ok).toBe(false);
        expect(result.detail).toMatch(/combatLogHash/);
    });

    it('rejects a log that differs even when the summary result is honest', () => {
        const tampered = buildReceipt({ snapshot: effectsSnapshot(), ruleset: EFFECTS_RULESET, patch: { combatLogHash: `0x${'cc'.repeat(32)}` } });
        const result = checkCombatReplay(tampered, EFFECTS_RULESET);
        expect(result.ok).toBe(false);
        expect(result.detail).toMatch(/combatLogHash/);
    });

    it('reports a pet wearing two items of one effect kind, and does not replay it', () => {
        const honest = buildReceipt({ snapshot: effectsSnapshot(), ruleset: EFFECTS_RULESET });
        const doubled = {
            ...honest,
            snapshot: {
                ...honest.snapshot,
                attacker: {
                    ...honest.snapshot.attacker,
                    equipment: [
                        { slot: 0, itemType: 1001n, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
                        { slot: 2, itemType: 1003n, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 },
                    ],
                },
            },
        };
        const equipment = checkEquipment(doubled, EFFECTS_RULESET);
        expect(equipment.ok).toBe(false);
        expect(equipment.detail).toMatch(/items 1001 and 1003 both have effect kind 1/);
        const replay = checkCombatReplay(doubled, EFFECTS_RULESET);
        expect(replay.ok).toBe(false);
        expect(replay.detail).toMatch(/replay could not run/);
    });

    it('still verifies a layout 4 receipt with the layout 4 replay', () => {
        const { envelope, trustedKey } = buildSignedReceipt();
        expect(verifyReceipts([envelope], [trustedKey]).ok).toBe(true);
    });
});
