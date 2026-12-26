import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../contexts/ApiClientContext';
import { useAuth } from '../../contexts/AuthContext';
import type { PetChain } from '../../types/pet';
import { servedSpeciesId } from '../../utils/pets/servedSpeciesId';

/**
 * Species ids for pets the client holds only by id, read from the roster.
 *
 * A battle snapshot freezes each fighter's skill (speciesId % 8) but not its species, and a
 * 3.0 pet's animal is its species id (body speciesId % 8, animal speciesId >> 3), so a team
 * fight drawn from the snapshot alone shows every pet as the first animal of its body. The
 * roster has the species; this asks for it, a handful of ids in one request.
 */
const idPattern = /^[0-9]+$/;

export function petSpeciesQuery(petIds: readonly string[]): string {
    const fields = petIds.map((id, i) => `p${i}: pet(chain: $chain, id: "${id}") { id speciesId }`).join('\n');
    return `query PetSpecies($chain: String!) {\n${fields}\n}`;
}

export const usePetSpecies = (chain: PetChain | null, petIds: readonly string[]): ReadonlyMap<string, number> => {
    const apiClient = useApiClient();
    const { isAuthenticated } = useAuth();
    const baseURL = apiClient.defaults.baseURL ?? '';
    // Decimal ids only, since they are written into the query text, and sorted for a stable key.
    const ids = useMemo(() => [...new Set(petIds.filter((id) => idPattern.test(id)))].sort(), [petIds]);

    const query = useQuery({
        queryKey: ['petSpecies', baseURL, chain, ids],
        // `/graphql` needs a session; signed out the pets stay without a species, which their
        // pictures handle (`hasKnownSpecies`) rather than guessing an animal.
        enabled: chain != null && isAuthenticated && ids.length > 0,
        staleTime: 10 * 60_000,
        queryFn: async () => {
            const { data } = await apiClient.post<{ data?: Record<string, { id: string; speciesId: number } | null> }>('/graphql', {
                query: petSpeciesQuery(ids),
                variables: { chain },
            });
            // Read as each chain's own mapper reads it: a Solana 0 is no species, and is left out.
            return Object.values(data.data ?? {}).flatMap((row) => {
                const speciesId = row && chain ? servedSpeciesId(chain, row.speciesId) : undefined;
                return row && speciesId !== undefined ? [[row.id, speciesId] as const] : [];
            });
        },
    });

    return useMemo(() => new Map(query.data ?? []), [query.data]);
};
