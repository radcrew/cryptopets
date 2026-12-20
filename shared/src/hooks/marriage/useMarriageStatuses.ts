import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useReadContracts } from 'wagmi';
import { useChainCapabilities } from '../session/useChainCapabilities';
import { usePetsConfig } from '../../contexts/PetsConfigContext';
import { useProgram } from '../chains/solana/useProgram';
import { marriageProposalPda } from '../../utils/solana/pdas';
import { getAccountClient } from '../../utils/solana/accountClient';
import type { Pet } from '../../types/pet';

/** One of the player's pets, as far as marriage goes. */
export interface PetMarriageStatus {
    /** The spouse's pet id, or null while single. */
    spouseId: string | null;
    /** Unix seconds until this pet may marry again; 0 when it may now. */
    cooldownUntil: number;
    /** True while this pet has a proposal out that has not expired. */
    proposing: boolean;
}

export interface MarriageStatuses {
    /** Only pets whose reads answered; a pet missing here is unknown, not single. */
    byPet: ReadonlyMap<string, PetMarriageStatus>;
    isLoading: boolean;
    /** Set when any read failed, so a screen can say its list is incomplete. */
    error: Error | null;
    refetch(): void;
}

const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
const READS_PER_PET = 3;

/**
 * Query key prefix for the Solana proposal reads, exported so a marriage write can refresh
 * them. The EVM reads sit under wagmi's own `readContracts` key.
 */
export const MARRIAGE_STATUSES_QUERY_PREFIX = ['cryptopets', 'marriage-statuses'] as const;

const useEvmStatuses = (pets: Pet[], enabled: boolean): MarriageStatuses => {
    const { evm } = usePetsConfig();
    const petCore = evm?.petCore.address as `0x${string}` | undefined;
    const abi = useMemo(() => evm?.petCore.abi ?? [], [evm?.petCore.abi]);
    const chainId = evm?.chainId;

    const contracts = useMemo(
        () =>
            pets.flatMap((pet) =>
                (['marriageOf', 'marriageProposal', 'marriageCooldownUntil'] as const).map((functionName) => ({
                    address: petCore!,
                    abi,
                    functionName,
                    args: [BigInt(pet.id)] as const,
                    chainId,
                })),
            ),
        [pets, petCore, abi, chainId],
    );

    const { data, isLoading, error, refetch } = useReadContracts({
        contracts,
        allowFailure: true,
        query: { enabled: enabled && Boolean(petCore) && contracts.length > 0, staleTime: 15_000 },
    });

    return useMemo<MarriageStatuses>(() => {
        const byPet = new Map<string, PetMarriageStatus>();
        let failed = 0;
        const nowSec = Math.floor(Date.now() / 1000);
        pets.forEach((pet, i) => {
            const [marriage, proposal, cooldown] = (data ?? []).slice(i * READS_PER_PET, (i + 1) * READS_PER_PET);
            if (!marriage || !proposal || !cooldown) return;
            if (marriage.status !== 'success' || proposal.status !== 'success' || cooldown.status !== 'success') {
                failed += 1;
                return;
            }
            const [spouse] = marriage.result as readonly [bigint, string];
            const [, proposer, expiry] = proposal.result as readonly [bigint, string, bigint];
            byPet.set(pet.id, {
                spouseId: spouse && spouse !== 0n ? spouse.toString() : null,
                cooldownUntil: Number(cooldown.result as bigint),
                proposing: Boolean(proposer) && proposer !== ZERO_ADDR && Number(expiry) > nowSec,
            });
        });
        return {
            byPet,
            isLoading: enabled && isLoading,
            error: (error as Error | null) ?? (failed > 0 ? new Error(`Could not read the marriages of ${failed} pets`) : null),
            refetch: () => void refetch(),
        };
    }, [pets, data, isLoading, error, refetch, enabled]);
};

const useSolanaStatuses = (pets: Pet[], enabled: boolean): MarriageStatuses => {
    const { programId, program, isReady } = useProgram();

    // A pet's spouse and cooldown live on its own account, read with the pet list; only its
    // proposal is a separate account, one per proposing pet.
    const query = useQuery({
        queryKey: [...MARRIAGE_STATUSES_QUERY_PREFIX, programId?.toBase58() ?? 'none', pets.map((p) => p.id).join(',')],
        enabled: enabled && isReady && Boolean(program && programId) && pets.length > 0,
        queryFn: async () => {
            const client = getAccountClient(program!, 'marriageProposal');
            const nowSec = Math.floor(Date.now() / 1000);
            const live = await Promise.all(
                pets.map(async (pet) => {
                    const [pda] = marriageProposalPda(programId!, parseInt(pet.id, 10));
                    const account = (await client.fetchNullable(pda)) as { expiry: number } | null;
                    return [pet.id, account != null && Number(account.expiry) > nowSec] as const;
                }),
            );
            return new Map(live);
        },
        staleTime: 15_000,
    });

    return useMemo<MarriageStatuses>(() => {
        const byPet = new Map<string, PetMarriageStatus>();
        for (const pet of pets) {
            byPet.set(pet.id, {
                spouseId: pet.spouseId ? String(pet.spouseId) : null,
                cooldownUntil: pet.marriageCooldownUntil ?? 0,
                proposing: query.data?.get(pet.id) ?? false,
            });
        }
        return {
            byPet,
            isLoading: enabled && query.isLoading,
            error: query.error as Error | null,
            refetch: () => void query.refetch(),
        };
    }, [pets, query, enabled]);
};

/**
 * Where each of the player's pets stands on marriage: its spouse, its cooldown after a
 * divorce, and whether it has a proposal out. Read for the whole list at once, so a screen can
 * offer only the pets an action would not revert for, and can tell "not married" from "not
 * read yet" or "could not be read".
 *
 * EVM reads PetCore's `marriageOf`, `marriageProposal` and `marriageCooldownUntil` in one
 * multicall. Solana has the spouse and the cooldown on the pet's own account and reads each
 * pet's proposal account.
 */
export const useMarriageStatuses = (pets: Pet[]): MarriageStatuses => {
    const { kind } = useChainCapabilities();
    const evm = useEvmStatuses(pets, kind === 'evm');
    const solana = useSolanaStatuses(pets, kind === 'solana');
    return kind === 'solana' ? solana : evm;
};
