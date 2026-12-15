import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { DatabaseHandle } from "./index";

interface MigrationEntry {
  idx: number;
  tag: string;
}

interface MigrationJournal {
  entries: MigrationEntry[];
}

export const CURRENT_SCHEMA_VERSION = "0003_m4_research_projects";

export function resolveMigrationsDir(): string {
  return path.resolve(process.cwd(), "drizzle");
}

export async function applyMigrations(
  handle: DatabaseHandle,
  migrationsDir = resolveMigrationsDir(),
): Promise<{ applied: string[]; skipped: string[] }> {
  const journalPath = path.join(migrationsDir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as MigrationJournal;

  await handle.execSql(`
    CREATE TABLE IF NOT EXISTS "_evanthe_migrations" (
      "tag" text PRIMARY KEY,
      "sha256" text NOT NULL,
      "applied_at" timestamptz NOT NULL DEFAULT now()
    );
  `);

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const entry of journal.entries) {
    const sqlPath = path.join(migrationsDir, `${entry.tag}.sql`);
    const sqlText = fs.readFileSync(sqlPath, "utf8");
    const checksum = crypto.createHash("sha256").update(sqlText, "utf8").digest("hex");

    const existing = await handle.db.execute(
      sql`SELECT "tag", "sha256" FROM "_evanthe_migrations" WHERE "tag" = ${entry.tag}`,
    );
    const rows = existing.rows as Array<{ tag: string; sha256: string }>;
    if (rows.length > 0) {
      if (rows[0].sha256 !== checksum) {
        throw new Error(`Migration checksum mismatch for ${entry.tag}`);
      }
      skipped.push(entry.tag);
      continue;
    }

    await handle.execSql("BEGIN;");
    try {
      await handle.execSql(sqlText);
      await handle.db.execute(
        sql`INSERT INTO "_evanthe_migrations" ("tag", "sha256") VALUES (${entry.tag}, ${checksum})`,
      );
      await handle.execSql("COMMIT;");
      applied.push(entry.tag);
    } catch (error) {
      await handle.execSql("ROLLBACK;");
      throw error;
    }
  }

  return { applied, skipped };
}
