import type { Request, Response } from 'express';

import type { AuthenticatedRequest } from '@middleware/auth';

import { type AllocateFailure, allocateGenePoints } from './allocate';
import { AllocateSchema } from './progression.schema';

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
