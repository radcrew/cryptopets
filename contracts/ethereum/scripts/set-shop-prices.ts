#!/usr/bin/env tsx
/**
 * Set ItemShop's prices from the checked-in list in shop-prices.json.
 *
 * ItemShop keeps no list of what it sells, only `priceOf(itemType)`, and an item is on sale
 * exactly when its price is above zero. The game's stall reads `priceOf` for every catalog
 * item, so this list is what decides the stall's stock. Only items whose price differs from
 * the chain's are sent, so a rerun with nothing changed sends nothing.
 *
 * The prices are ether amounts as strings, so a value like 0.0035 is exact rather than a
 * float. An item missing from the list is left as it is; a price of "0" takes it off sale.
 *
 * Run it with the ItemShop owner's key (the deployer, until ownership moves to a Safe; after
 * that the Safe must send these calls itself). Dry run by default: it prints what it would
 * send and sends nothing. Pass --execute to send.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/set-shop-prices.ts \
 *       --network=base-sepolia --deployment-id=<name> [--prices=<file>] [--execute]
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatEther, parseAbi, parseEther } from 'viem';

import { arg, openStack, recorded, send } from './upgrade-common.js';

const usage = 'tsx scripts/set-shop-prices.ts --network=<name> --deployment-id=<name> [--prices=<file>] [--execute]';
const execute = process.argv.includes('--execute');
const pricesFile = resolve(arg('prices') ?? resolve(dirname(fileURLToPath(import.meta.url)), 'shop-prices.json'));

const shopAbi = parseAbi([
    'function owner() view returns (address)',
    'function priceOf(uint256 itemType) view returns (uint256)',
    'function setPrice(uint256 itemType, uint256 price)',
]);

/** The list as wei by token id, refusing anything that is not a plain id and ether amount. */
export function readPriceList(file: string): Map<bigint, bigint> {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { prices?: Record<string, unknown> };
    if (!parsed.prices || typeof parsed.prices !== 'object') throw new Error(`${file} has no "prices" object`);
    const prices = new Map<bigint, bigint>();
    for (const [id, value] of Object.entries(parsed.prices)) {
        if (!/^[1-9][0-9]*$/.test(id)) throw new Error(`${file}: "${id}" is not an item id`);
        if (typeof value !== 'string' || !/^[0-9]+(\.[0-9]+)?$/.test(value)) {
            throw new Error(`${file}: item ${id}'s price must be an ether amount as a string, such as "0.001"`);
        }
        prices.set(BigInt(id), parseEther(value));
    }
    return prices;
}

async function main() {
    const prices = readPriceList(pricesFile);
    const stack = openStack(usage);
    const { publicClient, wallet } = stack;
    const shop = recorded(stack, 'ItemShop');

    const owner = await publicClient.readContract({ address: shop, abi: shopAbi, functionName: 'owner' });
    console.log(`${execute ? 'Executing' : 'Dry run (pass --execute to send)'}: ItemShop ${shop} prices from ${pricesFile}`);

    const changes: [bigint, bigint][] = [];
    for (const [itemType, price] of prices) {
        const current = await publicClient.readContract({ address: shop, abi: shopAbi, functionName: 'priceOf', args: [itemType] });
        if (current === price) {
            console.log(`- item ${itemType}: ${formatEther(price)} ETH, already set`);
            continue;
        }
        console.log(`- item ${itemType}: ${formatEther(current)} ETH to ${formatEther(price)} ETH`);
        changes.push([itemType, price]);
    }
    if (changes.length === 0) {
        console.log('Nothing to change.');
        return;
    }
    if (owner.toLowerCase() !== wallet.account.address.toLowerCase()) {
        const message = `ItemShop is owned by ${owner}, not by this key (${wallet.account.address}), so it cannot set prices.`;
        if (execute) throw new Error(`${message} Nothing was sent.`);
        console.warn(`! ${message}`);
    }
    if (!execute) return;

    for (const [itemType, price] of changes) {
        await send(stack, shop, shopAbi as unknown as unknown[], 'setPrice', [itemType, price]);
    }
    console.log(`\nDone: ${changes.length} price${changes.length === 1 ? '' : 's'} set.`);
}

// Only when run, so a test can import readPriceList without opening a chain connection.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        await main();
    } catch (e) {
        console.error(e instanceof Error ? e.message : String(e));
        process.exit(1);
    }
}
