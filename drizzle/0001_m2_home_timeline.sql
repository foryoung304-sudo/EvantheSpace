-- Evanthe Space · Milestone 2 Reviewed Migration
-- Scope: Daily focus items (max 3 slots per local_date), quick captures (inbox + archive),
--        cross-module item_links, and unified timeline_events.

CREATE TABLE IF NOT EXISTS "focus_items" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "local_date" date NOT NULL,
  "slot" smallint NOT NULL CHECK ("slot" BETWEEN 1 AND 3),
  "title" text NOT NULL CHECK (length(btrim("title")) > 0 AND char_length("title") <= 100),
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("local_date", "slot")
);

CREATE INDEX IF NOT EXISTS "focus_items_local_date_idx" ON "focus_items" ("local_date", "slot");

CREATE TABLE IF NOT EXISTS "captures" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "body" text NOT NULL CHECK (length(btrim("body")) > 0 AND char_length("body") <= 2000),
  "archived_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "captures_archived_created_idx" ON "captures" ("archived_at", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "item_links" (
  "source_id" uuid NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
  "target_id" uuid NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("source_id", "target_id"),
  CHECK ("source_id" <> "target_id")
);

CREATE INDEX IF NOT EXISTS "item_links_target_idx" ON "item_links" ("target_id", "source_id");

CREATE TABLE IF NOT EXISTS "timeline_events" (
  "id" uuid PRIMARY KEY,
  "item_id" uuid NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
  "action" text NOT NULL CHECK ("action" IN (
    'created',
    'completed',
    'reopened',
    'archived',
    'restored',
    'running',
    'succeeded',
    'failed',
    'cancelled'
  )),
  "occurred_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "timeline_events_order_idx" ON "timeline_events" ("occurred_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "timeline_events_item_idx" ON "timeline_events" ("item_id");
