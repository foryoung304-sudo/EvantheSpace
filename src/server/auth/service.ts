import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { owners, sessions } from "../db/schema";
import {
  hashPassword,
  validatePassphraseStrength,
  verifyDummyPassword,
  verifyPassword,
} from "./password";
import { type LoginRateLimiter, getLoginRateLimiter } from "./rate-limit";
import { createSession, revokeAllSessions, revokeSessionToken } from "./session";

export function isValidIanaTimeZone(tz: string): boolean {
  if (!tz || tz.length > 100 || tz.trim() !== tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function initOwner(
  db: AppDatabase,
  passphrase: string,
  timeZone = "Asia/Shanghai",
): Promise<{ created: boolean; error?: string }> {
  const strengthError = validatePassphraseStrength(passphrase);
  if (strengthError) return { created: false, error: strengthError };
  if (!isValidIanaTimeZone(timeZone)) return { created: false, error: "无效的 IANA 时区标识" };

  const passwordHash = await hashPassword(passphrase);
  const now = new Date();
  const inserted = await db
    .insert(owners)
    .values({
      id: 1,
      passwordHash,
      timeZone,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: owners.id })
    .returning({ id: owners.id });

  if (inserted.length === 0) {
    return { created: false, error: "唯一所有者账户已存在，禁止重复初始化" };
  }
  return { created: true };
}

export async function resetOwnerPassword(
  db: AppDatabase,
  newPassphrase: string,
): Promise<{ ok: boolean; error?: string }> {
  const strengthError = validatePassphraseStrength(newPassphrase);
  if (strengthError) return { ok: false, error: strengthError };

  const passwordHash = await hashPassword(newPassphrase);
  const now = new Date();
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(owners)
      .set({ passwordHash, updatedAt: now })
      .where(eq(owners.id, 1))
      .returning({ id: owners.id });
    if (updated.length === 0) {
      return { ok: false, error: "所有者账户尚未初始化" };
    }
    await tx.delete(sessions);
    return { ok: true };
  });
}

export async function changeOwnerPassword(
  db: AppDatabase,
  currentPassphrase: string,
  newPassphrase: string,
): Promise<{ ok: boolean; error?: string }> {
  const strengthError = validatePassphraseStrength(newPassphrase);
  if (strengthError) return { ok: false, error: strengthError };

  const existing = await db.select().from(owners).where(eq(owners.id, 1)).limit(1);
  if (existing.length === 0) {
    return { ok: false, error: "账户不可用" };
  }
  const valid = await verifyPassword(existing[0].passwordHash, currentPassphrase);
  if (!valid) {
    return { ok: false, error: "当前口令不正确" };
  }

  const passwordHash = await hashPassword(newPassphrase);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(owners).set({ passwordHash, updatedAt: now }).where(eq(owners.id, 1));
    await tx.delete(sessions);
  });
  return { ok: true };
}

export async function loginWithPassword(
  db: AppDatabase,
  passphrase: string,
  sourceKey: string,
  options?: { now?: Date; limiter?: LoginRateLimiter },
): Promise<
  | { ok: true; token: string; expiresAt: Date; timeZone: string }
  | { ok: false; status: 401 | 429; error: string; retryAfterSeconds?: number }
> {
  const now = options?.now ?? new Date();
  const limiter = options?.limiter ?? getLoginRateLimiter();

  const rate = limiter.check(sourceKey, now.getTime());
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: "尝试过于频繁，请稍后再试",
      retryAfterSeconds: rate.retryAfterSeconds,
    };
  }

  const rows = await db.select().from(owners).where(eq(owners.id, 1)).limit(1);
  const owner = rows[0];
  if (!owner) {
    await verifyDummyPassword(passphrase || "");
    limiter.recordFailure(sourceKey, now.getTime());
    return { ok: false, status: 401, error: "口令无效或无法登录" };
  }

  const valid = typeof passphrase === "string" && (await verifyPassword(owner.passwordHash, passphrase));
  if (!valid) {
    limiter.recordFailure(sourceKey, now.getTime());
    return { ok: false, status: 401, error: "口令无效或无法登录" };
  }

  limiter.recordSuccess(sourceKey);
  const session = await createSession(db, now);
  return {
    ok: true,
    token: session.token,
    expiresAt: session.expiresAt,
    timeZone: owner.timeZone,
  };
}

export async function updateOwnerTimeZone(
  db: AppDatabase,
  timeZone: string,
): Promise<{ ok: true; timeZone: string } | { ok: false; error: string }> {
  if (!isValidIanaTimeZone(timeZone)) {
    return { ok: false, error: "请选择有效的 IANA 时区" };
  }
  const updated = await db
    .update(owners)
    .set({ timeZone, updatedAt: new Date() })
    .where(eq(owners.id, 1))
    .returning({ timeZone: owners.timeZone });
  if (updated.length === 0) {
    return { ok: false, error: "所有者账户不存在" };
  }
  return { ok: true, timeZone: updated[0].timeZone };
}

export async function logoutOwner(db: AppDatabase, token: string): Promise<void> {
  await revokeSessionToken(db, token);
}

export async function invalidateAllOwnerSessions(db: AppDatabase): Promise<void> {
  await revokeAllSessions(db);
}
