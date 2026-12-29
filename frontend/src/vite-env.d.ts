/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_DYNAMIC_ENVIRONMENT_ID: string;
    readonly VITE_SOLANA_LOCAL_RPC_URL?: string;
    /** Override the devnet RPC endpoint (e.g. a dedicated Helius/QuickNode URL). Falls back to the public clusterApiUrl('devnet') when unset. */
    readonly VITE_SOLANA_DEVNET_RPC_URL?: string;
    readonly VITE_API_URL?: string;
    /** The art service drawing pets and items (services/image-generator). Unset, pets keep their emoji. */
    readonly VITE_IMAGE_SERVICE_URL?: string;
    /** Chain id the deployed v2 contracts live on. Defaults to Base Sepolia (84532). */
    readonly VITE_EVM_CHAIN_ID?: string;
    /** v2 PetCore UUPS proxy address (ERC-721 storage, mint, level/XP, marriage). */
    readonly VITE_PETCORE_ADDRESS?: string;
    /** v2 GameLogic UUPS proxy address (async breed/mint + entropy). */
    readonly VITE_GAMELOGIC_ADDRESS?: string;
    /** v2 GameConfig address (tunable fees / cooldowns / XP-curve / skill params). */
    readonly VITE_GAMECONFIG_ADDRESS?: string;
    /** ItemCore address (ERC-1155 inventory, roadmap §4). Unset until a deployment has one. */
    readonly VITE_ITEMCORE_ADDRESS?: string;
    /** ItemShop address (catalog items sold for ETH). Unset leaves the Sky Market's stall closed. */
    readonly VITE_ITEMSHOP_ADDRESS?: string;
    /** Target cluster for CryptoPets / wallet flows (e.g. `devnet`, `mainnet-beta`, `localnet`). */
    readonly VITE_SOLANA_CLUSTER?: string;
    /** Deployed CryptoPets program id (public key). */
    readonly VITE_CRYPTOPETS_PROGRAM_ID?: string;
    /** On-chain IDL account address (public key), used to fetch the program IDL. */
    readonly VITE_CRYPTOPETS_IDL_ADDRESS?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
