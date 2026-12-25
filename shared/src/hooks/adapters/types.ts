import type { Pet } from '../../types/pet';

export type TxPhase =
    | 'idle'
    | 'awaiting-wallet'
    | 'confirming'
    | 'awaiting-vrf'
    | 'success'
    | 'error';

export interface TxLifecycle {
    phase: TxPhase;
    hash?: string;
    error: Error | null;
    reset(): void;
}

export interface AdapterMutation<TArgs, TResult = void> {
    mutateAsync(args: TArgs): Promise<TResult>;
    lifecycle: TxLifecycle;
    isPending: boolean;
}

export interface ChainCapabilities {
    chainLabel: string;
    address: {
        label: string;
        placeholder: string;
        isValid(value: string): boolean;
    };
    /** Minimum pet level before rename is allowed. */
    renameMinLevel: number;
    randomness: {
        /** null when no chain is active (disconnected). */
        provider: 'chainlink' | 'switchboard' | null;
        /**
         * Which flows still draw randomness from the chain. Battles never do: they are
         * seeded from a committed drand round by the backend (§E), on either chain.
         */
        appliesTo: 'breed'[];
    };
    explorerTxUrl(hash: string): string | null;
    parseError(error: unknown, fallback: string): { message: string; isUserRejection: boolean; isContractError: boolean };
}

export interface ChainAdapter {
    kind: 'evm' | 'solana' | 'none';
    address: string | null;
    isConnected: boolean;
    capabilities: ChainCapabilities;

    pets: {
        data: Pet[];
        isLoading: boolean;
        error: Error | null;
        refetch(): void;
    };

    // petId is always string; adapters convert to bigint/number internally.
    // DNA/rarity are derived from VRF randomness at settle time on both chains,
    // so mint takes only a name.
    createPet:   AdapterMutation<{ name: string }>;
    /** Train: pay a fee for flat XP, once per cooldown. Flat on EVM, level-scaled on Solana. */
    trainPet:    AdapterMutation<{ petId: string }>;
    renamePet:   AdapterMutation<{ petId: string; name: string }>;
    transferPet: AdapterMutation<{ petId: string; to: string }>;
    // crossOwner adds the spouse pet's stud fee (EVM married cross-owner breeding); ignored on Solana.
    breedPets:   AdapterMutation<{ parentId1: string; parentId2: string; name: string; crossOwner?: boolean }>;
}
