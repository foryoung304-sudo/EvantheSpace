import crypto from "node:crypto";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { AppDatabase } from "@/server/db";
import { focusItems, items, timelineEvents } from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import {
  type FocusDto,
  isPgUniqueViolation,
  isValidIsoDate,
  MAX_FOCUS_PER_DAY,
  normalizeFocusTitle,
} from "./types";

function toDto(row: typeof focusItems.$inferSelect): FocusDto {
  return {
    id: row.itemId,
    localDate: row.localDate,
    slot: row.slot,
    title: row.title,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function pickAvailableSlot(usedSlots: number[]): number | null {
  const used = new Set(usedSlots);
  for (let slot = 1; slot <= MAX_FOCUS_PER_DAY; slot++) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

export async function listFocusByRange(
  db: AppDatabase,
  fromDate: string,
  toDate: string,
): Promise<FocusDto[]> {
  if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate)) {
    throw new Error("无效的日期范围");
  }
  const rows = await db
    .select()
    .from(focusItems)
    .where(and(gte(focusItems.localDate, fromDate), lte(focusItems.localDate, toDate)))
    .orderBy(asc(focusItems.localDate), asc(focusItems.slot));
  return rows.map(toDto);
}

export async function getFocusItem(db: AppDatabase, id: string): Promise<FocusDto | null> {
  if (!isValidUuid(id)) return null;
  const rows = await db.select().from(focusItems).where(eq(focusItems.itemId, id)).limit(1);
  return rows[0] ? toDto(rows[0]) : null;
}

export async function createFocusItem(
  db: AppDatabase,
  input: { localDate: string; title: string; now?: Date },
): Promise<{ ok: true; item: FocusDto } | { ok: false; status: 400 | 409; error: string }> {
  if (!isValidIsoDate(input.localDate)) {
    return { ok: false, status: 400, error: "无效的日期格式" };
  }
  const normalized = normalizeFocusTitle(input.title);
  if (!normalized.ok) {
    return { ok: false, status: 400, error: normalized.error };
  }

  // Retry up to 3 times if concurrent writers race for the same open slot.
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = input.now ?? new Date();
    const itemId = crypto.randomUUID();
    try {
      const created = await db.transaction(async (tx) => {
        const existing = await tx
          .select({ slot: focusItems.slot })
          .from(focusItems)
          .where(eq(focusItems.localDate, input.localDate));

        const slot = pickAvailableSlot(existing.map((r) => r.slot));
        if (slot === null) {
          return null;
        }

        await tx.insert(items).values({
          id: itemId,
          kind: "focus_items",
          createdAt: now,
        });

        const inserted = await tx
          .insert(focusItems)
          .values({
            itemId,
            localDate: input.localDate,
            slot,
            title: normalized.title,
            completedAt: null,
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

      if (!created) {
        return { ok: false, status: 409, error: "这天已有 3 项关注，无法继续添加" };
      }
      return { ok: true, item: toDto(created) };
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        continue;
      }
      throw error;
    }
  }

  return { ok: false, status: 409, error: "这天已有 3 项关注，请刷新后重试" };
}

export async function updateFocusItem(
  db: AppDatabase,
  id: string,
  input: {
    title?: string;
    localDate?: string;
    done?: boolean;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; item: FocusDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: FocusDto }
> {
  if (!isValidUuid(id)) {
    return { ok: false, status: 404, error: "关注条目不存在" };
  }
  if (input.localDate !== undefined && !isValidIsoDate(input.localDate)) {
    return { ok: false, status: 400, error: "无效的目标日期" };
  }

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const normalized = normalizeFocusTitle(input.title);
    if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };
    nextTitle = normalized.title;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const now = input.now ?? new Date();
    try {
      const outcome = await db.transaction(async (tx) => {
        const rows = await tx.select().from(focusItems).where(eq(focusItems.itemId, id)).limit(1);
        const current = rows[0];
        if (!current) {
          return { kind: "not_found" as const };
        }

        if (
          input.expectedUpdatedAt &&
          current.updatedAt.toISOString() !== input.expectedUpdatedAt
        ) {
          return { kind: "conflict" as const, latest: toDto(current) };
        }

        let targetDate = current.localDate;
        let targetSlot = current.slot;
        if (input.localDate && input.localDate !== current.localDate) {
          const occupied = await tx
            .select({ slot: focusItems.slot })
            .from(focusItems)
            .where(eq(focusItems.localDate, input.localDate));
          const freeSlot = pickAvailableSlot(occupied.map((r) => r.slot));
          if (freeSlot === null) {
            return { kind: "day_full" as const };
          }
          targetDate = input.localDate;
          targetSlot = freeSlot;
        }

        const wasDone = current.completedAt !== null;
        const willBeDone = input.done !== undefined ? input.done : wasDone;
        const statusChanged = willBeDone !== wasDone;
        const nextCompletedAt = statusChanged
          ? willBeDone
            ? now
            : null
          : current.completedAt;

        const finalTitle = nextTitle ?? current.title;
        const anythingChanged =
          finalTitle !== current.title ||
          targetDate !== current.localDate ||
          targetSlot !== current.slot ||
          statusChanged;

        if (!anythingChanged) {
          return { kind: "ok" as const, row: current };
        }

        const updated = await tx
          .update(focusItems)
          .set({
            title: finalTitle,
            localDate: targetDate,
            slot: targetSlot,
            completedAt: nextCompletedAt,
            updatedAt: now,
          })
          .where(eq(focusItems.itemId, id))
          .returning();

        if (statusChanged) {
          await tx.insert(timelineEvents).values({
            id: crypto.randomUUID(),
            itemId: id,
            action: willBeDone ? "completed" : "reopened",
            occurredAt: now,
          });
        }

        return { kind: "ok" as const, row: updated[0] };
      });

      if (outcome.kind === "not_found") {
        return { ok: false, status: 404, error: "关注条目不存在" };
      }
      if (outcome.kind === "conflict") {
        return {
          ok: false,
          status: 409,
          error: "该条目已在其他地方修改，请核对最新版本",
          latest: outcome.latest,
        };
      }
      if (outcome.kind === "day_full") {
        return { ok: false, status: 409, error: "目标日期已有 3 项关注，无法改期" };
      }
      return { ok: true, item: toDto(outcome.row) };
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        continue;
      }
      throw error;
    }
  }

  return { ok: false, status: 409, error: "目标日期名额冲突，请重试" };
}

export async function deleteFocusItem(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const existing = await tx.select({ itemId: focusItems.itemId }).from(focusItems).where(eq(focusItems.itemId, id)).limit(1);
    if (existing.length === 0) return false;
    // Deleting the registry item cascades focus_items, item_links, and timeline_events atomically.
    await tx.delete(items).where(eq(items.id, id));
    return true;
  });
}
