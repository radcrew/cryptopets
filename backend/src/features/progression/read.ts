import type { GeneSet } from '@cryptopets/protocol';
import { findBattleProgress } from '@repositories/battleProgress.overlay';
import type { Chain } from '@typings/chain';

import { findGrowth } from './growth';

/** A pet's progress as clients read it: the battle record merged with its trained genes, Bond and tier. */
export interface ProgressView {
    id: string;
    level: number;
    xp: number;
    winCount: number;
    lossCount: number;
    readyAt: number;
    trainedGenes: GeneSet | null;
    unspentGenePoints: number | null;
    bond: number | null;
    tier: number | null;
}

/**
 * Pets' progress, for those that have a progress row. One reading for GraphQL's
 * `battleProgress` and the public `GET /api/progression/:chain/:petId`, so the two cannot
 * drift apart.
 */
export async function readProgress(chain: Chain, petIds: string[]): Promise<ProgressView[]> {
    const rows = await findBattleProgress(chain, petIds);
    const growth = await findGrowth(chain, rows.map((row) => row.petId));
    return rows.map(({ petId: id, readyAt, ...rest }) => {
        const grown = growth.get(id);
        return {
            id,
            ...rest,
            readyAt: Number(readyAt),
            trainedGenes: grown?.trained ?? null,
            unspentGenePoints: grown?.unspentGenePoints ?? null,
            bond: grown?.bond ?? null,
            tier: grown?.tier ?? null,
        };
    });
}
