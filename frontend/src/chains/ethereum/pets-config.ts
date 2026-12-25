import type { PetsEvmConfig } from '@shared/core';
import { evmContracts } from '@chains/ethereum/contracts';

const evmChainId = import.meta.env.VITE_EVM_CHAIN_ID
    ? Number(import.meta.env.VITE_EVM_CHAIN_ID)
    : undefined;

/** v2 EVM contract config for `PetsConfigProvider` from `@shared/core`. */
export const petsContractParams: PetsEvmConfig = {
    petCore: evmContracts.petCore,
    gameLogic: evmContracts.gameLogic,
    gameConfig: evmContracts.gameConfig,
    // Undefined unless VITE_ITEMCORE_ADDRESS is set: no deployment to fall back to yet, so
    // equipping stays unavailable rather than pointing at a wrong address.
    itemCore: evmContracts.itemCore,
    // Undefined unless VITE_ITEMSHOP_ADDRESS is set, which leaves the shop's stall closed.
    itemShop: evmContracts.itemShop,
    enabled: true,
    chainId: evmChainId,
};
