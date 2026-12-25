import { GENE_MAX } from '@cryptopets/protocol';
import { z } from 'zod';

import { SUPPORTED_CHAINS } from '@typings/chain';

/**
 * Request shape for spending gene points. The pet id stays a decimal string, as in the
 * inventory writes, since a uint256 id past 2^53 would lose precision as a number.
 */

const decimalId = z.string().regex(/^[0-9]+$/, 'must be a decimal id');
const points = z.number().int().min(0).max(GENE_MAX).default(0);

/** Body of POST /api/progression/allocate. Omitted stats spend nothing. */
export const AllocateSchema = z.object({
    chain: z.enum(SUPPORTED_CHAINS),
    petId: decimalId,
    points: z.object({
        hp: points,
        atk: points,
        def: points,
        int: points,
        mdef: points,
        spd: points,
    }),
});
