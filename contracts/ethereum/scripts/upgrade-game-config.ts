#!/usr/bin/env tsx
/**
 * Migrate to a new GameConfig (e.g. after adding or removing a tunable) without losing any
 * prior on-chain tuning, and without changing GameLogicProxy/PetCoreProxy addresses.
 *
 * GameConfig is NOT behind a proxy (see its own doc comment), so adding a field means
 * deploying a fresh instance, which resets every tunable back to its Solidity default. This
 * script avoids silently discarding live tuning by reading every current value off the OLD
 * GameConfig first and replaying it onto the NEW one through its setters, before pointing
 * GameLogicProxy and PetCoreProxy at it with their setGameConfig setters.
 *
 * The old GameConfig is the one GameLogicProxy actually reads (`gameConfig()`), not the
 * address in the deployment record, which goes stale after the first migration. PetCore must
 * agree, or the script stops: two proxies reading different configs is a state to repair by
 * hand, not one to replay from.
 *
 * Only fields the CURRENT GameConfig still declares are replayed. The artifact ABI is used
 * to read the old instance as well as write the new one, so a field dropped from source is
 * simply not read. A field the old instance predates keeps the new instance's default, and
 * that is the only read failure tolerated: the call must revert with no data at all, which is
 * what a missing function does. Any other failure, such as a network error, stops the script
 * before anything is repointed, because replaying a partial set would reset live tuning.
 *
 * Usage:
 *   pnpm --prefix contracts/ethereum exec tsx scripts/upgrade-game-config.ts \
 *       --network=base-sepolia --deployment-id=<name>
 */
import {
    isMissingFunction,
    loadArtifact,
    openStack,
    recorded,
    send,
} from './upgrade-common.js';

const gameConfigArtifact = loadArtifact('GameConfig');
const gameLogicArtifact = loadArtifact('GameLogic');
const petCoreArtifact = loadArtifact('PetCore');

const stack = openStack('tsx scripts/upgrade-game-config.ts --network=<name> --deployment-id=<name>');
const { publicClient, wallet } = stack;
const gameLogicProxy = recorded(stack, 'GameLogicProxy');
const petCoreProxy = recorded(stack, 'PetCoreProxy');

async function read<T>(address: `0x${string}`, abi: unknown[], functionName: string): Promise<T> {
    return publicClient.readContract({ address, abi, functionName, args: [] } as never) as Promise<T>;
}

async function readIfPresent<T>(address: `0x${string}`, functionName: string): Promise<T | undefined> {
    try {
        return await read<T>(address, gameConfigArtifact.abi, functionName);
    } catch (e) {
        if (!isMissingFunction(e)) throw e;
        console.log(`  - ${functionName}: not on the old GameConfig, keeping the new default`);
        return undefined;
    }
}

async function main() {
    const oldConfig = await read<`0x${string}`>(gameLogicProxy, gameLogicArtifact.abi, 'gameConfig');
    const petCoreConfig = await read<`0x${string}`>(petCoreProxy, petCoreArtifact.abi, 'gameConfig');
    if (oldConfig.toLowerCase() !== petCoreConfig.toLowerCase()) {
        throw new Error(
            `GameLogicProxy reads GameConfig ${oldConfig} but PetCoreProxy reads ${petCoreConfig}. ` +
            `Repoint one of them by hand before migrating.`
        );
    }
    const recordedConfig = stack.addresses['CryptoPetsV2Live#GameConfig'];
    if (recordedConfig && recordedConfig.toLowerCase() !== oldConfig.toLowerCase()) {
        console.log(`Note: the deployment record names ${recordedConfig}; the proxies read ${oldConfig}, which is used.`);
    }

    // Read everything first, so a failure stops the script before any transaction.
    console.log(`Reading tunables from the live GameConfig (${oldConfig})...`);
    const singleFieldSetters: [string, string][] = [
        ['breedFee', 'setBreedFee'],
        ['baseMintFee', 'setBaseMintFee'],
        ['breedCooldownBase', 'setBreedCooldownBase'],
        ['newbornCooldown', 'setNewbornCooldown'],
        ['generationCap', 'setGenerationCap'],
        ['trainFee', 'setTrainFee'],
        ['trainCooldown', 'setTrainCooldown'],
        ['trainXp', 'setTrainXp'],
        ['maxLevel', 'setMaxLevel'],
        ['studFee', 'setStudFee'],
        ['marriageCooldown', 'setMarriageCooldown'],
        ['proposalTTL', 'setProposalTTL'],
        ['tankHpMult', 'setTankHpMult'],
        ['shellDefMult', 'setShellDefMult'],
        ['swiftCritBonus', 'setSwiftCritBonus'],
        ['cunningCritCap', 'setCunningCritCap'],
        ['furyDmgMult', 'setFuryDmgMult'],
        ['furyHpThreshold', 'setFuryHpThreshold'],
        ['sageMdefMult', 'setSageMdefMult'],
        ['bloodlustBps', 'setBloodlustBps'],
        ['speciesRoster', 'setSpeciesRoster'],
        ['shopTonicDailyLimit', 'setShopTonicDailyLimit'],
        ['starterPackFee', 'setStarterPackFee'],
    ];
    const replay: [string, unknown[]][] = [];
    for (const [getter, setter] of singleFieldSetters) {
        const value = await readIfPresent<bigint | number>(oldConfig, getter);
        if (value !== undefined) replay.push([setter, [value]]);
    }
    const cuts = await readIfPresent<readonly number[]>(oldConfig, 'tierCuts');
    if (cuts !== undefined) replay.push(['setTierCuts', [cuts]]);

    console.log(`\nDeploying a fresh GameConfig as ${wallet.account.address}...`);
    const hash = await wallet.deployContract({
        abi: gameConfigArtifact.abi,
        bytecode: gameConfigArtifact.bytecode,
        args: [wallet.account.address],
    } as never);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const newConfig = receipt.contractAddress;
    if (!newConfig) throw new Error(`Deploy succeeded but the receipt has no contractAddress (tx ${hash})`);
    console.log(`- new GameConfig: ${newConfig}`);

    console.log(`\nReplaying ${replay.length} tunables onto the new GameConfig...`);
    for (const [setter, args] of replay) {
        await send(stack, newConfig, gameConfigArtifact.abi, setter, args);
    }

    console.log(`\nRepointing both proxies at the new GameConfig...`);
    await send(stack, gameLogicProxy, gameLogicArtifact.abi, 'setGameConfig', [newConfig]);
    await send(stack, petCoreProxy, petCoreArtifact.abi, 'setGameConfig', [newConfig]);

    console.log(
        `\nDone. GameLogicProxy (${gameLogicProxy}) and PetCoreProxy (${petCoreProxy}) both now ` +
        `point at GameConfig ${newConfig}. If the new GameConfig is owned by the deployer key, start ` +
        `its handover to the Safe (scripts/handover-ownership.ts reads the live address too). Update ` +
        `ignition/deployments/${stack.deploymentDir}/deployed_addresses.json's ` +
        `"CryptoPetsV2Live#GameConfig" entry to match; nothing reads it at runtime.`,
    );
}

try {
    await main();
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
}
