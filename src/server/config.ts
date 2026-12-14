import fs from "node:fs";
import path from "node:path";

export interface ServerConfig {
  databaseUrl: string;
  privateStorageDir: string;
  appOrigin: string;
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

export function getServerConfig(): ServerConfig {
  const appOrigin = getAppOrigin();
  const isHttps = appOrigin.startsWith("https://");
  const allowInsecureLocal = process.env.ALLOW_INSECURE_LOCAL_COOKIE === "1";
  const cookieSecure = isHttps || !allowInsecureLocal;
  return {
    databaseUrl: getDatabaseUrl(),
    privateStorageDir: process.env.PRIVATE_STORAGE_DIR?.trim()
      ? path.resolve(process.env.PRIVATE_STORAGE_DIR.trim())
      : "",
    appOrigin,
    useHostCookiePrefix: cookieSecure,
    cookieSecure,
  };
}

export function getSessionCookieName(): string {
  return getServerConfig().useHostCookiePrefix ? "__Host-session" : "evanthe_session";
}
