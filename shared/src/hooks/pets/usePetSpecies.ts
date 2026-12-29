import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../contexts/ApiClientContext';
import type { PetChain } from '../../types/pet';
import { servedSpeciesId } from '../../utils/pets/servedSpeciesId';

/**
 * Species ids for pets the client holds only by id, read from the roster.
 *
 * A battle snapshot freezes each fighter's skill (speciesId % 8) but not its species, and a
 * 3.0 pet's animal is its species id (body speciesId % 8, animal speciesId >> 3), so a team
 * fight drawn from the snapshot alone shows every pet as the first animal of its body. The
 * roster has the species; this asks for it, a handful of ids in one request.
 *
 * From the backend's public species read (`/api/pets/:chain/species`), which needs no session:
 * the Ledger is read signed out, and through `/graphql`, which needs one, every stone showed
 * the pet's NFT picture rather than its face.
 */
const idPattern = /^[0-9]+$/;

export const usePetSpecies = (chain: PetChain | null, petIds: readonly string[]): ReadonlyMap<string, number> => {
    const apiClient = useApiClient();
    const baseURL = apiClient.defaults.baseURL ?? '';
    // Decimal ids only, and sorted for a stable key.
    const ids = useMemo(() => [...new Set(petIds.filter((id) => idPattern.test(id)))].sort(), [petIds]);

    const query = useQuery({
        queryKey: ['petSpecies', baseURL, chain, ids],
        enabled: chain != null && ids.length > 0,
        staleTime: 10 * 60_000,
        queryFn: async () => {
            const { data } = await apiClient.get<{ species: Record<string, number> }>(
                `/api/pets/${chain}/species`,
                { params: { ids: ids.join(',') } },
            );
            // Read as each chain's own mapper reads it: a Solana 0 is no species, and is left out.
            return Object.entries(data.species ?? {}).flatMap(([id, raw]) => {
                const speciesId = chain ? servedSpeciesId(chain, raw) : undefined;
                return speciesId !== undefined ? [[id, speciesId] as const] : [];
            });
        },
    });

    return useMemo(() => new Map(query.data ?? []), [query.data]);
};
