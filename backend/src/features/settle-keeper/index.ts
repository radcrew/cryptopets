import { env } from '@config/env';
import { startKeeper, type SettleKeeperHandle } from './keeper';

/**
 * Settles GameLogic breed, starter mint and starter pack requests from a
 * backend-held wallet the moment Pyth Entropy reveals, so the player never has to
 * send the second (settle) transaction themselves. Battles no longer take this path
 * at all (docs/battle-protocol.md §L Phase 6).
 *
 * Off unless KEEPER_ENABLED=true: the feature simply doesn't start rather than failing,
 * so local dev / CI without a configured keeper wallet is unaffected.
 */

let handle: SettleKeeperHandle | null = null;

export function startSettleKeeper(): void {
    if (!env.settleKeeper.enabled) {
        console.log('[settle-keeper] KEEPER_ENABLED not set; keeper disabled');
        return;
    }

    const { rpcUrl, privateKey, chainId, gameLogicAddress, backfillBlocks, mockReveal } = env.settleKeeper;
    if (!rpcUrl || !privateKey || !chainId || !gameLogicAddress) {
        console.error(
            '[settle-keeper] KEEPER_ENABLED=true but KEEPER_RPC_URL / KEEPER_PRIVATE_KEY / ' +
                'KEEPER_CHAIN_ID / KEEPER_GAME_LOGIC_ADDRESS are not all set; keeper disabled',
        );
        return;
    }
    startKeeper({ rpcUrl, privateKey, chainId, gameLogicAddress, backfillBlocks, mockReveal })
        .then((h) => { handle = h; })
        .catch((err) => console.error(`[settle-keeper] failed to start: ${(err as Error).message}`));
}

export function stopSettleKeeper(): void {
    handle?.stop();
    handle = null;
}
