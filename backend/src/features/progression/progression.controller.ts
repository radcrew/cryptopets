import type { Request, Response } from 'express';

import type { AuthenticatedRequest } from '@middleware/auth';
import { isSupportedChain } from '@typings/chain';

import { type AllocateFailure, allocateGenePoints } from './allocate';
import { AllocateSchema } from './progression.schema';
import { readProgress } from './read';

/** An EVM token id or a Solana asset key: letters and digits only. */
const PET_ID = /^[A-Za-z0-9]{1,64}$/;

/**
 * GET /api/progression/:chain/:petId: one pet's progress, with no session. The image service
 * reads it to compose a 3.0 pet's picture and metadata at its current tier, and `/graphql`
 * takes only signed-in requests. Everything here is public anyway: signed battle receipts carry
 * the same level, trained points and Bond. `progress` is null for a pet that has none yet.
 */
export async function getProgress(req: Request, res: Response): Promise<void> {
    const { chain, petId } = req.params;
    if (!chain || !isSupportedChain(chain) || !petId || !PET_ID.test(petId)) {
        res.status(400).json({ error: 'Invalid request' });
        return;
    }
    const [progress] = await readProgress(chain, [petId]);
    res.json({ progress: progress ?? null });
}

/**
 * HTTP surface for spending gene points. JWT-gated at the router, and the acting wallet is
 * always the session, never a request field. Reads are GraphQL (`battleProgress`), matching
 * how this repo serves data, while REST carries the actions.
 */

const FAILURES: Record<AllocateFailure, { status: number; error: string }> = {
    'unsupported-chain': { status: 400, error: 'Gene points are not available for pets on that chain' },
    'unknown-pet': { status: 404, error: 'No such pet' },
    'not-pet-owner': { status: 403, error: 'That pet is not yours' },
    'nothing-to-spend': { status: 400, error: 'Choose at least one point to spend' },
    'not-enough-points': { status: 409, error: 'That pet does not have that many gene points to spend' },
    'gene-over-max': { status: 409, error: 'A stat cannot go above 99' },
    'try-again': { status: 409, error: 'That pet changed while spending its points. Please try again.' },
};

function isFailure(value: unknown): value is AllocateFailure {
    return typeof value === 'string' && value in FAILURES;
}

/** POST /api/progression/allocate: spend gene points on one of the caller's pets. */
export async function postAllocate(req: Request, res: Response): Promise<void> {
    const caller = (req as AuthenticatedRequest).user?.address;
    if (!caller) {
        res.status(401).json({ error: 'No token provided' });
        return;
    }

    const body = AllocateSchema.safeParse(req.body);
    if (!body.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
    }

    try {
        const result = await allocateGenePoints(body.data.chain, caller, body.data.petId, body.data.points);
        if (isFailure(result)) {
            const { status, error } = FAILURES[result];
            res.status(status).json({ error });
            return;
        }
        res.json(result);
    } catch (err) {
        console.error('[progression] failed to allocate gene points:', err);
        res.status(500).json({ error: 'Failed to spend gene points' });
    }
}
