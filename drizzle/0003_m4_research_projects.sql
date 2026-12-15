-- Milestone 4: Research (papers, questions, datasets, models, versions, experiments)
-- and Projects (projects, architecture_records, development_logs, milestones)

CREATE TABLE IF NOT EXISTS "papers" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "authors" text,
  "published_year" integer CHECK ("published_year" IS NULL OR ("published_year" BETWEEN 1400 AND 2200)),
  "doi" text,
  "normalized_doi" text,
  "notes" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "papers_normalized_doi_unique"
  ON "papers" ("normalized_doi")
  WHERE "normalized_doi" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "papers_updated_idx"
  ON "papers" ("updated_at" DESC, "item_id" DESC);

CREATE TABLE IF NOT EXISTS "research_questions" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "description" text,
  "state" text NOT NULL DEFAULT 'open' CHECK ("state" IN ('open', 'resolved')),
  "conclusion" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "research_questions_updated_idx"
  ON "research_questions" ("updated_at" DESC, "item_id" DESC);

CREATE TABLE IF NOT EXISTS "datasets" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "name" text NOT NULL CHECK (length(btrim("name")) > 0),
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "dataset_versions" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "dataset_id" uuid NOT NULL REFERENCES "datasets"("item_id") ON DELETE RESTRICT,
  "version_label" text NOT NULL CHECK (length(btrim("version_label")) > 0),
  "source" text,
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "dataset_versions_dataset_label_unique" UNIQUE ("dataset_id", "version_label")
);

CREATE INDEX IF NOT EXISTS "dataset_versions_dataset_idx"
  ON "dataset_versions" ("dataset_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "models" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "name" text NOT NULL CHECK (length(btrim("name")) > 0),
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "model_versions" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "model_id" uuid NOT NULL REFERENCES "models"("item_id") ON DELETE RESTRICT,
  "version_label" text NOT NULL CHECK (length(btrim("version_label")) > 0),
  "source" text,
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "model_versions_model_label_unique" UNIQUE ("model_id", "version_label")
);

CREATE INDEX IF NOT EXISTS "model_versions_model_idx"
  ON "model_versions" ("model_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "experiments" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "question_id" uuid NOT NULL REFERENCES "research_questions"("item_id") ON DELETE RESTRICT,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "state" text NOT NULL DEFAULT 'planned' CHECK ("state" IN ('planned', 'running', 'succeeded', 'failed', 'cancelled')),
  "protocol" text NOT NULL CHECK (length(btrim("protocol")) > 0),
  "parameters" jsonb,
  "result" text,
  "started_at" timestamptz,
  "ended_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "experiments_question_idx"
  ON "experiments" ("question_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "experiment_datasets" (
  "experiment_id" uuid NOT NULL REFERENCES "experiments"("item_id") ON DELETE CASCADE,
  "dataset_version_id" uuid NOT NULL REFERENCES "dataset_versions"("item_id") ON DELETE RESTRICT,
  PRIMARY KEY ("experiment_id", "dataset_version_id")
);

CREATE INDEX IF NOT EXISTS "experiment_datasets_version_idx"
  ON "experiment_datasets" ("dataset_version_id");

CREATE TABLE IF NOT EXISTS "experiment_models" (
  "experiment_id" uuid NOT NULL REFERENCES "experiments"("item_id") ON DELETE CASCADE,
  "model_version_id" uuid NOT NULL REFERENCES "model_versions"("item_id") ON DELETE RESTRICT,
  PRIMARY KEY ("experiment_id", "model_version_id")
);

CREATE INDEX IF NOT EXISTS "experiment_models_version_idx"
  ON "experiment_models" ("model_version_id");

CREATE TABLE IF NOT EXISTS "projects" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "summary" text,
  "state" text NOT NULL DEFAULT 'planned' CHECK ("state" IN ('planned', 'active', 'paused', 'completed')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "projects_updated_idx"
  ON "projects" ("updated_at" DESC, "item_id" DESC);

CREATE TABLE IF NOT EXISTS "architecture_records" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "project_id" uuid NOT NULL REFERENCES "projects"("item_id") ON DELETE RESTRICT,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "body" text NOT NULL CHECK (length(btrim("body")) > 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "architecture_records_project_idx"
  ON "architecture_records" ("project_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "development_logs" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "project_id" uuid NOT NULL REFERENCES "projects"("item_id") ON DELETE RESTRICT,
  "local_date" date NOT NULL,
  "body" text NOT NULL CHECK (length(btrim("body")) > 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "development_logs_project_date_idx"
  ON "development_logs" ("project_id", "local_date" DESC, "item_id" DESC);

CREATE TABLE IF NOT EXISTS "milestones" (
  "item_id" uuid PRIMARY KEY REFERENCES "items"("id") ON DELETE CASCADE,
  "project_id" uuid NOT NULL REFERENCES "projects"("item_id") ON DELETE RESTRICT,
  "title" text NOT NULL CHECK (length(btrim("title")) > 0),
  "due_date" date,
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "milestones_project_idx"
  ON "milestones" ("project_id", "created_at" ASC);
