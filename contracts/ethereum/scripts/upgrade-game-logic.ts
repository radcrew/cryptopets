#!/usr/bin/env tsx
/**
 * Upgrade GameLogic's UUPS implementation without touching the proxy address.
 *
 * Hardhat Ignition (ignition/modules/CryptoPetsV2Live.ts) only ever handles the first
 * deploy: once a future succeeds, Ignition's journal marks it permanently done, so
 * re-running `deploy:*` reports "nothing new to deploy" regardless of source changes. It
 * doesn't diff bytecode against what's live on-chain. This script deploys a fresh GameLogic
 * implementation directly and upgrades the existing GameLogicProxy to it, which is how a
 * UUPS upgrade actually works: the proxy address (and every consumer's .env config) never
 * changes.
 *
 * It refuses unless the proxy's major VERSION matches the new source's, and it needs the
 * deployment named explicitly (see scripts/upgrade-common.ts). Pass `--call=0x...` to run a
 * reinitializer in the same transaction through upgradeToAndCall.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/upgrade-game-logic.ts \
 *       --network=base-sepolia --deployment-id=<name> [--call=0x...]
 */
import { callDataArg, guardedUpgrade, openStack, recorded } from './upgrade-common.js';

const stack = openStack('tsx scripts/upgrade-game-logic.ts --network=<name> --deployment-id=<name> [--call=0x...]');
const proxy = recorded(stack, 'GameLogicProxy');

try {
    await guardedUpgrade(stack, proxy, 'GameLogic', callDataArg());
    console.log(`\nGameLogicProxy (${proxy}) now runs the current source. No .env changes needed anywhere.`);
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
}
