#!/usr/bin/env tsx
/**
 * Start the two-step handover of every contract in a deployment to a Safe, and stop the
 * deployer key publishing battle batches.
 *
 * Ignition deploys with one hot key as owner of all seven contracts (GameConfig, PetCore,
 * GameLogic, ItemCore, ItemShop, BattleBatchRegistry, SeasonRewardDistributor), and as UUPS
 * upgrade authority for the three proxies. That key should not stay in charge of a live game.
 * Each contract's ownership is two-step, so this only names the Safe as pending owner; the
 * Safe then calls `acceptOwnership()` on each, and until it does the deployer stays owner and
 * a mistyped address costs nothing.
 *
 * GameConfig is read from GameLogicProxy.gameConfig(), not from the deployment record, which
 * goes stale after upgrade-game-config.ts swaps it.
 *
 * Dry run by default: it prints what it would send and sends nothing. Pass --execute to send.
 * It also reports any operator role the deployer still holds on PetCore or ItemCore; those
 * are left for the owner to revoke deliberately, since a local stack uses them.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/handover-ownership.ts \
 *       --network=base-sepolia --deployment-id=<name> --safe=0x... [--execute]
 */
import { getAddress, isAddress, parseAbi } from 'viem';

import { arg, openStack, recorded, send } from './upgrade-common.js';

const usage = 'tsx scripts/handover-ownership.ts --network=<name> --deployment-id=<name> --safe=0x... [--execute]';
const safeArg = arg('safe');
if (!safeArg || !isAddress(safeArg)) {
    console.error(`Pass the Safe's address with --safe=0x...\nUsage: ${usage}`);
    process.exit(1);
}
const safe = getAddress(safeArg);
const execute = process.argv.includes('--execute');

const stack = openStack(usage);
const { publicClient, wallet } = stack;
const deployer = wallet.account.address;

const ownable = parseAbi([
    'function owner() view returns (address)',
    'function pendingOwner() view returns (address)',
    'function transferOwnership(address newOwner)',
]);
const roles = parseAbi([
    'function gameConfig() view returns (address)',
    'function isPublisher(address) view returns (bool)',
    'function setPublisher(address publisher, bool allowed)',
    'function authorizedCallers(address) view returns (bool)',
    'function isBurner(address) view returns (bool)',
    'function catalogManager() view returns (address)',
]);

async function read<T>(address: `0x${string}`, abi: readonly unknown[], functionName: string, args: unknown[] = []): Promise<T> {
    return publicClient.readContract({ address, abi, functionName, args } as never) as Promise<T>;
}

async function main() {
    if (safe.toLowerCase() === deployer.toLowerCase()) throw new Error('The Safe address is the deployer key itself.');
    const safeCode = await publicClient.getCode({ address: safe });
    if (!safeCode || safeCode === '0x') {
        console.warn(`! ${safe} has no code on ${stack.network.name}. A Safe is a contract; check the address and chain.`);
    }

    const gameLogic = recorded(stack, 'GameLogicProxy');
    const petCore = recorded(stack, 'PetCoreProxy');
    const itemCore = recorded(stack, 'ItemCoreProxy');
    const registry = recorded(stack, 'BattleBatchRegistry');
    const contracts: [string, `0x${string}`][] = [
        ['GameConfig', await read<`0x${string}`>(gameLogic, roles, 'gameConfig')],
        ['PetCore', petCore],
        ['GameLogic', gameLogic],
        ['ItemCore', itemCore],
        ['ItemShop', recorded(stack, 'ItemShop')],
        ['BattleBatchRegistry', registry],
        ['SeasonRewardDistributor', recorded(stack, 'SeasonRewardDistributor')],
    ];

    console.log(`${execute ? 'Executing' : 'Dry run (pass --execute to send)'}: hand deployment "${stack.deploymentDir}" to ${safe}`);
    const pending: [string, `0x${string}`][] = [];
    for (const [name, address] of contracts) {
        const owner = await read<`0x${string}`>(address, ownable, 'owner');
        const pendingOwner = await read<`0x${string}`>(address, ownable, 'pendingOwner');
        if (owner.toLowerCase() === safe.toLowerCase()) {
            console.log(`- ${name} ${address}: already owned by the Safe`);
        } else if (pendingOwner.toLowerCase() === safe.toLowerCase()) {
            console.log(`- ${name} ${address}: the Safe is already pending; it only has to accept`);
        } else if (owner.toLowerCase() !== deployer.toLowerCase()) {
            throw new Error(`${name} ${address} is owned by ${owner}, not by this key (${deployer}). Nothing was sent.`);
        } else {
            console.log(`- ${name} ${address}: transferOwnership(${safe})`);
            pending.push([name, address]);
        }
    }

    const publishing = await read<boolean>(registry, roles, 'isPublisher', [deployer]);
    if (publishing) console.log(`- BattleBatchRegistry: setPublisher(${deployer}, false)`);

    // Reported, not changed: on a local or test stack these are how the deployer mints and
    // seeds items, and revoking them belongs to whoever runs the backend's wallets.
    const leftovers: string[] = [];
    if (await read<boolean>(petCore, roles, 'authorizedCallers', [deployer])) leftovers.push('PetCore authorized caller');
    if (await read<boolean>(itemCore, roles, 'authorizedCallers', [deployer])) leftovers.push('ItemCore minter');
    if (await read<boolean>(itemCore, roles, 'isBurner', [deployer])) leftovers.push('ItemCore burner');
    if ((await read<`0x${string}`>(itemCore, roles, 'catalogManager')).toLowerCase() === deployer.toLowerCase()) {
        leftovers.push('ItemCore catalog manager');
    }
    if (leftovers.length) {
        console.warn(`! The deployer still holds: ${leftovers.join(', ')}. Revoke these once the backend's own wallets hold them.`);
    }

    if (!execute) return;

    // The publisher first: once ownership moves, only the Safe could revoke it.
    if (publishing) await send(stack, registry, roles as unknown as unknown[], 'setPublisher', [deployer, false]);
    for (const [, address] of pending) {
        await send(stack, address, ownable as unknown as unknown[], 'transferOwnership', [safe]);
    }
    console.log(`\nDone. The Safe must now call acceptOwnership() on each contract listed above.`);
}

try {
    await main();
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
}
