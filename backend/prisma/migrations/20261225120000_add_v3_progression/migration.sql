-- Progression for the 3.0 contracts: trained gene points and Bond on the progress row, the
-- shop tonic daily limit, and the record of on-chain trainings credited to the battle level.

-- AlterTable
--
-- Trained points per stat and Bond. Defaults of zero, so every existing row reads as a pet
-- that has trained nothing and bonded with nobody, which is what it is.
ALTER TABLE "pet_battle_progress"
    ADD COLUMN "trained_hp" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "trained_atk" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "trained_def" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "trained_int" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "trained_mdef" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "trained_spd" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "bond" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "bond_owner" TEXT;

-- AlterTable
ALTER TABLE "item_definition" ADD COLUMN "shop_tonic" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "pet_item_use_daily" (
    "chain_id" TEXT NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "pet_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "shop_tonics" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pet_item_use_daily_pkey" PRIMARY KEY ("chain_id","deployment_id","pet_id","day")
);

-- CreateTable
CREATE TABLE "pet_training_credit" (
    "chain_id" TEXT NOT NULL,
    "deployment_id" TEXT NOT NULL,
    "tx_hash" TEXT NOT NULL,
    "log_index" INTEGER NOT NULL,
    "pet_id" TEXT NOT NULL,
    "xp_gained" INTEGER NOT NULL,
    "outcome" TEXT,
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pet_training_credit_pkey" PRIMARY KEY ("chain_id","deployment_id","tx_hash","log_index")
);

-- The applier asks for the credits it has not decided yet.
CREATE INDEX "pet_training_credit_applied_at_idx" ON "pet_training_credit"("applied_at");

-- CreateTable
CREATE TABLE "chain_event_cursor" (
    "name" TEXT NOT NULL,
    "block" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chain_event_cursor_pkey" PRIMARY KEY ("name")
);

-- EnableRowLevelSecurity
--
-- Required on every new table (see CLAUDE.md): Supabase grants each new table in "public" to
-- "anon" and "authenticated" with ALL privileges, so without this anyone holding the public
-- anon key could reset a pet's tonic count or rewind the training cursor and have every
-- training credited again. Enabled with no policies, matching every other table; the backend
-- connects as the owner and bypasses it. Do NOT add FORCE.
ALTER TABLE "pet_item_use_daily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pet_training_credit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chain_event_cursor" ENABLE ROW LEVEL SECURITY;
