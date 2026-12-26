import type { Request, Response } from 'express';

import { getSpeciesByIds } from '@repositories/roster.repository';
import { isSupportedChain } from '@typings/chain';

/** An EVM token id or a Solana asset key: letters and digits only. */
const PET_ID = /^[A-Za-z0-9]{1,64}$/;

/** As many pets as one screen draws at once, with room: a team fight shows six. */
const MAX_IDS = 50;

/**
 * GET /api/pets/:chain/species?ids=1,2,3: the species of pets held only by id, with no session.
 * A battle receipt freezes each pet's skill but not its species, and a 3.0 pet's animal is its
 * species, so the Ledger and the replays need it to draw a pet's face. The Ledger is read
 * without signing in, and `/graphql` takes only signed-in requests, so through it every stone
 * fell back to the pet's NFT picture. A species is on chain for anyone to read.
 */
export async function getSpecies(req: Request, res: Response): Promise<void> {
    const { chain } = req.params;
    const raw = typeof req.query.ids === 'string' ? req.query.ids : '';
    const ids = [...new Set(raw.split(',').filter(Boolean))];
    if (!chain || !isSupportedChain(chain) || ids.length === 0 || ids.length > MAX_IDS || !ids.every((id) => PET_ID.test(id))) {
        res.status(400).json({ error: 'Invalid request' });
        return;
    }
    const species = await getSpeciesByIds(chain, ids);
    res.json({ species: Object.fromEntries(species) });
}
