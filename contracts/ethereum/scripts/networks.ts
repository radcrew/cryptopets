/**
 * Registry of EVM networks where CryptoPets can be deployed.
 *
 * Pyth Entropy V2 contract addresses: https://docs.pyth.network/entropy/contract-addresses
 *
 * An Entropy contract alone is not enough: Pyth's keeper (Fortuna) has to answer requests,
 * or every mint and breed waits out the cancel delay. According to Pyth's published keeper
 * configuration (read on 2026-12-25), the keeper serves Base, Arbitrum and Optimism and their
 * Sepolia testnets, among others, and does NOT serve Ethereum mainnet, Sepolia, BSC, BSC
 * testnet, Polygon, Amoy, Avalanche or Fuji. Those are kept below only so their names
 * resolve; deploy.ts checks the Entropy address answers before deploying, but it cannot check
 * the keeper, so confirm one serves a chain before using it.
 *
 * For each network, set these env vars in contracts/ethereum/.env:
 *   <PREFIX>_RPC_URL
 *   <PREFIX>_ENTROPY_ADDRESS   (optional if `defaultEntropyAddress` is set below)
 *   <PREFIX>_PET_BASE_URI      (required: the pet metadata base, ending in its separator)
 *   <PREFIX>_ITEM_URI          (required: the item metadata URI, containing {id})
 *   <PREFIX>_BATCH_PUBLISHER   (optional: the backend's anchor wallet; defaults to the deployer)
 *   <PREFIX>_ITEM_WALLET       (optional: the backend's item wallet; defaults to the deployer)
 *   <PREFIX>_CATALOG_MANAGER   (optional: who seeds the item catalog; defaults to the deployer)
 *   <PREFIX>_METADATA_UPDATER  (optional: the ERC-4906 refresh wallet; defaults to nobody)
 *
 * Plus the shared:
 *   PRIVATE_KEY
 *   ETHERSCAN_API_KEY               (for verification)
 */

export interface NetworkSpec {
    /** Hardhat network name (kebab-case). Used as the `--network` flag value. */
    name: string;
    /** Prefix for per-network env vars (UPPER_SNAKE_CASE). */
    envPrefix: string;
    /** EVM chain id. Used to locate `ignition/deployments/chain-<chainId>/`. */
    chainId: number;
    /** Pyth Entropy V2 contract address for this network. If unset, env override is required. */
    defaultEntropyAddress?: `0x${string}`;
    /**
     * Deploy with 60-second training, marriage and proposal timings instead of GameConfig's
     * production ones (24 hours, 24 hours and 7 days), so a team testing can repeat them.
     * Only for the test networks the team plays on.
     */
    devTimings?: boolean;
    /**
     * A test network. deploy.ts skips Ignition's confirmation prompt only on these, so a
     * deployment to a mainnet always asks first.
     */
    testnet?: boolean;
}

export const NETWORKS: NetworkSpec[] = [
    // No default Entropy address: Pyth's keeper does not serve Ethereum Sepolia, and the
    // address once listed here was Base Sepolia's, which on Sepolia is a different contract.
    { name: "sepolia", envPrefix: "SEPOLIA", chainId: 11155111, devTimings: true, testnet: true },
    { name: "mainnet", envPrefix: "MAINNET", chainId: 1 },
    { name: "bsc", envPrefix: "BSC", chainId: 56 },
    { name: "bsc-testnet", envPrefix: "BSC_TESTNET", chainId: 97, testnet: true },
    { name: "polygon", envPrefix: "POLYGON", chainId: 137 },
    { name: "polygon-amoy", envPrefix: "POLYGON_AMOY", chainId: 80002, testnet: true },
    { name: "avalanche", envPrefix: "AVALANCHE", chainId: 43114 },
    { name: "avalanche-fuji", envPrefix: "AVALANCHE_FUJI", chainId: 43113, testnet: true },
    { name: "arbitrum", envPrefix: "ARBITRUM", chainId: 42161 },
    { name: "arbitrum-sepolia", envPrefix: "ARBITRUM_SEPOLIA", chainId: 421614, testnet: true },
    { name: "optimism", envPrefix: "OPTIMISM", chainId: 10 },
    { name: "optimism-sepolia", envPrefix: "OPTIMISM_SEPOLIA", chainId: 11155420, testnet: true },
    {
        name: "base",
        envPrefix: "BASE",
        chainId: 8453,
        // Pyth Entropy V2 on Base, from Pyth's mainnet keeper configuration.
        defaultEntropyAddress: "0x6E7D74FA7d5c90FEF9F0512987605a6d546181Bb",
    },
    {
        name: "base-sepolia",
        envPrefix: "BASE_SEPOLIA",
        chainId: 84532,
        // Pyth Entropy V2 on Base Sepolia, from Pyth's testnet keeper configuration.
        defaultEntropyAddress: "0x41c9e39574F40Ad34c79f1C99B66A45eFB830d4c",
        devTimings: true,
        testnet: true,
    },
];

