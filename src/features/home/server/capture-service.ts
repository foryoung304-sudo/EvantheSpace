import crypto from "node:crypto";
import { desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { AppDatabase } from "@/server/db";
import { captures, items, timelineEvents } from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import { type CaptureDto, normalizeCaptureBody } from "./types";

function toDto(row: typeof captures.$inferSelect): CaptureDto {
  return {
    id: row.itemId,
    body: row.body,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCaptures(
  db: AppDatabase,
  options?: { archived?: boolean },
): Promise<CaptureDto[]> {
  const rows =
    options?.archived === undefined
      ? await db.select().from(captures).orderBy(desc(captures.createdAt), desc(captures.itemId))
      : await db
          .select()
          .from(captures)
          .where(options.archived ? isNotNull(captures.archivedAt) : isNull(captures.archivedAt))
          .orderBy(desc(captures.createdAt), desc(captures.itemId));
  return rows.map(toDto);
}

export async function getCapture(db: AppDatabase, id: string): Promise<CaptureDto | null> {
  if (!isValidUuid(id)) return null;
  const rows = await db.select().from(captures).where(eq(captures.itemId, id)).limit(1);
  return rows[0] ? toDto(rows[0]) : null;
}

export async function createCapture(
  db: AppDatabase,
  input: { body: string; now?: Date },
): Promise<{ ok: true; capture: CaptureDto } | { ok: false; status: 400; error: string }> {
  const normalized = normalizeCaptureBody(input.body);
  if (!normalized.ok) {
    return { ok: false, status: 400, error: normalized.error };
  }
  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();

  const row = await db.transaction(async (tx) => {
    await tx.insert(items).values({
      id: itemId,
      kind: "captures",
      createdAt: now,
    });
    const inserted = await tx
      .insert(captures)
      .values({
        itemId,
        body: normalized.body,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await tx.insert(timelineEvents).values({
      id: crypto.randomUUID(),
      itemId,
      action: "created",
      occurredAt: now,
    });
    return inserted[0];
  });

  return { ok: true, capture: toDto(row) };
}

export async function updateCapture(
  db: AppDatabase,
  id: string,
  input: {
    body?: string;
    archived?: boolean;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; capture: CaptureDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: CaptureDto }
> {
  if (!isValidUuid(id)) {
    return { ok: false, status: 404, error: "快速记录不存在" };
  }

  let nextBody: string | undefined;
  if (input.body !== undefined) {
    const normalized = normalizeCaptureBody(input.body);
    if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };
    nextBody = normalized.body;
  }

  const now = input.now ?? new Date();
  const outcome = await db.transaction(async (tx) => {
    const rows = await tx.select().from(captures).where(eq(captures.itemId, id)).limit(1);
    const current = rows[0];
    if (!current) return { kind: "not_found" as const };

    if (
      input.expectedUpdatedAt &&
      current.updatedAt.toISOString() !== input.expectedUpdatedAt
    ) {
      return { kind: "conflict" as const, latest: toDto(current) };
    }

    const wasArchived = current.archivedAt !== null;
    const willBeArchived = input.archived !== undefined ? input.archived : wasArchived;
    const archiveChanged = willBeArchived !== wasArchived;
    const finalBody = nextBody ?? current.body;

    if (finalBody === current.body && !archiveChanged) {
      return { kind: "ok" as const, row: current };
    }

    const updated = await tx
      .update(captures)
      .set({
        body: finalBody,
        archivedAt: archiveChanged ? (willBeArchived ? now : null) : current.archivedAt,
        updatedAt: now,
      })
      .where(eq(captures.itemId, id))
      .returning();

    if (archiveChanged) {
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId: id,
        action: willBeArchived ? "archived" : "restored",
        occurredAt: now,
      });
    }

    return { kind: "ok" as const, row: updated[0] };
  });

  if (outcome.kind === "not_found") {
    return { ok: false, status: 404, error: "快速记录不存在" };
  }
  if (outcome.kind === "conflict") {
    return {
      ok: false,
      status: 409,
      error: "这条记录已在其他窗口更新，请先核对最新版本",
      latest: outcome.latest,
    };
  }
  return { ok: true, capture: toDto(outcome.row) };
}

export async function deleteCapture(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: captures.itemId })
      .from(captures)
      .where(eq(captures.itemId, id))
      .limit(1);
    if (existing.length === 0) return false;
    await tx.delete(items).where(eq(items.id, id));
    return true;
  });
}
