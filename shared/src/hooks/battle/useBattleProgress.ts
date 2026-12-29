import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../contexts/ApiClientContext';
import { useAuth } from '../../contexts/AuthContext';
import type { Pet, PetChain } from '../../types/pet';
import type { OwnPet } from '../../utils/pets/actions';

const BATTLE_PROGRESS_QUERY = `
    query BattleProgress($chain: String!, $petIds: [String!]!) {
        battleProgress(chain: $chain, petIds: $petIds) {
            id level xp winCount lossCount readyAt
        }
    }
`;

interface ProgressDto {
    id: string;
    level: number;
    xp: number;
    winCount: number;
    lossCount: number;
    readyAt: number;
}

interface GraphQLResponse {
    data?: { battleProgress: ProgressDto[] };
    errors?: { message: string }[];
}

/**
 * Applies one pet's backend progression, if it has any.
 *
 * Exported for the merge test: the rule is small but it is the whole reason a player's
 * level stops being wrong, so it is pinned rather than left implicit in a `useMemo`.
 */
export const mergeBattleProgress = (pet: Pet, progress: ProgressDto | undefined): OwnPet => {
    if (!progress) {
        return pet;
    }
    return {
        ...pet,
        // The level the chain holds, kept beside the merged one: every paid action (level up,
        // train, rename) is priced and checked by the chain against this, not the battle level.
        chainLevel: pet.level,
        level: progress.level,
        xp: progress.xp,
        winCount: progress.winCount,
        lossCount: progress.lossCount,
        // Independent cooldowns with different owners: breeding writes the on-chain one,
        // battles write the backend one. The pet is ready only when neither holds it.
        readyAt: Math.max(pet.readyAt, progress.readyAt),
    };
};

/**
 * Merges backend battle progression into pets read straight from the chain.
 *
 * A player's own pet list comes from PetCore / the Solana program directly, and battles
 * stopped writing there when they moved off chain (§L Phase 6). Without this a player who
 * has won fifty backend battles still sees the level, XP and win/loss they minted with.
 *
 * The backend's own reads (opponents, pet detail, search) already merge this server-side;
 * this hook exists solely for the one surface that cannot, because the client — not the
 * backend — is the one holding the chain data.
 *
 * Degrades to unmerged chain values on any failure. That is the honest fallback: stale
 * progression is a worse number, an error is a missing pet list.
 */
/**
 * Every progression query for one chain, whatever set of pets it asked about.
 *
 * Exported for invalidation, and it has to be the prefix rather than a full key. Anything
 * that moves a pet's progression moves one pet, while the cached entries are keyed by the
 * *list* a screen asked for, and the mutation has no idea which lists exist. Matching on
 * the prefix catches all of them; an exact key would silently miss every one. Same shape
 * and same reason as `petEquipmentForPetsQueryPrefix`.
 */
export function battleProgressQueryPrefix(baseURL: string, chain: PetChain | null): unknown[] {
    return ['battleProgress', baseURL, chain];
}

export function battleProgressQueryKey(baseURL: string, chain: PetChain | null, petIds: string[]): unknown[] {
    return [...battleProgressQueryPrefix(baseURL, chain), petIds];
}

export interface BattleProgressResult {
    pets: OwnPet[];
    /**
     * True once the levels shown are final: progression has loaded, or there is nothing to
     * load. False while it is in flight, signed out, or failed, when the levels are the
     * chain's frozen ones and a real level is about to replace them.
     */
    settled: boolean;
    /** Re-reads the progress rows: a battle that just ended moved its pets' levels and cooldowns. */
    refetch: () => void;
}

export const useBattleProgress = (chain: PetChain | null, pets: Pet[]): BattleProgressResult => {
    const apiClient = useApiClient();
    const { isAuthenticated } = useAuth();
    const baseURL = apiClient.defaults.baseURL ?? '';

    // Sorted so the key is stable under pet-list reordering, which would otherwise refetch.
    const petIds = useMemo(() => pets.map((pet) => pet.id).sort(), [pets]);

    const query = useQuery({
        queryKey: battleProgressQueryKey(baseURL, chain, petIds),
        enabled: chain != null && isAuthenticated && petIds.length > 0,
        queryFn: async () => {
            const { data } = await apiClient.post<GraphQLResponse>('/graphql', {
                query: BATTLE_PROGRESS_QUERY,
                variables: { chain, petIds },
            });
            if (data.errors?.length) {
                throw new Error(data.errors.map((e) => e.message).join('; '));
            }
            return data.data?.battleProgress ?? [];
        },
    });

    const merged = useMemo(() => {
        if (!query.data?.length) {
            return pets;
        }
        const byPetId = new Map(query.data.map((row) => [row.id, row]));
        return pets.map((pet) => mergeBattleProgress(pet, byPetId.get(pet.id)));
    }, [pets, query.data]);

    const { refetch: refetchQuery } = query;
    // Nothing to re-read while it is disabled (signed out, no chain, no pets): refetching a
    // disabled query would run it anyway.
    const enabled = chain != null && isAuthenticated && petIds.length > 0;
    const refetch = useCallback(() => {
        if (enabled) void refetchQuery();
    }, [enabled, refetchQuery]);

    return { pets: merged, settled: chain == null || petIds.length === 0 || query.isSuccess, refetch };
};
