import express, { Router } from 'express';

import { postAllocate } from '@features/progression';
import { asyncRoute } from '@middleware/asyncRoute';
import { verifyToken } from '@middleware/auth';
import { progressionWriteRateLimit } from '@middleware/rateLimit';

const router: Router = express.Router();

// Writes only; a pet's trained genes, Bond and tier are read through GraphQL's
// battleProgress. The rate limit runs after verifyToken so the budget is per wallet.
router.post('/allocate', verifyToken, progressionWriteRateLimit, asyncRoute(postAllocate));

export default router;
