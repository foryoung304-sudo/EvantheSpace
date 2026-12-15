import { describe, expect, it } from "vitest";
import { LoginRateLimiter } from "@/server/auth/rate-limit";
import {
  changeOwnerPassword,
  initOwner,
  loginWithPassword,
  logoutOwner,
  resetOwnerPassword,
  updateOwnerTimeZone,
} from "@/server/auth/service";
import {
  hashSessionToken,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  validateSessionToken,
} from "@/server/auth/session";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { owners, sessions } from "@/server/db/schema";

async function freshDb() {
  const handle = await createDatabaseHandle("pglite://memory");
  await applyMigrations(handle);
  return handle;
}

describe("M1.1 & M1.2 — Migrations, single-owner concurrency, and session lifecycle", () => {
  it("applies reviewed SQL migrations idempotently on an empty database", async () => {
    const handle = await createDatabaseHandle("pglite://memory");
    try {
      const first = await applyMigrations(handle);
      expect(first.applied).toEqual([
        "0000_m1_core",
        "0001_m2_home_timeline",
        "0002_m3_toolbox_learning",
        "0003_m4_research_projects",
        "0004_m5_journal",
      ]);
      expect(first.skipped).toEqual([]);

      const second = await applyMigrations(handle);
      expect(second.applied).toEqual([]);
      expect(second.skipped).toEqual([
        "0000_m1_core",
        "0001_m2_home_timeline",
        "0002_m3_toolbox_learning",
        "0003_m4_research_projects",
        "0004_m5_journal",
      ]);
    } finally {
      await handle.close();
    }
  });

  it("allows strictly one owner under concurrent initialization and rejects uninitialized login", async () => {
    const handle = await freshDb();
    try {
      const uninitLogin = await loginWithPassword(handle.db, "any-passphrase-1234", "127.0.0.1", {
        limiter: new LoginRateLimiter(),
      });
      expect(uninitLogin.ok).toBe(false);
      if (!uninitLogin.ok) expect(uninitLogin.status).toBe(401);

      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          initOwner(handle.db, `valid-owner-secret-${i}`, "Asia/Shanghai"),
        ),
      );
      expect(results.filter((r) => r.created).length).toBe(1);
      expect(results.filter((r) => !r.created).length).toBe(4);

      const ownerRows = await handle.db.select().from(owners);
      expect(ownerRows).toHaveLength(1);
      expect(ownerRows[0].id).toBe(1);
    } finally {
      await handle.close();
    }
  });

  it("enforces hashed session tokens, rate-limit backoff, 12h idle expiry, and 7d absolute expiry", async () => {
    const handle = await freshDb();
    const limiter = new LoginRateLimiter();
    try {
      const init = await initOwner(handle.db, "correct-horse-battery-staple", "Asia/Shanghai");
      expect(init.created).toBe(true);

      const t0 = new Date("2026-12-14T00:00:00Z");

      // Rate-limiting after 5 failed attempts
      for (let i = 0; i < 5; i++) {
        const bad = await loginWithPassword(handle.db, "wrong-passphrase-123", "10.0.0.5", {
          now: t0,
          limiter,
        });
        expect(bad.ok).toBe(false);
        if (!bad.ok) expect(bad.status).toBe(401);
      }
      const blocked = await loginWithPassword(
        handle.db,
        "correct-horse-battery-staple",
        "10.0.0.5",
        { now: t0, limiter },
      );
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) expect(blocked.status).toBe(429);

      // Valid login from clean source
      const okLogin = await loginWithPassword(
        handle.db,
        "correct-horse-battery-staple",
        "10.0.0.6",
        { now: t0, limiter },
      );
      expect(okLogin.ok).toBe(true);
      if (!okLogin.ok) return;

      // Raw token must NOT be stored; only 32-byte SHA-256 digest is persisted.
      const dbSessions = await handle.db.select().from(sessions);
      expect(dbSessions).toHaveLength(1);
      expect(dbSessions[0].tokenHash.equals(hashSessionToken(okLogin.token))).toBe(true);
      expect(dbSessions[0].tokenHash.toString("utf8")).not.toContain(okLogin.token);

      // Touching at +6h keeps session alive without extending expires_at
      const t6h = new Date(t0.getTime() + 6 * 60 * 60 * 1000);
      const valid6h = await validateSessionToken(handle.db, okLogin.token, t6h);
      expect(valid6h).not.toBeNull();
      expect(valid6h?.sessionExpiresAt.getTime()).toBe(t0.getTime() + SESSION_ABSOLUTE_MS);

      // Idle timeout: > 12h after t6h invalidates session
      const tIdleExpired = new Date(t6h.getTime() + SESSION_IDLE_MS + 1000);
      expect(await validateSessionToken(handle.db, okLogin.token, tIdleExpired)).toBeNull();

      // Absolute timeout: active every 6h still expires at 7 days
      const okLogin2 = await loginWithPassword(
        handle.db,
        "correct-horse-battery-staple",
        "10.0.0.6",
        { now: t0, limiter },
      );
      expect(okLogin2.ok).toBe(true);
      if (!okLogin2.ok) return;

      const tNearEnd = new Date(t0.getTime() + SESSION_ABSOLUTE_MS - 60_000);
      // Touch repeatedly every 10h up to near end
      let cursor = t0.getTime();
      while (cursor + 10 * 60 * 60 * 1000 < tNearEnd.getTime()) {
        cursor += 10 * 60 * 60 * 1000;
        expect(await validateSessionToken(handle.db, okLogin2.token, new Date(cursor))).not.toBeNull();
      }
      expect(await validateSessionToken(handle.db, okLogin2.token, tNearEnd)).not.toBeNull();
      const tPastAbs = new Date(t0.getTime() + SESSION_ABSOLUTE_MS + 1000);
      expect(await validateSessionToken(handle.db, okLogin2.token, tPastAbs)).toBeNull();
    } finally {
      await handle.close();
    }
  });

  it("revokes sessions on logout, password change, and CLI reset; validates IANA timezone", async () => {
    const handle = await freshDb();
    const limiter = new LoginRateLimiter();
    try {
      await initOwner(handle.db, "initial-passphrase-123", "Asia/Shanghai");

      const badTz = await updateOwnerTimeZone(handle.db, "Mars/Olympus_Mons");
      expect(badTz.ok).toBe(false);
      const goodTz = await updateOwnerTimeZone(handle.db, "America/New_York");
      expect(goodTz).toEqual({ ok: true, timeZone: "America/New_York" });

      const s1 = await loginWithPassword(handle.db, "initial-passphrase-123", "src-1", { limiter });
      const s2 = await loginWithPassword(handle.db, "initial-passphrase-123", "src-2", { limiter });
      expect(s1.ok && s2.ok).toBe(true);
      if (!s1.ok || !s2.ok) return;

      await logoutOwner(handle.db, s1.token);
      expect(await validateSessionToken(handle.db, s1.token)).toBeNull();
      expect(await validateSessionToken(handle.db, s2.token)).not.toBeNull();

      const badChange = await changeOwnerPassword(handle.db, "wrong-old-pass", "brand-new-pass-456");
      expect(badChange.ok).toBe(false);
      expect(await validateSessionToken(handle.db, s2.token)).not.toBeNull();

      const okChange = await changeOwnerPassword(
        handle.db,
        "initial-passphrase-123",
        "brand-new-pass-456",
      );
      expect(okChange.ok).toBe(true);
      expect(await validateSessionToken(handle.db, s2.token)).toBeNull();

      const s3 = await loginWithPassword(handle.db, "brand-new-pass-456", "src-3", { limiter });
      expect(s3.ok).toBe(true);
      if (!s3.ok) return;

      const reset = await resetOwnerPassword(handle.db, "host-cli-reset-pass-789");
      expect(reset.ok).toBe(true);
      expect(await validateSessionToken(handle.db, s3.token)).toBeNull();

      const s4 = await loginWithPassword(handle.db, "host-cli-reset-pass-789", "src-4", { limiter });
      expect(s4.ok).toBe(true);
    } finally {
      await handle.close();
    }
  });
});
