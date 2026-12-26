#!/usr/bin/env tsx
/**
 * Airdrop pets and items to the wallets you name.
 *
 * Pets: one of every species (`--pets=every-species`, the default), a predefined list
 * (`--pets=<file>`, JSON `{ "pets": [{ "name", "speciesId", "tier" }] }`), or none
 * (`--pets=none`). Each is created by PetCore.createPet with DNA whose gene total earns its tier
 * under GameConfig's live cut points (airdrop-pets.ts) and minted to the wallet by PetCore.mintTo.
 * Its wallet's mint count is not touched, so an airdrop costs nobody the starter pack or a
 * cheaper summon.
 *
 * Items: every item in airdrop-items.json at its quantity (or `--items=<file>`, or
 * `--items=none`), by ItemCore.mintTo.
 *
 * Both are calls for authorized callers, and the owner is not one by default: the key that can
 * upgrade the contracts should not be a day-to-day operator. So the script authorizes the owner
 * key for the run and revokes it after, even when the run fails, and the CallerAuthorized and
 * CallerRevoked events record that it did. Run it with the contracts' owner key. A dry run by
 * default: it prints what it would send. Pass --execute to send.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/airdrop.ts --network=base-sepolia \
 *       --deployment-id=<name> --to=0xA,0xB [--pets=every-species|<file>|none] \
 *       [--items=<file>|none] [--start=<n>] [--adopt=<petId>] [--execute]
 *
 * A run that stops part way (a node timing out, say) says how to carry on: `--start=n` skips
 * each wallet's first n pets, and `--adopt=<petId>` first sends the first wallet a pet the
 * stopped run created but did not send, which otherwise stays with no owner.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAddress, parseAbi, parseEventLogs, type Address } from 'viem';

import { dnaForTier, everySpecies, readPetList, TIER_COUNT, type PlannedPet } from './airdrop-pets.js';
import { arg, openStack, recorded, type StackContext } from './upgrade-common.js';

const usage =
    'tsx scripts/airdrop.ts --network=<name> --deployment-id=<name> --to=0xA,0xB [--pets=every-species|<file>|none] [--items=<file>|none] [--start=<n>] [--adopt=<petId>] [--execute]';
const execute = process.argv.includes('--execute');

const petCoreAbi = parseAbi([
    'function authorizedCallers(address) view returns (bool)',
    'function authorizeCaller(address caller)',
    'function revokeCaller(address caller)',
    'function createPet(string name_, uint256 dna, uint8 rarity, uint8 generation, uint16 speciesId, uint256 parent1Id, uint256 parent2Id) returns (uint256)',
    'function mintTo(address to, uint256 tokenId)',
    'event NewPet(uint256 indexed petId, string name, uint256 dna, uint8 rarity)',
]);
const itemCoreAbi = parseAbi([
    'function authorizedCallers(address) view returns (bool)',
    'function authorizeCaller(address caller)',
    'function revokeCaller(address caller)',
    'function mintTo(address to, uint256 itemType, uint256 quantity)',
]);
const gameConfigAbi = parseAbi(['function tierCuts() view returns (uint16[6])']);

/** As the game names them (shared's PET_TIER_NAMES): Mythic sits below Legendary. */
const TIER_NAMES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Mythic', 'Legendary', 'Fable'];

function wallets(): Address[] {
    const list = (arg('to') ?? '').split(',').map((a) => a.trim()).filter(Boolean);
    if (list.length === 0) throw new Error(`Name the wallets with --to=0xA,0xB\nUsage: ${usage}`);
    for (const a of list) if (!isAddress(a)) throw new Error(`"${a}" is not an address`);
    return list as Address[];
}

function plannedPets(): PlannedPet[] {
    const pets = arg('pets') ?? 'every-species';
    if (pets === 'none') return [];
    return pets === 'every-species' ? everySpecies() : readPetList(resolve(pets));
}

function plannedItems(): [bigint, bigint][] {
    const choice = arg('items');
    if (choice === 'none') return [];
    const file = resolve(choice ?? resolve(dirname(fileURLToPath(import.meta.url)), 'airdrop-items.json'));
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { items?: Record<string, unknown> };
    if (!parsed.items) throw new Error(`${file} has no "items" object`);
    return Object.entries(parsed.items).map(([id, quantity]) => {
        if (!/^[1-9][0-9]*$/.test(id) || !Number.isInteger(quantity) || (quantity as number) < 1) {
            throw new Error(`${file}: item ${id} needs a whole quantity of at least 1`);
        }
        return [BigInt(id), BigInt(quantity as number)];
    });
}

/**
 * The next nonce, counted here from one reading at the start rather than asked of the node before
 * every send: a public endpoint balances requests across nodes, and one a block behind answered
 * with a nonce already spent ("nonce too low"), stopping a run part way.
 */
let nextNonce = 0;

