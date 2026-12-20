import fs from "node:fs";
import path from "node:path";

export type DatabaseSslMode = "off" | "require" | "no-verify";
export type StorageDriver = "local";

export interface ServerConfig {
  databaseUrl: string;
  databaseSslMode: DatabaseSslMode;
  databasePoolMax: number;
  storageDriver: StorageDriver;
  privateStorageDir: string;
  appOrigin: string;
  allowedOrigins: string[];
  useHostCookiePrefix: boolean;
  cookieSecure: boolean;
}

function readSecretEnv(envKey: string, fileEnvKey: string): string {
  const direct = process.env[envKey]?.trim();
  if (direct) return direct;
  const filePath = process.env[fileEnvKey]?.trim();
  if (filePath && fs.existsSync(filePath)) {
    return fs.readFileSync(filePath, "utf8").trim();
  }
  return "";
}

export function getDatabaseUrl(): string {
  return readSecretEnv("DATABASE_URL", "DATABASE_URL_FILE");
}

export function getMigrationDatabaseUrl(): string {
  return (
    readSecretEnv("DATABASE_MIGRATION_URL", "DATABASE_MIGRATION_URL_FILE") || getDatabaseUrl()
  );
}

export function getDatabaseSslMode(): DatabaseSslMode {
  const raw = (process.env.DATABASE_SSL || "off").trim().toLowerCase();
  if (raw === "require" || raw === "true" || raw === "1") return "require";
  if (raw === "no-verify" || raw === "insecure") return "no-verify";
  return "off";
}

export function getDatabasePoolMax(): number {
  const parsed = Number.parseInt(process.env.DATABASE_POOL_MAX || "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 10;
  return Math.min(parsed, 50);
}

export function getStorageDriver(): StorageDriver {
  const raw = (process.env.STORAGE_DRIVER || "local").trim().toLowerCase();
  if (raw === "local") return "local";
  throw new Error(`Unsupported STORAGE_DRIVER: ${raw}`);
}

export function getPrivateStorageDir(): string {
  const configured = process.env.PRIVATE_STORAGE_DIR?.trim();
  if (!configured) {
    throw new Error("PRIVATE_STORAGE_DIR is not configured");
  }
  return path.resolve(configured);
}

export function getAppOrigin(): string {
  const raw = process.env.APP_ORIGIN?.trim() || "http://127.0.0.1:3000";
  const url = new URL(raw);
  return url.origin;
}

/**
 * Returns normalized allowlisted origins for CSRF/Origin validation.
 * Always includes APP_ORIGIN plus any comma-separated entries in APP_ORIGINS
 * (e.g. dual local loopback + Tailscale HTTPS, or GCP cutover domain).
 */
export function getAllowedOrigins(): string[] {
  const primary = getAppOrigin();
  const seen = new Set<string>([primary]);
  const extraRaw = process.env.APP_ORIGINS?.trim();
  if (extraRaw) {
    for (const part of extraRaw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const parsed = new URL(trimmed).origin;
      seen.add(parsed);
    }
  }
  return Array.from(seen);
}

export function getServerConfig(): ServerConfig {
  const appOrigin = getAppOrigin();
  const allowedOrigins = getAllowedOrigins();
  const allHttps = allowedOrigins.every((origin) => origin.startsWith("https://"));
  const allowInsecureLocal = process.env.ALLOW_INSECURE_LOCAL_COOKIE === "1";
  const cookieSecure = allHttps || !allowInsecureLocal;
  return {
    databaseUrl: getDatabaseUrl(),
    databaseSslMode: getDatabaseSslMode(),
    databasePoolMax: getDatabasePoolMax(),
    storageDriver: getStorageDriver(),
    privateStorageDir: process.env.PRIVATE_STORAGE_DIR?.trim()
      ? path.resolve(process.env.PRIVATE_STORAGE_DIR.trim())
      : "",
    appOrigin,
    allowedOrigins,
    useHostCookiePrefix: cookieSecure,
    cookieSecure,
  };
}

export function getSessionCookieName(): string {
  return getServerConfig().useHostCookiePrefix ? "__Host-session" : "evanthe_session";
}
