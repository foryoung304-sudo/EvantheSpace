import crypto from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { owners, sessions } from "../db/schema";

export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000; // 12 hours
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthenticatedOwner {
  ownerId: 1;
  timeZone: string;
  sessionCreatedAt: Date;
  sessionExpiresAt: Date;
  sessionLastSeenAt: Date;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): Buffer {
  return crypto.createHash("sha256").update(token, "utf8").digest();
}

export async function createSession(
  db: AppDatabase,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);

  await db.insert(sessions).values({
    tokenHash,
    ownerId: 1,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });

  // Best-effort opportunistic cleanup of expired sessions.
  await db.delete(sessions).where(lt(sessions.expiresAt, now));

  return { token, expiresAt };
}

export async function validateSessionToken(
  db: AppDatabase,
  token: string,
  now = new Date(),
): Promise<AuthenticatedOwner | null> {
  if (!token || token.length < 32 || token.length > 128) return null;
  const tokenHash = hashSessionToken(token);

  const rows = await db
    .select({
      ownerId: owners.id,
      timeZone: owners.timeZone,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(owners, eq(sessions.ownerId, owners.id))
    .where(and(eq(sessions.tokenHash, tokenHash), eq(owners.id, 1)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const idleDeadline = row.lastSeenAt.getTime() + SESSION_IDLE_MS;
  const absoluteDeadline = row.expiresAt.getTime();
  const effectiveDeadline = Math.min(idleDeadline, absoluteDeadline);

  if (now.getTime() >= effectiveDeadline) {
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    return null;
  }

  // Update last_seen_at ONLY after validation succeeds; never extend expires_at.
  await db
    .update(sessions)
    .set({ lastSeenAt: now })
    .where(eq(sessions.tokenHash, tokenHash));

  return {
    ownerId: 1,
    timeZone: row.timeZone,
    sessionCreatedAt: row.createdAt,
    sessionExpiresAt: row.expiresAt,
    sessionLastSeenAt: now,
  };
}

export async function revokeSessionToken(db: AppDatabase, token: string): Promise<void> {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function revokeAllSessions(db: AppDatabase): Promise<void> {
  await db.delete(sessions);
}
