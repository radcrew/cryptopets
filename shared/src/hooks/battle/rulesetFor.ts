import type { BattleConfig } from './useBattleConfig';

/**
 * Which ruleset hash a signable object for one chain must name, read off the served battle config.
 * The rules depend on the chain: EVM pets fight under the Attributes 2.0 ruleset for duels and team
 * battles alike, while Solana keeps its earlier ones. A backend that predates per-chain rules sends
 * only the top-level fields, which then apply to every chain.
 *
 * Pure and kept apart from `useBattleConfig`, whose query the hook tests stub.
 */

/** The ruleset a duel on `chainId` must be signed against: that chain's, or the top-level one. */
export function duelRulesetFor(config: BattleConfig, chainId: string): { hash: string; version: number } {
    return config.rulesets?.[chainId]?.duel ?? config.ruleset;
}

/** The ruleset a team battle or defence plan on `chainId` must be signed against, if any. */
export function teamRulesetFor(config: BattleConfig, chainId: string): { hash: string; version: number } | undefined {
    return config.rulesets?.[chainId]?.team ?? config.team?.ruleset;
}