/** Sends one write, waits for it and returns its receipt, throwing if it reverts. */
async function write(stack: StackContext, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) {
    const hash = await stack.wallet.writeContract({ address, abi, functionName, args, nonce: nextNonce } as never);
    nextNonce += 1;
    // Each step waits on the last, so the receipt is looked for every second, not every four.
    const receipt = await stack.publicClient.waitForTransactionReceipt({ hash, pollingInterval: 1_000 });
    if (receipt.status !== 'success') throw new Error(`${functionName} reverted (tx ${hash})`);
    return receipt;
}

async function main() {
    const to = wallets();
    const pets = plannedPets();
    const items = plannedItems();
    const start = Number(arg('start') ?? 0);
    const adopt = arg('adopt');
    if (adopt !== undefined && !/^[1-9][0-9]*$/.test(adopt)) throw new Error(`--adopt takes a pet id, not "${adopt}"`);
    const stack = openStack(usage);
    const { publicClient } = stack;
    const signer = stack.wallet.account!.address;
    const petCore = recorded(stack, 'PetCore');
    const itemCore = recorded(stack, 'ItemCore');
    const gameConfig = recorded(stack, 'GameConfig');
    const cuts = (await publicClient.readContract({ address: gameConfig, abi: gameConfigAbi, functionName: 'tierCuts' })).map(Number);
    nextNonce = await publicClient.getTransactionCount({ address: signer, blockTag: 'pending' });

    const byTier = TIER_NAMES.map((name, i) => `${pets.filter((p) => p.tier === i + 1).length} ${name}`).join(', ');
    console.log(`${execute ? 'Executing' : 'Dry run (pass --execute to send)'} on ${stack.network.name}, deployment ${stack.deploymentDir}`);
    console.log(`To: ${to.join(', ')}`);
    console.log(`Each wallet: ${pets.length - Math.min(start, pets.length)} pets (${byTier}${start ? `, from #${start}` : ''}), ${items.length} item types`);
    console.log(`Tier cut points on chain: ${cuts.join(', ')} (tiers 1 to ${TIER_COUNT})`);
    if (adopt) console.log(`First: pet ${adopt}, created by a stopped run, to ${to[0]}`);
    if (!execute) return;

    // The owner key, authorized for this run only, and revoked again whatever happens.
    const granted: Address[] = [];
    for (const [address, abi] of [[petCore, petCoreAbi], [itemCore, itemCoreAbi]] as const) {
        const already = await publicClient.readContract({ address, abi, functionName: 'authorizedCallers', args: [signer] });
        if (already || (address === petCore && pets.length === 0 && !adopt) || (address === itemCore && items.length === 0)) continue;
        await write(stack, address, abi, 'authorizeCaller', [signer]);
        granted.push(address);
        console.log(`Authorized ${signer} on ${address === petCore ? 'PetCore' : 'ItemCore'} for this run`);
    }
    // Where the run is, so a stop can say how to carry on.
    let at: { wallet: Address; n: number; created: bigint | null } | null = null;
    try {
        if (adopt) {
            await write(stack, petCore, petCoreAbi, 'mintTo', [to[0], BigInt(adopt)]);
            console.log(`  Pet ${adopt} sent to ${to[0]}`);
        }
        for (const wallet of to) {
            for (let n = start; n < pets.length; n++) {
                const pet = pets[n]!;
                at = { wallet, n, created: null };
                const dna = dnaForTier(pet.tier, cuts);
                const created = await write(stack, petCore, petCoreAbi, 'createPet', [pet.name, dna, pet.tier, 0, pet.speciesId, 0n, 0n]);
                const [event] = parseEventLogs({ abi: petCoreAbi, eventName: 'NewPet', logs: created.logs });
                if (!event) throw new Error(`createPet for ${pet.name} logged no NewPet`);
                at.created = event.args.petId;
                await write(stack, petCore, petCoreAbi, 'mintTo', [wallet, event.args.petId]);
                console.log(`  #${n} ${pet.name} (${TIER_NAMES[pet.tier - 1]}) is pet ${event.args.petId}, sent to ${wallet}`);
            }
            at = null;
            for (const [itemType, quantity] of items) {
                await write(stack, itemCore, itemCoreAbi, 'mintTo', [wallet, itemType, quantity]);
                console.log(`  ${quantity} of item ${itemType} sent to ${wallet}`);
            }
        }
    } catch (error) {
        if (at) {
            const resume = at.created === null ? `--start=${at.n}` : `--start=${at.n + 1} --adopt=${at.created}`;
            console.error(`Stopped at pet #${at.n} for ${at.wallet}. To carry on: --to=${at.wallet} ${resume}, then the wallets after it.`);
        }
        throw error;
    } finally {
        for (const address of granted) {
            await write(stack, address, address === petCore ? petCoreAbi : itemCoreAbi, 'revokeCaller', [signer]);
            console.log(`Revoked ${signer} on ${address === petCore ? 'PetCore' : 'ItemCore'}`);
        }
    }
    console.log('Done.');
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
