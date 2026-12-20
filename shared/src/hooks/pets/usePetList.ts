import { useChainAdapter } from '../adapters/useChainAdapter';
import { useActiveChain } from '../session/useActiveChain';
import { useBattleProgress } from '../battle/useBattleProgress';
import type { OwnPet } from '../../utils/pets/actions';

export interface PetListResult {
    /** Each carries `chainLevel` beside the merged `level` once progression is merged in. */
    pets: OwnPet[];
    isLoading: boolean;
    /** Whether the levels shown are final rather than the chain's frozen ones; see {@link useBattleProgress}. */
    progressSettled: boolean;
    error: Error | null;
    refetch: () => void;
}

/**
 * The player's own pets, as the UI should show them.
 *
 * The adapter returns chain truth. Battles stopped settling on chain (§L Phase 6), so
 * level, XP and win/loss come from the backend's progression record instead — see
 * {@link useBattleProgress}. This is the single seam where the two are combined, so every
 * surface listing a player's pets shows the same numbers as the opponent list, which the
 * backend already merges server-side.
 */
export const usePetList = (): PetListResult => {
    const { pets } = useChainAdapter();
    const chain = useActiveChain();
    const progress = useBattleProgress(chain.kind === 'none' ? null : chain.kind, pets.data);

    return {
        pets: progress.pets,
        isLoading: pets.isLoading,
        progressSettled: progress.settled,
        error: pets.error,
        refetch: pets.refetch,
    };
};
