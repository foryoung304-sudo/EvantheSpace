import { and, desc, eq, gte, inArray, lt, or, type SQL } from "drizzle-orm";
import type { AppDatabase } from "@/server/db";
import {
  captures,
  focusItems,
  type ItemKind,
  itemLinks,
  items,
  timelineEvents,
} from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import {
  formatIsoDateInZone,
  type HomeSearchMatch,
  isValidIsoDate,
  localDateToUtcRange,
  type TimelineEventDto,
} from "./types";

// Cross-module reference matrix per docs/DATABASE.md
const ALLOWED_LINK_TARGETS: Partial<Record<ItemKind, ReadonlySet<ItemKind>>> = {
  focus_items: new Set<ItemKind>(["notes", "research_questions", "projects"]),
  captures: new Set<ItemKind>(["notes", "research_questions", "projects"]),
  notes: new Set<ItemKind>(["papers"]),
  research_questions: new Set<ItemKind>(["papers"]),
  projects: new Set<ItemKind>(["experiments"]),
};

export async function createItemLink(
  db: AppDatabase,
  sourceId: string,
  targetId: string,
): Promise<{ ok: true } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(sourceId) || !isValidUuid(targetId) || sourceId === targetId) {
    return { ok: false, status: 400, error: "无效的关联标识" };
  }

  return db.transaction(async (tx) => {
    const found = await tx
      .select()
      .from(items)
      .where(inArray(items.id, [sourceId, targetId]));
    const source = found.find((i) => i.id === sourceId);
    const target = found.find((i) => i.id === targetId);
    if (!source || !target) {
      return { ok: false as const, status: 404 as const, error: "关联对象不存在" };
    }
    const allowedTargets = ALLOWED_LINK_TARGETS[source.kind];
    if (!allowedTargets?.has(target.kind)) {
      return { ok: false as const, status: 400 as const, error: "不允许该方向的跨模块引用" };
    }
    await tx
      .insert(itemLinks)
      .values({ sourceId, targetId })
      .onConflictDoNothing();
    return { ok: true as const };
  });
}

export async function deleteItemLink(
  db: AppDatabase,
  sourceId: string,
  targetId: string,
): Promise<boolean> {
  if (!isValidUuid(sourceId) || !isValidUuid(targetId)) return false;
  const deleted = await db
    .delete(itemLinks)
    .where(and(eq(itemLinks.sourceId, sourceId), eq(itemLinks.targetId, targetId)))
    .returning();
  return deleted.length > 0;
}

export async function listItemLinks(
  db: AppDatabase,
  itemId: string,
): Promise<{ outgoing: Array<{ id: string; kind: ItemKind }>; incoming: Array<{ id: string; kind: ItemKind }> }> {
  if (!isValidUuid(itemId)) return { outgoing: [], incoming: [] };
  const outLinks = await db
    .select({ id: items.id, kind: items.kind })
    .from(itemLinks)
    .innerJoin(items, eq(itemLinks.targetId, items.id))
    .where(eq(itemLinks.sourceId, itemId));
  const inLinks = await db
    .select({ id: items.id, kind: items.kind })
    .from(itemLinks)
    .innerJoin(items, eq(itemLinks.sourceId, items.id))
    .where(eq(itemLinks.targetId, itemId));
  return { outgoing: outLinks, incoming: inLinks };
}

function parseCursor(cursor?: string): { occurredAt: Date; id: string } | null {
  if (!cursor) return null;
  const sep = cursor.lastIndexOf("|");
  if (sep <= 0) return null;
  const iso = cursor.slice(0, sep);
  const id = cursor.slice(sep + 1);
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime()) || !isValidUuid(id)) return null;
  return { occurredAt: dt, id };
}

export function encodeCursor(occurredAt: Date, id: string): string {
  return `${occurredAt.toISOString()}|${id}`;
}

