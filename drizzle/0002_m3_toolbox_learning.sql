-- Milestone 3: Toolbox favorites & Learning paths, steps, logs, and notes

CREATE TABLE IF NOT EXISTS "tool_favorites" (
  "tool_key" text PRIMARY KEY,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "learning_paths" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "goal" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "learning_paths_updated_idx"
  ON "learning_paths" ("updated_at" DESC, "item_id" DESC);

CREATE TABLE IF NOT EXISTS "learning_steps" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "path_id" uuid NOT NULL REFERENCES "learning_paths"("item_id") ON DELETE RESTRICT,
  "position" integer NOT NULL CHECK ("position" > 0),
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "learning_steps_path_position_unique" UNIQUE ("path_id", "position")
);

CREATE INDEX IF NOT EXISTS "learning_steps_path_idx"
  ON "learning_steps" ("path_id", "position");

CREATE TABLE IF NOT EXISTS "learning_logs" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "step_id" uuid REFERENCES "learning_steps"("item_id") ON DELETE RESTRICT,
  "local_date" date NOT NULL,
  "body" text NOT NULL CHECK (length(btrim("body")) > 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "learning_logs_date_idx"
  ON "learning_logs" ("local_date" DESC, "item_id" DESC);

CREATE INDEX IF NOT EXISTS "learning_logs_step_idx"
  ON "learning_logs" ("step_id");

CREATE TABLE IF NOT EXISTS "notes" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "step_id" uuid REFERENCES "learning_steps"("item_id") ON DELETE RESTRICT,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "body" text NOT NULL CHECK (length(btrim("body")) > 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "notes_updated_idx"
  ON "notes" ("updated_at" DESC, "item_id" DESC);

CREATE INDEX IF NOT EXISTS "notes_step_idx"
  ON "notes" ("step_id");
