import { createPublicClient, defineChain, http, type Address } from 'viem';

import { env } from '@config/env';
import { servedDeploymentId } from '@features/battle/ledger';
import { servedChainIdForFamily } from '@repositories/battleProgress.overlay';

import { setCreditedChain } from './coverage';
import { applyPendingCredits, ingestTrainedLogs, type TrainedLogSource } from './credit';

/**
 * Starts crediting on-chain training to the backend battle level (see credit.ts).
 *
 * Off unless TRAINING_CREDIT_ENABLED=true, like the keeper, so a deployment without the
 * keeper's chain settings is unaffected. It reads only, so it needs no wallet.
 */

const TRAINED_EVENT_ABI = [
    {
        type: 'event',
        name: 'Trained',
        inputs: [
            { name: 'petId', type: 'uint256', indexed: true },
            { name: 'xpGained', type: 'uint32', indexed: false },
            { name: 'newXp', type: 'uint32', indexed: false },
            { name: 'newLevel', type: 'uint32', indexed: false },
        ],
    },
] as const;

let timer: ReturnType<typeof setInterval> | null = null;

export function startTrainingCredit(): void {
    if (!env.trainingCredit.enabled) {
        console.log('[training-credit] TRAINING_CREDIT_ENABLED not set; training credit disabled');
        return;
    }
    const { rpcUrl, chainId, gameLogicAddress, backfillBlocks } = env.settleKeeper;
    if (!rpcUrl || !chainId || !gameLogicAddress) {
        console.error(
            '[training-credit] TRAINING_CREDIT_ENABLED=true but KEEPER_RPC_URL / KEEPER_CHAIN_ID / ' +
                'KEEPER_GAME_LOGIC_ADDRESS are not all set; training credit disabled',
        );
        return;
    }

    // Credits are keyed by the battle chain, so the chain this reads has to be the one
    // battles are served on, or XP would land on a progress row nobody reads.
    const battleChainId = servedChainIdForFamily('evm');
    if (battleChainId !== `eip155:${chainId}`) {
        console.error(
            `[training-credit] KEEPER_CHAIN_ID ${chainId} is not the EVM chain battles are served on ` +
                `(${battleChainId ?? 'none'}); training credit disabled`,
        );
        return;
    }

    const chain = defineChain({
        id: chainId,
        name: `chain-${chainId}`,
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrls: { default: { http: [rpcUrl] } },
    });
    const client = createPublicClient({ chain, transport: http(rpcUrl) });

    const source: TrainedLogSource = {
        latestBlock: () => client.getBlockNumber(),
        trainedLogs: async (fromBlock, toBlock) => {
            const logs = await client.getContractEvents({
                address: gameLogicAddress as Address,
                abi: TRAINED_EVENT_ABI,
                eventName: 'Trained',
                fromBlock,
                toBlock,
            });
            return logs.map((log) => ({
                txHash: log.transactionHash,
                logIndex: log.logIndex,
                blockNumber: log.blockNumber,
                petId: log.args.petId ?? 0n,
                xpGained: Number(log.args.xpGained ?? 0),
                newLevel: Number(log.args.newLevel ?? 0),
                newXp: Number(log.args.newXp ?? 0),
            }));
        },
    };

    const scope = { chainId: battleChainId, deploymentId: servedDeploymentId() };
    // Named by contract as well as chain, so pointing at a new GameLogic starts a new cursor
    // rather than resuming the old contract's block height.
    const cursorName = `trained:${battleChainId}:${gameLogicAddress.toLowerCase()}`;

    let startBlock: bigint | null = env.trainingCredit.startBlock ?? null;
    let inFlight = false;
    const tick = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
            if (startBlock === null) {
                const latest = await client.getBlockNumber();
                startBlock = latest > backfillBlocks ? latest - backfillBlocks : 0n;
            }
            const inserted = await ingestTrainedLogs(source, scope, cursorName, startBlock);
            const tally = await applyPendingCredits(scope);
            if (inserted > 0 || tally.applied > 0 || tally.chain > 0) {
                console.log(
                    `[training-credit] read ${inserted} new trainings; applied ${tally.applied}, ` +
                        `left to chain level ${tally.chain}, waiting on a battle ${tally.pending}`,
                );
            }
        } catch (error) {
            console.error(`[training-credit] pass failed: ${(error as Error).message}`);
        } finally {
            inFlight = false;
        }
    };

    console.log(`[training-credit] crediting GameLogic ${gameLogicAddress} trainings on ${battleChainId}`);
    // From here on the credit is the one road training takes to this chain's battle level, so
    // rows are seeded from the chain's level and XP and nothing else raises them (coverage.ts).
    setCreditedChain(battleChainId);
    void tick();
    timer = setInterval(() => void tick(), env.trainingCredit.pollIntervalMs);
}

export function stopTrainingCredit(): void {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
    setCreditedChain(null);
}