export function getNetwork(name: string): NetworkSpec | undefined {
    return NETWORKS.find((n) => n.name === name);
}

export interface ResolvedEntropyParams {
    entropyAddress: `0x${string}`;
}

/**
 * Reads the Pyth Entropy address for `network` from env, falling back to the
 * registry default. Throws a clear error (with a docs link) on missing values.
 */
export function resolveEntropyParams(
    network: NetworkSpec,
    env: NodeJS.ProcessEnv = process.env
): ResolvedEntropyParams {
    const p = network.envPrefix;

    const entropyAddress = (env[`${p}_ENTROPY_ADDRESS`] ??
        network.defaultEntropyAddress) as `0x${string}` | undefined;

    if (!entropyAddress) {
        throw new Error(
            `Missing Pyth Entropy address for network "${network.name}". ` +
            `Set ${p}_ENTROPY_ADDRESS in contracts/ethereum/.env, or add a ` +
            `defaultEntropyAddress to this network in scripts/networks.ts.\n` +
            `Find the address at https://docs.pyth.network/entropy/contract-addresses`
        );
    }

    return { entropyAddress };
}

/**
 * The `ignition/deployments/` directory holding the stack to operate on.
 *
 * `chain-<id>` is only Ignition's *default* id. A chain that has been redeployed under an
 * explicit `--deployment-id` keeps the superseded stack in that default directory, so a
 * script that reads it upgrades a dead proxy, leaves the live one untouched, and reports
 * success either way. That is not hypothetical here: `chain-84532` still names the pre-2.0.0
 * Base Sepolia proxies.
 *
 * `scripts/prepare-subgraph.mjs` resolves the same way for the same reason.
 */
export function resolveDeploymentDir(
    network: NetworkSpec,
    argv: string[] = process.argv,
    env: NodeJS.ProcessEnv = process.env
): string {
    const flag = argv.find((a) => a.startsWith("--deployment-id="))?.split("=")[1]?.trim();
    return flag || env.IGNITION_DEPLOYMENT_ID?.trim() || `chain-${network.chainId}`;
}

/**
 * The deployment directory named explicitly by `--deployment-id` or IGNITION_DEPLOYMENT_ID,
 * with no fallback. Scripts that change contracts use this, because the default directory
 * may hold a superseded stack (see resolveDeploymentDir) and acting on it succeeds silently.
 */
export function requireDeploymentDir(
    argv: string[] = process.argv,
    env: NodeJS.ProcessEnv = process.env
): string {
    const flag = argv.find((a) => a.startsWith("--deployment-id="))?.split("=")[1]?.trim();
    const dir = flag || env.IGNITION_DEPLOYMENT_ID?.trim();
    if (!dir) {
        throw new Error(
            "Name the deployment to act on with --deployment-id=<name> (or IGNITION_DEPLOYMENT_ID). " +
            "The default chain-<id> directory may hold a superseded stack."
        );
    }
    return dir;
}

/** Per-network deployment settings read from env for deploy.ts. */
export interface ResolvedDeploymentParams {
    petBaseUri: string;
    itemUri: string;
    batchPublisher?: string;
    itemWallet?: string;
    catalogManager?: string;
    metadataUpdater?: string;
}

/**
 * Reads the metadata URIs (required) and the operator wallets (optional) for `network`.
 * Throws a clear error when a required value is missing.
 */
export function resolveDeploymentParams(
    network: NetworkSpec,
    env: NodeJS.ProcessEnv = process.env
): ResolvedDeploymentParams {
    const p = network.envPrefix;
    const petBaseUri = env[`${p}_PET_BASE_URI`]?.trim();
    const itemUri = env[`${p}_ITEM_URI`]?.trim();
    const missing = [
        ...(petBaseUri ? [] : [`${p}_PET_BASE_URI`]),
        ...(itemUri ? [] : [`${p}_ITEM_URI`]),
    ];
    if (missing.length) {
        throw new Error(
            `Missing ${missing.join(" and ")} in contracts/ethereum/.env. A network must not come up ` +
            `with its metadata pointing at the contracts' placeholder host.`
        );
    }
    const optional = (key: string) => env[`${p}_${key}`]?.trim() || undefined;
    return {
        petBaseUri: petBaseUri!,
        itemUri: itemUri!,
        batchPublisher: optional("BATCH_PUBLISHER"),
        itemWallet: optional("ITEM_WALLET"),
        catalogManager: optional("CATALOG_MANAGER"),
        metadataUpdater: optional("METADATA_UPDATER"),
    };
}

/**
 * Resolves the RPC URL for `network` from env. Falls back to legacy `SEPOLIA_URL`
 * for Sepolia so existing .env files keep working.
 */
export function resolveRpcUrl(
    network: NetworkSpec,
    env: NodeJS.ProcessEnv = process.env
): string | undefined {
    const v = env[`${network.envPrefix}_RPC_URL`];
    if (v) return v;
    if (network.name === "sepolia" && env.SEPOLIA_URL) return env.SEPOLIA_URL;
    return undefined;
}
