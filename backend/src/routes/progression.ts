import express, { Router } from 'express';

import { getProgress, postAllocate } from '@features/progression';
import { asyncRoute } from '@middleware/asyncRoute';
import { verifyToken } from '@middleware/auth';
import { progressionWriteRateLimit } from '@middleware/rateLimit';

const router: Router = express.Router();

// The rate limit runs after verifyToken so the budget is per wallet.
router.post('/allocate', verifyToken, progressionWriteRateLimit, asyncRoute(postAllocate));
// One pet's progress, with no session, for the image service (see getProgress). Clients with a
// session read many pets at once through GraphQL's battleProgress.
router.get('/:chain/:petId', asyncRoute(getProgress));

export default router;
