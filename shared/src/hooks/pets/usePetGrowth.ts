import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import type { GeneSet } from '@cryptopets/protocol';
import { useApiClient } from '../../contexts/ApiClientContext';
import { useAuth } from '../../contexts/AuthContext';
import type { Pet, PetChain } from '../../types/pet';
import { petGrowth, type GrowthRow, type PetGrowth } from '../../utils/pets/growth';
import { battleProgressQueryPrefix } from '../battle/useBattleProgress';

/**
 * One 3.0 pet's growth: trained genes, unspent points, Bond and current tier (Attributes
 * 2.0), and the spending of its gene points.
 *
 * Read from the backend's `battleProgress`, which carries these for a pet with a progress
 * row. A pet without one (never fought, never spent) is worked out from its DNA and level
 * with the same rules, so a new pet still shows its points. EVM only: Solana DNA predates the
 * six-stat layout, so its pets return null.
 *
 * Keyed under the battle progress prefix, so every mutation that already invalidates
 * progression (a battle, a tonic, a training) refreshes this too.
 */

const GROWTH_QUERY = `
    query PetGrowth($chain: String!, $petIds: [String!]!) {
        battleProgress(chain: $chain, petIds: $petIds) {
            id trainedGenes { hp atk def int mdef spd } unspentGenePoints bond tier
        }
    }
`;

interface GrowthDto extends GrowthRow {
    id: string;
}

interface GraphQLResponse {
    data?: { battleProgress: GrowthDto[] };
    errors?: { message: string }[];
}

export function petGrowthQueryKey(baseURL: string, chain: PetChain | null, petId: string | null): unknown[] {
    return [...battleProgressQueryPrefix(baseURL, chain), 'growth', petId];
}

export interface UsePetGrowthResult {
    /** Null for a Solana pet or no pet. Before the read lands, the DNA's own reading. */
    growth: PetGrowth | null;
    isLoading: boolean;
}

export const usePetGrowth = (pet: Pick<Pet, 'id' | 'chain' | 'dna' | 'level' | 'rarity'> | null): UsePetGrowthResult => {
    const apiClient = useApiClient();
    const { isAuthenticated } = useAuth();
    const baseURL = apiClient.defaults.baseURL ?? '';
    const isEvm = pet?.chain === 'evm';

    const query = useQuery({
        queryKey: petGrowthQueryKey(baseURL, pet?.chain ?? null, pet?.id ?? null),
        enabled: isEvm && isAuthenticated,
        queryFn: async (): Promise<GrowthRow | null> => {
            const { data } = await apiClient.post<GraphQLResponse>('/graphql', {
                query: GROWTH_QUERY,
                variables: { chain: pet!.chain, petIds: [pet!.id] },
            });
            if (data.errors?.length) throw new Error(data.errors.map((e) => e.message).join('; '));
            return data.data?.battleProgress?.[0] ?? null;
        },
    });

    if (!pet || !isEvm) return { growth: null, isLoading: false };
    return { growth: petGrowth(pet, query.data), isLoading: query.isLoading };
};

export interface AllocateGenesArgs {
    chain: PetChain;
    petId: string;
    points: GeneSet;
}

export interface UseAllocateGenesResult {
    allocate(args: AllocateGenesArgs): Promise<void>;
    isPending: boolean;
    error: Error | null;
    reset(): void;
}

/**
 * Spends gene points (`POST /api/progression/allocate`). Permanent: the backend keeps no way
 * to take points back. The session's wallet must own the pet, which the backend checks.
 * A refusal arrives as the backend's own sentence rather than a status code.
 */
export const useAllocateGenes = (): UseAllocateGenesResult => {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    const baseURL = apiClient.defaults.baseURL ?? '';

    const mutation = useMutation({
        mutationFn: async (args: AllocateGenesArgs) => {
            try {
                await apiClient.post('/api/progression/allocate', args);
            } catch (err) {
                const message = isAxiosError(err) ? (err.response?.data as { error?: string } | undefined)?.error : undefined;
                throw message ? new Error(message) : err;
            }
        },
        onSuccess: (_result, args) => {
            void queryClient.invalidateQueries({ queryKey: battleProgressQueryPrefix(baseURL, args.chain) });
        },
    });

    return {
        allocate: mutation.mutateAsync,
        isPending: mutation.isPending,
        error: mutation.error as Error | null,
        reset: mutation.reset,
    };
};
