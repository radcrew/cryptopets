-- Where each training left the pet on chain, read off its Trained event, and the chain level
-- and XP each progress row was seeded from. The training credit compares the two, so a
-- training already in a row's seed is not credited to it again (training-credit/coverage.ts).
-- Columns only, on tables that already have row-level security enabled.
ALTER TABLE "pet_training_credit" ADD COLUMN "new_level" INTEGER, ADD COLUMN "new_xp" INTEGER;
ALTER TABLE "pet_battle_progress" ADD COLUMN "seed_chain_level" INTEGER, ADD COLUMN "seed_chain_xp" INTEGER;
