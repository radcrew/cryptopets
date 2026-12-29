import express, { Router } from 'express';

import { getSpecies } from '@features/pets';
import { asyncRoute } from '@middleware/asyncRoute';

const router: Router = express.Router();

// Pets' species by id, with no session (see getSpecies).
router.get('/:chain/species', asyncRoute(getSpecies));

export default router;
