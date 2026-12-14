-- Evanthe Space · Milestone 1 Reviewed Core Migration
-- Scope: Single-owner identity, hashed sessions, item registry, private file storage metadata.
-- Note: journal_entry_id on files will be added in Milestone 5.

CREATE TABLE IF NOT EXISTS "owners" (
  "id" smallint PRIMARY KEY CHECK ("id" = 1),
  "password_hash" text NOT NULL CHECK (length(btrim("password_hash")) > 0),
  "time_zone" text NOT NULL DEFAULT 'Asia/Shanghai' CHECK (length(btrim("time_zone")) > 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "sessions" (
  "token_hash" bytea PRIMARY KEY CHECK (octet_length("token_hash") = 32),
  "owner_id" smallint NOT NULL REFERENCES "owners"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  CHECK ("expires_at" > "created_at")
);

CREATE INDEX IF NOT EXISTS "sessions_expires_at_idx" ON "sessions" ("expires_at");
CREATE INDEX IF NOT EXISTS "sessions_owner_id_idx" ON "sessions" ("owner_id");

CREATE TABLE IF NOT EXISTS "items" (
  "id" uuid PRIMARY KEY,
  "kind" text NOT NULL CHECK ("kind" IN (
    'focus_items',
    'captures',
    'learning_paths',
    'learning_steps',
    'learning_logs',
    'notes',
    'papers',
    'research_questions',
    'experiments',
    'datasets',
    'dataset_versions',
    'models',
    'model_versions',
    'projects',
    'architecture_records',
    'development_logs',
    'milestones'
  )),
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "items_kind_idx" ON "items" ("kind");

CREATE TABLE IF NOT EXISTS "files" (
  "id" uuid PRIMARY KEY,
  "storage_key" text NOT NULL UNIQUE CHECK ("storage_key" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  "original_name" text NOT NULL CHECK (length(btrim("original_name")) > 0),
  "media_type" text NOT NULL CHECK (length(btrim("media_type")) > 0),
  "byte_size" bigint NOT NULL CHECK ("byte_size" >= 0),
  "sha256" text NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  "state" text NOT NULL CHECK ("state" IN ('staged', 'ready', 'pending_delete')),
  "item_id" uuid REFERENCES "items"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CHECK ("state" <> 'ready' OR "item_id" IS NOT NULL),
  CHECK ("state" <> 'pending_delete' OR "item_id" IS NULL)
);

CREATE INDEX IF NOT EXISTS "files_item_id_idx" ON "files" ("item_id");
CREATE INDEX IF NOT EXISTS "files_state_idx" ON "files" ("state");
