/**
 * Shared setup and guards for the scripts that change a deployed stack (upgrade-pet-core,
 * upgrade-game-logic, upgrade-item-core, upgrade-game-config and handover-ownership).
 *
 * A UUPS proxy accepts any implementation that answers `proxiableUUID`, so nothing on chain
 * stops an upgrade to code whose storage or data format does not match the proxy's. These
 * checks are the off-chain part of that safety:
 *   - the deployment must be named explicitly (requireDeploymentDir), since the default
 *     directory can hold a superseded stack;
 *   - the proxy's VERSION is read before anything is deployed, and the upgrade is refused
 *     unless its major version matches the new implementation's (a major bump means a fresh
 *     deployment, not an upgrade);
 *   - optional call data (`--call=0x...`) runs in the same transaction through
 *     upgradeToAndCall, so a reinitializer cannot be front-run between two transactions.
 *
 * Storage-layout validation tooling is not wired in yet; until it is, review the layout of
 * every upgrade by hand.
 */
import 'dotenv/config';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
    BaseError,
    ContractFunctionRevertedError,
    ContractFunctionZeroDataError,
    createPublicClient,
    createWalletClient,
    http,
    type Account,
    type Chain,
    type PublicClient,
    type Transport,
    type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base, baseSepolia, sepolia } from 'viem/chains';

import { getNetwork, requireDeploymentDir, resolveRpcUrl, type NetworkSpec } from './networks.js';

export interface Artifact {
    abi: unknown[];
    bytecode: `0x${string}`;
}

export function loadArtifact(name: string): Artifact {
    return JSON.parse(
        readFileSync(join(process.cwd(), 'artifacts', 'src', `${name}.sol`, `${name}.json`), 'utf8'),
    ) as Artifact;
}

/** A `--name=value` argument, or undefined. */
export function arg(name: string, argv: string[] = process.argv): string | undefined {
    return argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
}

/** Add an entry here to run these scripts on another network. */
const CHAINS: Record<string, Chain> = { sepolia, 'base-sepolia': baseSepolia, base };

export interface StackContext {
    network: NetworkSpec;
    deploymentDir: string;
    addresses: Record<string, string>;
    publicClient: PublicClient;
    wallet: WalletClient<Transport, Chain, Account>;
}

/**
 * Resolves the network, the explicitly named deployment, its recorded addresses and the
 * clients. Exits with a message on anything missing.
 */
export function openStack(usage: string): StackContext {
    const fail = (message: string): never => {
        console.error(message);
        process.exit(1);
    };

    const networkArg = arg('network');
    if (!networkArg) fail(`Usage: ${usage}`);
    const network = getNetwork(networkArg!) ?? fail(`Unknown network "${networkArg}". See scripts/networks.ts.`);
    const chain = CHAINS[network.name] ?? fail(`No viem chain wired up for "${network.name}"; add it to CHAINS in scripts/upgrade-common.ts.`);
    const rpcUrl = resolveRpcUrl(network) ?? fail(`Missing ${network.envPrefix}_RPC_URL in contracts/ethereum/.env`);
    const pk = process.env.PRIVATE_KEY ?? fail('Missing PRIVATE_KEY in contracts/ethereum/.env (must be the contracts\' owner).');

    let deploymentDir = '';
    try {
        deploymentDir = requireDeploymentDir();
    } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
    }
    const addressesPath = join(process.cwd(), 'ignition', 'deployments', deploymentDir, 'deployed_addresses.json');
    let addresses: Record<string, string> = {};
    try {
        addresses = JSON.parse(readFileSync(addressesPath, 'utf8')) as Record<string, string>;
    } catch {
        fail(`No deployment record at ${addressesPath}.`);
    }

    const account = privateKeyToAccount((pk.startsWith('0x') ? pk : `0x${pk}`) as `0x${string}`);
    const publicClient = createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient;
    const wallet = createWalletClient({ account, chain, transport: http(rpcUrl) });
    return { network, deploymentDir, addresses, publicClient, wallet };
}

/** The address recorded under `CryptoPetsV2Live#<key>`, or an exit with a message. */
export function recorded(stack: StackContext, key: string): `0x${string}` {
    const address = stack.addresses[`CryptoPetsV2Live#${key}`];
    if (!address) {
        console.error(`${key} is not in deployment "${stack.deploymentDir}".`);
        process.exit(1);
    }
    return address as `0x${string}`;
}

/** The VERSION constant declared in src/<name>.sol, read from the source. */
export function sourceVersion(name: string): string {
    const source = readFileSync(join(process.cwd(), 'src', `${name}.sol`), 'utf8');
    const match = source.match(/string\s+public\s+constant\s+VERSION\s*=\s*"([^"]+)"/);
    if (!match) throw new Error(`No VERSION constant found in src/${name}.sol`);
    return match[1];
}

