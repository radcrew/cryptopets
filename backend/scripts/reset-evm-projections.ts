/**
 * Clears the EVM rows of the three chain projections indexer-go writes: `pet_roster`,
 * `item_roster` and `pet_equipment`. Run once after switching the backend to a fresh EVM
 * deployment (base-sepolia-v3), then restart indexer-go, which refills all three from the
 * new deployment's subgraph.
 *
 * Why it is needed: those tables are keyed by chain and pet or item id, and the 3.0
 * contracts number pets from 1 again. A new pet overwrites the old row with its id, but
 * every old pet past the new count stays behind, owned by its old owner, and shows up in
 * matchmaking, on the leaderboard and in searches. Old item balances and equipment rows
 * stay the same way. Battle progress needs nothing here: it is keyed by deployment id, so
 * BATTLE_DEPLOYMENT_ID=base-sepolia-v3 already starts it afresh.
 *
 * Solana rows are not touched. Nothing else is deleted: battle history, receipts, chat and
 * entitlements stay, since a receipt that was signed has to stay checkable.
 *
 * Dry run by default: it prints how many rows each table holds and deletes nothing. Pass
 * --apply to delete them, in one transaction, so a failure leaves all three as they were.
 *
 * Usage (from backend/, against the database in backend/.env):
 *   pnpm tsx scripts/reset-evm-projections.ts            # counts only
 *   pnpm tsx scripts/reset-evm-projections.ts --apply    # delete, then restart indexer-go
 *
 * Stop indexer-go first, or it may write a few old rows back from its in-memory watermark
 * between the delete and the restart.
 */
import 'dotenv/config';

import { prisma } from '../src/config/prisma';

const CHAIN = 'evm';

async function main(): Promise<void> {
    const apply = process.argv.includes('--apply');
    const where = { chain: CHAIN };

    try {
        const [pets, balances, equipment] = await Promise.all([
            prisma.petRoster.count({ where }),
            prisma.itemRoster.count({ where }),
            prisma.petEquipment.count({ where }),
        ]);
        console.log(`[reset] EVM rows: pet_roster ${pets}, item_roster ${balances}, pet_equipment ${equipment}`);

        if (!apply) {
            console.log('[reset] dry run, nothing deleted. Pass --apply to delete these rows.');
            return;
        }

        const [deletedPets, deletedBalances, deletedEquipment] = await prisma.$transaction([
            prisma.petRoster.deleteMany({ where }),
            prisma.itemRoster.deleteMany({ where }),
            prisma.petEquipment.deleteMany({ where }),
        ]);
        console.log(
            `[reset] deleted pet_roster ${deletedPets.count}, item_roster ${deletedBalances.count}, ` +
                `pet_equipment ${deletedEquipment.count}. Restart indexer-go to refill them.`,
        );
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
});
