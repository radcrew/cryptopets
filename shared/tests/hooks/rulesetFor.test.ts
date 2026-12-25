import { describe, expect, it } from 'vitest';

import { duelRulesetFor, teamRulesetFor } from '../../src/hooks/battle/rulesetFor';
import type { BattleConfig } from '../../src/hooks/battle/useBattleConfig';

/**
 * A signed intent, consent or defence plan names a ruleset hash, and the rules depend on the chain:
 * EVM pets fight under the Attributes 2.0 ruleset for duels and team battles alike, while Solana
 * keeps its earlier ones. Signing against the wrong chain's hash produces a grant no battle matches.
 */

const EVM = 'eip155:84532';
const SOLANA = 'solana:devnet';
const attributes = { hash: '0xattributes', version: 3 };
const duel = { hash: '0xduel', version: 1 };
const team = { hash: '0xteam', version: 2 };

const config: BattleConfig = {
    enabled: true,
    deploymentId: 'base-sepolia-v3',
    chainIds: [EVM, SOLANA],
    ruleset: attributes,
    team: { enabled: true, ruleset: attributes },
    rulesets: {
        [EVM]: { duel: attributes, team: attributes },
        [SOLANA]: { duel, team },
    },
};

describe('the ruleset a chain signs against', () => {
    it("is that chain's own duel and team ruleset", () => {
        expect(duelRulesetFor(config, EVM)).toBe(attributes);
        expect(teamRulesetFor(config, EVM)).toBe(attributes);
        expect(duelRulesetFor(config, SOLANA)).toBe(duel);
        expect(teamRulesetFor(config, SOLANA)).toBe(team);
    });

    it('falls back to the top-level fields from a backend that predates per-chain rules', () => {
        const legacy: BattleConfig = { enabled: true, deploymentId: 'x', chainIds: [EVM], ruleset: duel, team: { enabled: true, ruleset: team } };
        expect(duelRulesetFor(legacy, EVM)).toBe(duel);
        expect(teamRulesetFor(legacy, EVM)).toBe(team);
    });

    it('has no team ruleset when the backend serves no team battles at all', () => {
        const noTeams: BattleConfig = { enabled: true, deploymentId: 'x', chainIds: [EVM], ruleset: duel };
        expect(teamRulesetFor(noTeams, EVM)).toBeUndefined();
    });
});
