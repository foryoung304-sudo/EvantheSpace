import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assertSameOrigin } from "@/server/auth/guard";
import {
  getAllowedOrigins,
  getDatabasePoolMax,
  getDatabaseSslMode,
  getServerConfig,
  getSessionCookieName,
} from "@/server/config";
import { LocalFsBlobBackend } from "@/server/storage/blob-backend";

const SAVED_ENV = {
  APP_ORIGIN: process.env.APP_ORIGIN,
  APP_ORIGINS: process.env.APP_ORIGINS,
  ALLOW_INSECURE_LOCAL_COOKIE: process.env.ALLOW_INSECURE_LOCAL_COOKIE,
  DATABASE_SSL: process.env.DATABASE_SSL,
  DATABASE_POOL_MAX: process.env.DATABASE_POOL_MAX,
  STORAGE_DRIVER: process.env.STORAGE_DRIVER,
};

afterEach(() => {
  for (const [k, v] of Object.entries(SAVED_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("Deployment config — Multi-origin Tailscale/GCP, TLS DB, and BlobBackend", () => {
  it("normalizes APP_ORIGIN + APP_ORIGINS and validates CSRF origins against full allowlist", () => {
    process.env.APP_ORIGIN = "http://127.0.0.1:3000";
    process.env.APP_ORIGINS =
      "https://evanthe-pc.tail1234.ts.net/, http://127.0.0.1:3000, https://space.example.com/path";
    process.env.ALLOW_INSECURE_LOCAL_COOKIE = "1";

    expect(getAllowedOrigins()).toEqual([
      "http://127.0.0.1:3000",
      "https://evanthe-pc.tail1234.ts.net",
      "https://space.example.com",
    ]);

    const okLocal = assertSameOrigin(
      new Request("http://127.0.0.1:3000/api/home/focus", {
        method: "POST",
        headers: { origin: "http://127.0.0.1:3000" },
      }),
    );
    expect(okLocal).toBeNull();

    const okTailscale = assertSameOrigin(
      new Request("https://evanthe-pc.tail1234.ts.net/api/home/focus", {
        method: "POST",
        headers: { origin: "https://evanthe-pc.tail1234.ts.net" },
      }),
    );
    expect(okTailscale).toBeNull();

    const blockedEvil = assertSameOrigin(
      new Request("https://evanthe-pc.tail1234.ts.net/api/home/focus", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(blockedEvil?.status).toBe(403);
  });

  it("enforces __Host-session + Secure cookie whenever all origins are HTTPS or insecure flag is off", () => {
    process.env.APP_ORIGIN = "https://evanthe-pc.tail1234.ts.net";
    process.env.APP_ORIGINS = "https://space.example.com";
    process.env.ALLOW_INSECURE_LOCAL_COOKIE = "1";

    const httpsCfg = getServerConfig();
    expect(httpsCfg.cookieSecure).toBe(true);
    expect(getSessionCookieName()).toBe("__Host-session");

    process.env.APP_ORIGIN = "http://127.0.0.1:3000";
    process.env.APP_ORIGINS = "https://evanthe-pc.tail1234.ts.net";
    process.env.ALLOW_INSECURE_LOCAL_COOKIE = "1";
    const dualCfg = getServerConfig();
    expect(dualCfg.cookieSecure).toBe(false);
    expect(getSessionCookieName()).toBe("evanthe_session");

    process.env.ALLOW_INSECURE_LOCAL_COOKIE = "0";
    expect(getServerConfig().cookieSecure).toBe(true);
  });

  it("parses DATABASE_SSL and bounds DATABASE_POOL_MAX safely for Cloud SQL / Cloud Run", () => {
    delete process.env.DATABASE_SSL;
    delete process.env.DATABASE_POOL_MAX;
    expect(getDatabaseSslMode()).toBe("off");
    expect(getDatabasePoolMax()).toBe(10);

    process.env.DATABASE_SSL = "require";
    process.env.DATABASE_POOL_MAX = "5";
    expect(getDatabaseSslMode()).toBe("require");
    expect(getDatabasePoolMax()).toBe(5);

    process.env.DATABASE_SSL = "no-verify";
    process.env.DATABASE_POOL_MAX = "999";
    expect(getDatabaseSslMode()).toBe("no-verify");
    expect(getDatabasePoolMax()).toBe(50);
  });

  it("writes, stats, reads, and deletes blobs atomically via LocalFsBlobBackend with traversal protection", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "evanthe-blob-"));
    try {
      const backend = new LocalFsBlobBackend(tmpDir);
      const key = crypto.randomUUID();
      const payload = Buffer.from("synthetic-blob-bytes-v1");

      backend.writeAtomic(key, payload);
      const stat = backend.statRegularFile(key);
      expect(stat?.size).toBe(payload.length);
      expect(backend.readAll(key).equals(payload)).toBe(true);

      expect(() => backend.resolvePath("../escape")).toThrow();
      backend.removeIfExists(key);
      expect(backend.statRegularFile(key)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