export function majorOf(version: string): number {
    const major = Number(version.split('.')[0]);
    if (!Number.isInteger(major)) throw new Error(`Unreadable version "${version}"`);
    return major;
}

/** The optional `--call=0x...` argument: data for upgradeToAndCall. */
export function callDataArg(argv: string[] = process.argv): `0x${string}` | undefined {
    const value = arg('call', argv);
    if (value === undefined || value === '') return undefined;
    if (!/^0x[0-9a-fA-F]*$/.test(value) || value.length < 10 || value.length % 2 !== 0) {
        throw new Error('--call must be hex call data (a 4-byte selector at least).');
    }
    return value as `0x${string}`;
}

/**
 * True only when a read failed because the function does not exist at that address: the
 * call reverted with no data at all, or returned nothing. A network error, a decoded revert
 * or anything else is not "absent" and must stop the script.
 */
export function isMissingFunction(error: unknown): boolean {
    if (!(error instanceof BaseError)) return false;
    const found = error.walk(
        (e) => e instanceof ContractFunctionZeroDataError || e instanceof ContractFunctionRevertedError,
    );
    if (found instanceof ContractFunctionZeroDataError) return true;
    if (found instanceof ContractFunctionRevertedError) {
        return found.data === undefined && (found.raw === undefined || found.raw === '0x');
    }
    return false;
}

/**
 * Refuses to go on unless the proxy's current VERSION has the same major version as the
 * implementation about to replace it. Runs before anything is deployed.
 */
export async function assertUpgradeCompatible(
    publicClient: PublicClient,
    proxy: `0x${string}`,
    name: string,
    artifact: Artifact,
): Promise<{ from: string; to: string }> {
    let current: string;
    try {
        current = String(await publicClient.readContract({
            address: proxy,
            abi: artifact.abi,
            functionName: 'VERSION',
        } as never));
    } catch (e) {
        throw new Error(`Could not read VERSION from ${name} proxy ${proxy}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    }
    const next = sourceVersion(name);
    if (majorOf(current) !== majorOf(next)) {
        throw new Error(
            `${name} proxy ${proxy} runs ${current}, and the compiled implementation is ${next}. ` +
            `A different major version is a fresh deployment, not an upgrade of this proxy.`
        );
    }
    return { from: current, to: next };
}

/**
 * Checks the proxy, deploys the implementation and upgrades the proxy to it, calling
 * `callData` in the same transaction when given. Returns the new implementation's address.
 */
export async function guardedUpgrade(
    stack: StackContext,
    proxy: `0x${string}`,
    name: string,
    callData?: `0x${string}`,
): Promise<`0x${string}`> {
    const { publicClient, wallet } = stack;
    const artifact = loadArtifact(name);
    // Said out loud before anything is sent. Upgrading the wrong proxy is silent: it
    // succeeds, and the stack everyone is using is simply not the one that changed.
    console.log(`Deployment "${stack.deploymentDir}" -> ${name} proxy ${proxy}`);
    const { from, to } = await assertUpgradeCompatible(publicClient, proxy, name, artifact);
    console.log(`- proxy runs ${from}; upgrading to ${to}${callData ? ' with a call' : ''}`);

    console.log(`Deploying a fresh ${name} implementation as ${wallet.account.address}...`);
    const deployHash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [] } as never);
    const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
    const newImpl = deployReceipt.contractAddress;
    if (!newImpl) throw new Error(`Deploy succeeded but the receipt has no contractAddress (tx ${deployHash})`);
    console.log(`- new ${name} implementation: ${newImpl}`);

    // upgradeTo when there is nothing to call: this OpenZeppelin version's upgradeToAndCall
    // always delegatecalls, and with empty data that fails.
    const upgradeHash = await wallet.writeContract({
        address: proxy,
        abi: artifact.abi,
        functionName: callData ? 'upgradeToAndCall' : 'upgradeTo',
        args: callData ? [newImpl, callData] : [newImpl],
    } as never);
    const receipt = await publicClient.waitForTransactionReceipt({ hash: upgradeHash });
    console.log(`- upgrade tx ${upgradeHash}: ${receipt.status === 'success' ? 'confirmed' : 'REVERTED'}`);
    if (receipt.status !== 'success') throw new Error(`Upgrade of ${name} reverted (tx ${upgradeHash})`);

    const version = await publicClient.readContract({ address: proxy, abi: artifact.abi, functionName: 'VERSION' } as never);
    console.log(`- proxy now reports VERSION ${String(version)}`);
    return newImpl;
}

/** Sends one write and waits for it, throwing if it reverts. */
export async function send(
    stack: StackContext,
    address: `0x${string}`,
    abi: unknown[],
    functionName: string,
    args: unknown[],
): Promise<void> {
    const hash = await stack.wallet.writeContract({ address, abi, functionName, args } as never);
    const receipt = await stack.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${functionName}(${args.join(', ')}) reverted (tx ${hash})`);
    console.log(`  - ${functionName}(${args.join(', ')}) confirmed`);
}
