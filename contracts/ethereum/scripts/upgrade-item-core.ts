#!/usr/bin/env tsx
/**
 * Upgrade ItemCore's UUPS implementation without touching the proxy address.
 *
 * Same reasoning and the same guards as upgrade-game-logic.ts: Ignition only handles the
 * first deploy, the deployment must be named explicitly, and the upgrade is refused unless
 * the proxy's major VERSION matches the new source's. Pass `--call=0x...` to run a
 * reinitializer in the same transaction through upgradeToAndCall.
 *
 * ItemCore holds escrowed equipment, so review its storage layout by hand before every
 * upgrade: a shifted `_equipped` mapping would strand every worn item.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/upgrade-item-core.ts \
 *       --network=base-sepolia --deployment-id=<name> [--call=0x...]
 */
import { callDataArg, guardedUpgrade, openStack, recorded } from './upgrade-common.js';

const stack = openStack('tsx scripts/upgrade-item-core.ts --network=<name> --deployment-id=<name> [--call=0x...]');
const proxy = recorded(stack, 'ItemCoreProxy');

try {
    await guardedUpgrade(stack, proxy, 'ItemCore', callDataArg());
    console.log(`\nItemCoreProxy (${proxy}) now runs the current source. No .env changes needed anywhere.`);
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
}
