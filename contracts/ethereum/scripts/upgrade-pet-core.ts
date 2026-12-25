#!/usr/bin/env tsx
/**
 * Upgrade PetCore's UUPS implementation without touching the proxy address, and
 * optionally point tokenURI at the metadata service in the same run.
 *
 * Same reasoning and the same guards as upgrade-game-logic.ts: Ignition only handles the
 * first deploy, the deployment must be named explicitly, and the upgrade is refused unless
 * the proxy's major VERSION matches the new source's. Pass `--call=0x...` to run a
 * reinitializer in the same transaction through upgradeToAndCall.
 *
 * The base URI is a separate owner call, not part of the upgrade: an upgrade alone leaves
 * tokenURI returning exactly what it returned before, so the two steps can be verified
 * independently and the URI can be changed later without redeploying.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/upgrade-pet-core.ts \
 *       --network=base-sepolia --deployment-id=<name> [--call=0x...]
 *   pnpm --prefix contracts/ethereum exec tsx scripts/upgrade-pet-core.ts \
 *       --network=base-sepolia --deployment-id=<name> --base-uri=https://art.cryptopets.io/metadata/evm/
 *
 * The token id is appended verbatim, so --base-uri must end with its own separator
 * (usually "/"). Pass --base-uri only, with no upgrade, via --skip-upgrade.
 */
import { arg, callDataArg, guardedUpgrade, loadArtifact, openStack, recorded, send } from './upgrade-common.js';

const usage = 'tsx scripts/upgrade-pet-core.ts --network=<name> --deployment-id=<name> [--call=0x...] [--base-uri=<url>] [--skip-upgrade]';
const baseUri = arg('base-uri');
const skipUpgrade = process.argv.includes('--skip-upgrade');
if (skipUpgrade && baseUri === undefined) {
    console.error('--skip-upgrade with no --base-uri would do nothing.');
    process.exit(1);
}

const stack = openStack(usage);
const proxy = recorded(stack, 'PetCoreProxy');
const petCore = loadArtifact('PetCore');

try {
    if (!skipUpgrade) {
        await guardedUpgrade(stack, proxy, 'PetCore', callDataArg());
    }

    if (baseUri !== undefined) {
        if (baseUri !== '' && !/[/=?&#]$/.test(baseUri)) {
            // Warn rather than refuse: a query-style base is legitimate, and the value is
            // fixable by re-running. Appending "7" to ".../metadata" is the mistake to catch.
            console.warn(`! --base-uri does not end with a separator: "${baseUri}"`);
            console.warn(`  tokenURI(7) would be "${baseUri}7"; pass a trailing "/" if that is wrong.`);
        }
        console.log(`Setting base token URI to "${baseUri || '(empty -> contract default)'}"...`);
        await send(stack, proxy, petCore.abi, 'setBaseTokenUri', [baseUri]);
    }

    const effective = await stack.publicClient.readContract({
        address: proxy,
        abi: petCore.abi,
        functionName: 'baseTokenUri',
    } as never);
    console.log(`\nPetCoreProxy (${proxy}) base token URI: ${String(effective)}`);
    console.log('No .env changes needed anywhere; the proxy address is unchanged.');
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
}