export async function listTimelineEvents(
  db: AppDatabase,
  options: {
    timeZone: string;
    localDate?: string;
    kind?: ItemKind;
    cursor?: string;
    limit?: number;
  },
): Promise<{ events: TimelineEventDto[]; nextCursor: string | null }> {
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  const conditions: SQL[] = [];

  if (options.kind) {
    conditions.push(eq(items.kind, options.kind));
  }

  if (options.localDate && isValidIsoDate(options.localDate)) {
    const { startUtc, endUtc } = localDateToUtcRange(options.localDate, options.timeZone);
    conditions.push(gte(timelineEvents.occurredAt, startUtc));
    conditions.push(lt(timelineEvents.occurredAt, endUtc));
  }

  const parsedCursor = parseCursor(options.cursor);
  if (parsedCursor) {
    const cursorCond = or(
      lt(timelineEvents.occurredAt, parsedCursor.occurredAt),
      and(
        eq(timelineEvents.occurredAt, parsedCursor.occurredAt),
        lt(timelineEvents.id, parsedCursor.id),
      ),
    );
    if (cursorCond) conditions.push(cursorCond);
  }

  const rows = await db
    .select({
      id: timelineEvents.id,
      itemId: timelineEvents.itemId,
      action: timelineEvents.action,
      occurredAt: timelineEvents.occurredAt,
      kind: items.kind,
    })
    .from(timelineEvents)
    .innerJoin(items, eq(timelineEvents.itemId, items.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(timelineEvents.occurredAt), desc(timelineEvents.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  const focusIds = pageRows.filter((r) => r.kind === "focus_items").map((r) => r.itemId);
  const captureIds = pageRows.filter((r) => r.kind === "captures").map((r) => r.itemId);

  const [focusRows, captureRows] = await Promise.all([
    focusIds.length > 0
      ? db.select().from(focusItems).where(inArray(focusItems.itemId, focusIds))
      : Promise.resolve([]),
    captureIds.length > 0
      ? db.select().from(captures).where(inArray(captures.itemId, captureIds))
      : Promise.resolve([]),
  ]);

  const focusMap = new Map(focusRows.map((f) => [f.itemId, f]));
  const captureMap = new Map(captureRows.map((c) => [c.itemId, c]));

  const hydrated: TimelineEventDto[] = [];
  for (const row of pageRows) {
    if (row.kind === "focus_items") {
      const f = focusMap.get(row.itemId);
      if (!f) continue;
      hydrated.push({
        id: row.id,
        itemId: row.itemId,
        kind: row.kind,
        action: row.action,
        occurredAt: row.occurredAt.toISOString(),
        summary: f.title,
        localDate: f.localDate,
        completed: f.completedAt !== null,
      });
    } else if (row.kind === "captures") {
      const c = captureMap.get(row.itemId);
      if (!c) continue;
      hydrated.push({
        id: row.id,
        itemId: row.itemId,
        kind: row.kind,
        action: row.action,
        occurredAt: row.occurredAt.toISOString(),
        summary: c.body,
        archived: c.archivedAt !== null,
      });
    }
  }

  const lastScanned = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastScanned ? encodeCursor(lastScanned.occurredAt, lastScanned.id) : null;
  return { events: hydrated, nextCursor };
}

export async function searchHomeItems(
  db: AppDatabase,
  query: string,
  timeZone: string,
): Promise<HomeSearchMatch[]> {
  const needle = query.trim().toLowerCase();
  const [focusRows, captureRows] = await Promise.all([
    db.select().from(focusItems).orderBy(desc(focusItems.localDate), desc(focusItems.updatedAt)),
    db.select().from(captures).orderBy(desc(captures.createdAt)),
  ]);

  const results: HomeSearchMatch[] = [];

  for (const f of focusRows) {
    if (!needle || f.title.toLowerCase().includes(needle)) {
      results.push({
        id: f.itemId,
        kind: "focus_items",
        text: f.title,
        localDate: f.localDate,
        completed: f.completedAt !== null,
        updatedAt: f.updatedAt.toISOString(),
      });
    }
  }

  for (const c of captureRows) {
    if (!needle || c.body.toLowerCase().includes(needle)) {
      results.push({
        id: c.itemId,
        kind: "captures",
        text: c.body,
        localDate: formatIsoDateInZone(c.createdAt, timeZone),
        archived: c.archivedAt !== null,
        updatedAt: c.updatedAt.toISOString(),
      });
    }
  }

  return results;
}
