-- Evanthe Space · Milestone 5 Reviewed Migration
-- Scope: Isolated Journal space (diary / idea / time-capsule letter) and mutually-exclusive private file ownership.
-- Privacy invariant: journal_entries is completely decoupled from items / item_links / timeline_events.

CREATE TABLE IF NOT EXISTS "journal_entries" (
  "id" uuid PRIMARY KEY,
  "kind" text NOT NULL CHECK ("kind" IN ('diary', 'idea', 'letter')),
  "local_date" date NOT NULL,
  "body" text NOT NULL CHECK (length(btrim("body")) > 0),
  "mood" text CHECK ("mood" IS NULL OR length(btrim("mood")) > 0),
  "music_title" text CHECK ("music_title" IS NULL OR length(btrim("music_title")) > 0),
  "music_artist" text CHECK ("music_artist" IS NULL OR length(btrim("music_artist")) > 0),
  "unlock_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CHECK (("kind" = 'letter' AND "unlock_at" IS NOT NULL) OR ("kind" <> 'letter' AND "unlock_at" IS NULL)),
  CHECK ("kind" = 'diary' OR ("mood" IS NULL AND "music_title" IS NULL AND "music_artist" IS NULL))
);

CREATE INDEX IF NOT EXISTS "journal_entries_local_date_id_idx"
  ON "journal_entries" ("local_date" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "journal_entries_kind_unlock_idx"
  ON "journal_entries" ("kind", "unlock_at");

-- Add optional journal_entry_id FK on files and replace old item-only readiness CHECK constraints
-- with strict mutual-exclusion constraints per docs/DATABASE.md.
ALTER TABLE "files"
  ADD COLUMN IF NOT EXISTS "journal_entry_id" uuid REFERENCES "journal_entries"("id") ON DELETE SET NULL;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'files'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) LIKE '%ready%'
        OR pg_get_constraintdef(oid) LIKE '%pending_delete%'
        OR conname IN (
          'files_parent_exclusive_check',
          'files_ready_parent_check',
          'files_pending_delete_detached_check'
        )
      )
  LOOP
    EXECUTE format('ALTER TABLE "files" DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE "files"
  ADD CONSTRAINT "files_parent_exclusive_check"
    CHECK (NOT ("item_id" IS NOT NULL AND "journal_entry_id" IS NOT NULL)),
  ADD CONSTRAINT "files_ready_parent_check"
    CHECK ("state" <> 'ready' OR (("item_id" IS NOT NULL) <> ("journal_entry_id" IS NOT NULL))),
  ADD CONSTRAINT "files_pending_delete_detached_check"
    CHECK ("state" <> 'pending_delete' OR ("item_id" IS NULL AND "journal_entry_id" IS NULL));

CREATE INDEX IF NOT EXISTS "files_journal_entry_id_idx"
  ON "files" ("journal_entry_id");
