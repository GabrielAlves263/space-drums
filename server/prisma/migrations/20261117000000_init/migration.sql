-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "piece" AS ENUM ('kick', 'snare', 'hihat', 'crash', 'ride', 'tom');

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('user', 'admin');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "nickname" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "user_role" NOT NULL DEFAULT 'user',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "samples" (
    "id" TEXT NOT NULL,
    "owner_id" UUID,
    "piece" "piece" NOT NULL,
    "label" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "gain" REAL NOT NULL DEFAULT 1.0,
    "size_bytes" INTEGER NOT NULL,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kit_pieces" (
    "kit_id" UUID NOT NULL,
    "piece" "piece" NOT NULL,
    "sample_id" TEXT NOT NULL,
    "volume" SMALLINT NOT NULL,
    "threshold" SMALLINT NOT NULL,
    "pitch" SMALLINT NOT NULL,
    "pan" SMALLINT NOT NULL,

    CONSTRAINT "kit_pieces_pkey" PRIMARY KEY ("kit_id","piece")
);

-- CreateTable
CREATE TABLE "user_settings" (
    "user_id" UUID NOT NULL,
    "selected_kit_id" UUID,
    "pieces" JSONB NOT NULL,
    "mapping" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_settings_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "samples" ADD CONSTRAINT "samples_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_pieces" ADD CONSTRAINT "kit_pieces_kit_id_fkey" FOREIGN KEY ("kit_id") REFERENCES "kits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_pieces" ADD CONSTRAINT "kit_pieces_sample_id_fkey" FOREIGN KEY ("sample_id") REFERENCES "samples"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_selected_kit_id_fkey" FOREIGN KEY ("selected_kit_id") REFERENCES "kits"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- SQL manual: o Prisma não expressa índices funcionais nem CHECKs.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX "users_nickname_uq" ON "users" (lower("nickname"));
CREATE UNIQUE INDEX "users_email_uq" ON "users" (lower("email"));
CREATE UNIQUE INDEX "kits_owner_name_uq" ON "kits" (coalesce("owner_id"::text, 'system'), lower("name"));
CREATE INDEX "samples_owner_id_idx" ON "samples" ("owner_id");
CREATE INDEX "kits_owner_id_idx" ON "kits" ("owner_id");

ALTER TABLE "kit_pieces"
  ADD CONSTRAINT "kit_pieces_volume_chk" CHECK ("volume" BETWEEN 0 AND 100),
  ADD CONSTRAINT "kit_pieces_threshold_chk" CHECK ("threshold" BETWEEN 0 AND 100),
  ADD CONSTRAINT "kit_pieces_pitch_chk" CHECK ("pitch" BETWEEN -32 AND 32),
  ADD CONSTRAINT "kit_pieces_pan_chk" CHECK ("pan" BETWEEN -64 AND 64);
