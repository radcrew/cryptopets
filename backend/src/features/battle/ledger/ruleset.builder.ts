import {
    ATTRIBUTES_SOURCE_DEFAULT_RULESET,
    chainFamily,
    type ChainId,
    EFFECTS_SOURCE_DEFAULT_RULESET,
    hashRuleset,
    type Hex,
    type ItemEffectRow,
    type ItemModifier,
    type Ruleset,
    SOURCE_DEFAULT_RULESET,
    TEAM_SOURCE_DEFAULT_RULESET,
} from '@cryptopets/protocol';
import { armoryItemEffect } from '@shared/core/node';

import { env } from '@config/env';
import { getCombatCatalog, itemCatalogGeneration } from '@features/inventory';

/**
 * Builds the ruleset this deployment fights under (roadmap §4).
 *
 * `SOURCE_DEFAULT_RULESET` is the local-development baseline and ships with an empty item
 * catalog, deliberately: `@cryptopets/protocol` is MIT and cannot import the catalog,
 * which is content owned by a PolyForm package. So the catalog is joined on here, the same
 * way a deployment already reads `skillConfig` from `GameConfig` rather than trusting the
 * constant beside it.
 *
 * Only equipment reaches the ruleset. A potion cannot change a fight, and listing one
 * would make adding a collectible move `rulesetHash` — which invalidates every outstanding
 * defence authorization, since consent is bound to that hash. Re-prompting every defender
 * because a badge was added would train players to click through the one prompt that
 * matters.
 */

/**
 * Cached for the process's life.
 *
 * The catalog changes when someone runs the seeder, which is a deploy-shaped event, and
 * this is read on every accept. Re-querying per battle would put a table scan on the hot
 * path to answer the same question. A catalog edit therefore needs a restart to take
 * effect, which is the right shape for something that invalidates outstanding consent:
 * it should be a deliberate rollout, not a row edit that quietly re-prices live battles.
 *
 * Stamped with the catalog generation it was built from, so dropping the catalog drops
 * this too. Two independent process-life caches over the same rows was a trap: whichever
 * one a caller knew to reset, the other kept answering from data that no longer existed.
 */
interface Served {
    ruleset: Ruleset;
    hash: Hex;
}

let cached: { duel: Served; team: Served; attributes: Served; effects: Served; generation: number } | null = null;

/**
 * Which rules a chain's battles are fought under.
 *
 * EVM pets come from the 3.0 contracts, whose 24-digit DNA carries Speed, Range, Potential and
 * Temperament, so EVM duels and team battles share the one layout 4 ruleset (docs/battle-protocol.md
 * §F, "Attributes 2.0"): one hash, so a defender consents once for both. Solana pets keep 16-digit
 * DNA with none of those genes, so Solana stays on the rulesets it has always fought under.
 *
 * Takes the chain id as a string because two of its callers read it from a query parameter. Any
 * value that is not an `eip155:` id is not EVM, and so is answered with the older rules.
 */
function servedFor(chainId: string, kind: 'duel' | 'team', served: NonNullable<typeof cached>): Served {
    if (chainFamily(chainId as ChainId) === 'evm') {
        // One ruleset for EVM duels and team battles alike, so a defender consents once:
        // layout 5 with the Pulse Armory switched on, layout 4 otherwise.
        return env.battle.pulseArmoryEnabled ? served.effects : served.attributes;
    }
    return kind === 'duel' ? served.duel : served.team;
}

/** The ruleset a duel on `chainId` is fought under. */
export async function servedRuleset(chainId: string): Promise<Ruleset> {
    return servedFor(chainId, 'duel', await buildServed()).ruleset;
}

