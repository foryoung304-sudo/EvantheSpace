import fs from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import { getDatabasePoolMax, getDatabaseSslMode, getDatabaseUrl } from "../config";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface RawSqlClient {
  execSql: (sqlText: string) => Promise<void>;
  query: (sqlText: string, params?: unknown[]) => Promise<void>;
}

export interface DatabaseHandle {
  db: AppDatabase;
  execSql: (sqlText: string) => Promise<void>;
  runRawTransaction: (fn: (client: RawSqlClient) => Promise<void>) => Promise<void>;
  close: () => Promise<void>;
  driver: "pg" | "pglite";
}

async function openPglite(rawUrl: string): Promise<DatabaseHandle> {
  const { PGlite: PGliteCtor } = await import("@electric-sql/pglite");
  const target = rawUrl.slice("pglite://".length);
  let client: PGlite;
  if (!target || target === "memory" || target === ":memory:") {
    client = new PGliteCtor();
  } else {
    const resolved = path.resolve(target);
    fs.mkdirSync(resolved, { recursive: true });
    client = new PGliteCtor(resolved);
  }
  await client.waitReady;
  await client.exec("SET TIME ZONE 'UTC';");
  const db = drizzlePglite(client, { schema }) as unknown as AppDatabase;
  return {
    db,
    driver: "pglite",
    async execSql(sqlText: string) {
      await client.exec(sqlText);
    },
    async runRawTransaction(fn) {
      await client.exec("BEGIN;");
      try {
        await fn({
          async execSql(sqlText) {
            await client.exec(sqlText);
          },
          async query(sqlText, params) {
            await client.query(sqlText, params);
          },
        });
        await client.exec("COMMIT;");
      } catch (error) {
        await client.exec("ROLLBACK;");
        throw error;
      }
    },
    async close() {
      await client.close();
    },
  };
}

async function openPostgres(rawUrl: string): Promise<DatabaseHandle> {
  const sslMode = getDatabaseSslMode();
  const ssl =
    sslMode === "require"
      ? { rejectUnauthorized: true }
      : sslMode === "no-verify"
        ? { rejectUnauthorized: false }
        : undefined;
  const pool = new Pool({
    connectionString: rawUrl,
    max: getDatabasePoolMax(),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ...(ssl ? { ssl } : {}),
  });
  pool.on("connect", (client) => {
    void client.query("SET TIME ZONE 'UTC'");
  });
  const db = drizzlePg(pool, { schema });
  return {
    db,
    driver: "pg",
    async execSql(sqlText: string) {
      const client = await pool.connect();
      try {
        await client.query(sqlText);
      } finally {
        client.release();
      }
    },
    async runRawTransaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        try {
          await fn({
            async execSql(sqlText) {
              await client.query(sqlText);
            },
            async query(sqlText, params) {
              await client.query(sqlText, params);
            },
          });
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createDatabaseHandle(databaseUrl: string): Promise<DatabaseHandle> {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (databaseUrl.startsWith("pglite://")) {
    return openPglite(databaseUrl);
  }
  if (databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://")) {
    return openPostgres(databaseUrl);
  }
  throw new Error("Unsupported DATABASE_URL scheme");
}

const globalForDb = globalThis as typeof globalThis & {
  __evantheDbHandle?: Promise<DatabaseHandle>;
  __evantheDbUrl?: string;
};

export async function getDatabaseHandle(): Promise<DatabaseHandle> {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!globalForDb.__evantheDbHandle || globalForDb.__evantheDbUrl !== url) {
    globalForDb.__evantheDbUrl = url;
    globalForDb.__evantheDbHandle = createDatabaseHandle(url);
  }
  return globalForDb.__evantheDbHandle;
}

export async function getDb(): Promise<AppDatabase> {
  const handle = await getDatabaseHandle();
  return handle.db;
}

export async function resetGlobalDatabaseHandle(): Promise<void> {
  if (globalForDb.__evantheDbHandle) {
    const existing = await globalForDb.__evantheDbHandle;
    await existing.close();
  }
  globalForDb.__evantheDbHandle = undefined;
  globalForDb.__evantheDbUrl = undefined;
}