async function buildServed(): Promise<NonNullable<typeof cached>> {
    // Read before the await, not after: a reset landing mid-build then stamps this result
    // with the older generation, so the next call rebuilds. The other order would stamp a
    // half-stale ruleset as current.
    const generation = itemCatalogGeneration();
    if (cached && cached.generation === generation) {
        return cached;
    }

    // The strict read: an equipment row whose modifier will not parse throws here rather
    // than dropping out of the list. Dropping it would move `rulesetHash` and invalidate
    // every outstanding defence authorization on the strength of one bad column.
    const catalog = await getCombatCatalog();
    const itemCatalog: ItemModifier[] = [];
    // The Pulse Armory's items (ruleset layout 5): a catalog row with no flat stats, which is
    // how the ruleset knows their slot, and the effect both engines run. Only layout 5 lists
    // them, so the layout 4 ruleset, and every consent bound to its hash, stays as it was.
    const armoryCatalog: ItemModifier[] = [];
    const itemEffects: ItemEffectRow[] = [];
    for (const item of catalog) {
        if (item.effect?.kind === 'armory' && item.slot !== null) {
            const itemType = BigInt(item.itemType);
            armoryCatalog.push({ itemType, slot: item.slot, hp: 0, atk: 0, def: 0, int: 0, mdef: 0 });
            itemEffects.push({ itemType, ...armoryItemEffect(item.effect) });
            continue;
        }
        if (item.effect?.kind !== 'stat_bonus' || item.slot === null) {
            continue;
        }
        itemCatalog.push({
            itemType: BigInt(item.itemType),
            slot: item.slot,
            hp: item.effect.hp,
            atk: item.effect.atk,
            def: item.effect.def,
            int: item.effect.int,
            mdef: item.effect.mdef,
        });
    }

    // Ascending by item type, which the protocol requires: the order is part of the
    // ruleset digest, and `assertRuleset` refuses to sort silently so a duplicate item
    // type surfaces rather than being tidied away.
    const ascending = (a: { itemType: bigint }, b: { itemType: bigint }) => (a.itemType < b.itemType ? -1 : a.itemType > b.itemType ? 1 : 0);
    itemCatalog.sort(ascending);
    itemEffects.sort(ascending);

    // The team and Attributes 2.0 rulesets are built here, from the same catalog read and
    // stamped with the same generation, rather than in caches of their own: two caches over
    // one catalog is the trap the generation stamp exists to prevent.
    const served = (base: Ruleset): Served => {
        const ruleset: Ruleset = { ...base, itemCatalog };
        return { ruleset, hash: hashRuleset(ruleset) };
    };
    const effectsRuleset: Ruleset = {
        ...EFFECTS_SOURCE_DEFAULT_RULESET,
        itemCatalog: [...itemCatalog, ...armoryCatalog].sort(ascending),
        itemEffects,
    };
    cached = {
        duel: served(SOURCE_DEFAULT_RULESET),
        team: served(TEAM_SOURCE_DEFAULT_RULESET),
        attributes: served(ATTRIBUTES_SOURCE_DEFAULT_RULESET),
        effects: { ruleset: effectsRuleset, hash: hashRuleset(effectsRuleset) },
        generation,
    };
    return cached;
}

/**
 * The hash of the served ruleset, derived once per catalog generation.
 *
 * Every caller that needs it used to run `hashRuleset(await servedRuleset())` itself, and
 * four sites doing that is four chances to hash something else. It was not hypothetical:
 * matchmaking hashed `SOURCE_DEFAULT_RULESET` while defenders signed against the served
 * one, so the consent filter matched no authorization ever written and the opponent list
 * came back empty on a deployment full of consenting pets. Nothing detected it, because an
 * empty list is also the correct answer when nobody has consented.
 *
 * Deriving it beside the ruleset it belongs to makes that class of divergence impossible
 * rather than merely fixed: there is one place the value comes from, and a caller cannot
 * reach the ruleset without the matching hash being right there.
 *
 * It also takes a keccak over the whole ruleset — item catalog included — off the
 * matchmaking query path, which ran it per request.
 */
export async function servedRulesetHash(chainId: string): Promise<Hex> {
    return servedFor(chainId, 'duel', await buildServed()).hash;
}

/**
 * The ruleset team battles on `chainId` fight under, with the same item catalog as
 * `servedRuleset`.
 *
 * On Solana this is layout 3, the launch team rules, separate from the duel ruleset because a
 * different ruleset is a different `rulesetHash` and duel consent is bound to the hash: moving
 * duels onto layout 3 would cancel every defender's authorization on deploy. On EVM it is the
 * same layout 4 ruleset duels fight under, which the fresh 3.0 deployment made free to adopt.
 * Defence plans bind to this hash.
 */
export async function servedTeamRuleset(chainId: string): Promise<Ruleset> {
    return servedFor(chainId, 'team', await buildServed()).ruleset;
}

/** The hash of `servedTeamRuleset`, derived with it. */
export async function servedTeamRulesetHash(chainId: string): Promise<Hex> {
    return servedFor(chainId, 'team', await buildServed()).hash;
}

/**
 * Test seam: drops the memoized ruleset directly.
 *
 * Rarely the one to reach for now. `resetItemCatalog()` invalidates this as well, which is
 * what a caller changing catalog rows actually wants; this is for a test that stubs the
 * catalog module itself and so never bumps a generation.
 */
export function resetServedRuleset(): void {
    cached = null;
}
