import { and, desc, eq, gte, inArray, lt, or, type SQL } from "drizzle-orm";
import type { AppDatabase } from "@/server/db";
import {
  architectureRecords,
  captures,
  datasets,
  datasetVersions,
  developmentLogs,
  experiments,
  focusItems,
  type ItemKind,
  itemLinks,
  items,
  learningLogs,
  learningPaths,
  learningSteps,
  milestones,
  models,
  modelVersions,
  notes,
  papers,
  projects,
  researchQuestions,
  timelineEvents,
} from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import {
  formatIsoDateInZone,
  type HomeSearchMatch,
  type HydratedLinkTarget,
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
    await tx.insert(itemLinks).values({ sourceId, targetId }).onConflictDoNothing();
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
): Promise<{
  outgoing: Array<{ id: string; kind: ItemKind }>;
  incoming: Array<{ id: string; kind: ItemKind }>;
}> {
  if (!isValidUuid(itemId)) return { outgoing: [], incoming: [] };
  const [outLinks, inLinks] = await Promise.all([
    db
      .select({ id: items.id, kind: items.kind })
      .from(itemLinks)
      .innerJoin(items, eq(itemLinks.targetId, items.id))
      .where(eq(itemLinks.sourceId, itemId)),
    db
      .select({ id: items.id, kind: items.kind })
      .from(itemLinks)
      .innerJoin(items, eq(itemLinks.sourceId, items.id))
      .where(eq(itemLinks.targetId, itemId)),
  ]);
  return { outgoing: outLinks, incoming: inLinks };
}

async function hydrateLinkTargets(
  db: AppDatabase,
  entries: Array<{ id: string; kind: ItemKind }>,
): Promise<HydratedLinkTarget[]> {
  if (entries.length === 0) return [];
  const byKind = (k: ItemKind) => entries.filter((e) => e.kind === k).map((e) => e.id);
  const focusIds = byKind("focus_items");
  const captureIds = byKind("captures");
  const noteIds = byKind("notes");
  const paperIds = byKind("papers");
  const questionIds = byKind("research_questions");
  const expIds = byKind("experiments");
  const projectIds = byKind("projects");

  const [focusRows, captureRows, noteRows, paperRows, questionRows, expRows, projRows] =
    await Promise.all([
      focusIds.length > 0
        ? db.select().from(focusItems).where(inArray(focusItems.itemId, focusIds))
        : Promise.resolve([]),
      captureIds.length > 0
        ? db.select().from(captures).where(inArray(captures.itemId, captureIds))
        : Promise.resolve([]),
      noteIds.length > 0
        ? db.select().from(notes).where(inArray(notes.itemId, noteIds))
        : Promise.resolve([]),
      paperIds.length > 0
        ? db.select().from(papers).where(inArray(papers.itemId, paperIds))
        : Promise.resolve([]),
      questionIds.length > 0
        ? db.select().from(researchQuestions).where(inArray(researchQuestions.itemId, questionIds))
        : Promise.resolve([]),
      expIds.length > 0
        ? db.select().from(experiments).where(inArray(experiments.itemId, expIds))
        : Promise.resolve([]),
      projectIds.length > 0
        ? db.select().from(projects).where(inArray(projects.itemId, projectIds))
        : Promise.resolve([]),
    ]);

  const focusMap = new Map(focusRows.map((f) => [f.itemId, f]));
  const captureMap = new Map(captureRows.map((c) => [c.itemId, c]));
  const noteMap = new Map(noteRows.map((n) => [n.itemId, n]));
  const paperMap = new Map(paperRows.map((p) => [p.itemId, p]));
  const qMap = new Map(questionRows.map((q) => [q.itemId, q]));
  const expMap = new Map(expRows.map((e) => [e.itemId, e]));
  const projMap = new Map(projRows.map((p) => [p.itemId, p]));

  const out: HydratedLinkTarget[] = [];
  for (const entry of entries) {
    if (entry.kind === "focus_items") {
      const f = focusMap.get(entry.id);
      if (f) out.push({ id: f.itemId, kind: "focus_items", summary: f.title, localDate: f.localDate });
    } else if (entry.kind === "captures") {
      const c = captureMap.get(entry.id);
      if (c) out.push({ id: c.itemId, kind: "captures", summary: c.body });
    } else if (entry.kind === "notes") {
      const n = noteMap.get(entry.id);
      if (n) out.push({ id: n.itemId, kind: "notes", summary: n.title });
    } else if (entry.kind === "papers") {
      const p = paperMap.get(entry.id);
      if (p) out.push({ id: p.itemId, kind: "papers", summary: p.title });
    } else if (entry.kind === "research_questions") {
      const q = qMap.get(entry.id);
      if (q) out.push({ id: q.itemId, kind: "research_questions", summary: q.title });
    } else if (entry.kind === "experiments") {
      const e = expMap.get(entry.id);
      if (e) out.push({ id: e.itemId, kind: "experiments", summary: e.title });
    } else if (entry.kind === "projects") {
      const p = projMap.get(entry.id);
      if (p) out.push({ id: p.itemId, kind: "projects", summary: p.title });
    }
  }
  return out;
}

export async function listHydratedItemLinks(
  db: AppDatabase,
  itemId: string,
): Promise<{ outgoing: HydratedLinkTarget[]; incoming: HydratedLinkTarget[] }> {
  const raw = await listItemLinks(db, itemId);
  const [outgoing, incoming] = await Promise.all([
    hydrateLinkTargets(db, raw.outgoing),
    hydrateLinkTargets(db, raw.incoming),
  ]);
  return { outgoing, incoming };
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
    kinds?: ItemKind[];
    cursor?: string;
    limit?: number;
  },
): Promise<{ events: TimelineEventDto[]; nextCursor: string | null }> {
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  const conditions: SQL[] = [];

  if (options.kinds && options.kinds.length > 0) {
    conditions.push(inArray(items.kind, options.kinds));
  } else if (options.kind) {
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

  const idsOf = (k: ItemKind) => pageRows.filter((r) => r.kind === k).map((r) => r.itemId);
  const focusIds = idsOf("focus_items");
  const captureIds = idsOf("captures");
  const pathIds = idsOf("learning_paths");
  const stepIds = idsOf("learning_steps");
  const logIds = idsOf("learning_logs");
  const noteIds = idsOf("notes");
  const paperIds = idsOf("papers");
  const questionIds = idsOf("research_questions");
  const dsVerIds = idsOf("dataset_versions");
  const mVerIds = idsOf("model_versions");
  const expIds = idsOf("experiments");
  const projIds = idsOf("projects");
  const archIds = idsOf("architecture_records");
  const devLogIds = idsOf("development_logs");
  const msIds = idsOf("milestones");

  const [
    focusRows,
    captureRows,
    pathRows,
    stepRows,
    logRows,
    noteRows,
    paperRows,
    questionRows,
    dsVerRows,
    dsRows,
    mVerRows,
    mRows,
    expRows,
    projRows,
    archRows,
    devLogRows,
    msRows,
  ] = await Promise.all([
    focusIds.length > 0 ? db.select().from(focusItems).where(inArray(focusItems.itemId, focusIds)) : Promise.resolve([]),
    captureIds.length > 0 ? db.select().from(captures).where(inArray(captures.itemId, captureIds)) : Promise.resolve([]),
    pathIds.length > 0 ? db.select().from(learningPaths).where(inArray(learningPaths.itemId, pathIds)) : Promise.resolve([]),
    stepIds.length > 0 ? db.select().from(learningSteps).where(inArray(learningSteps.itemId, stepIds)) : Promise.resolve([]),
    logIds.length > 0 ? db.select().from(learningLogs).where(inArray(learningLogs.itemId, logIds)) : Promise.resolve([]),
    noteIds.length > 0 ? db.select().from(notes).where(inArray(notes.itemId, noteIds)) : Promise.resolve([]),
    paperIds.length > 0 ? db.select().from(papers).where(inArray(papers.itemId, paperIds)) : Promise.resolve([]),
    questionIds.length > 0 ? db.select().from(researchQuestions).where(inArray(researchQuestions.itemId, questionIds)) : Promise.resolve([]),
    dsVerIds.length > 0 ? db.select().from(datasetVersions).where(inArray(datasetVersions.itemId, dsVerIds)) : Promise.resolve([]),
    dsVerIds.length > 0 ? db.select().from(datasets) : Promise.resolve([]),
    mVerIds.length > 0 ? db.select().from(modelVersions).where(inArray(modelVersions.itemId, mVerIds)) : Promise.resolve([]),
    mVerIds.length > 0 ? db.select().from(models) : Promise.resolve([]),
    expIds.length > 0 ? db.select().from(experiments).where(inArray(experiments.itemId, expIds)) : Promise.resolve([]),
    projIds.length > 0 ? db.select().from(projects).where(inArray(projects.itemId, projIds)) : Promise.resolve([]),
    archIds.length > 0 ? db.select().from(architectureRecords).where(inArray(architectureRecords.itemId, archIds)) : Promise.resolve([]),
    devLogIds.length > 0 ? db.select().from(developmentLogs).where(inArray(developmentLogs.itemId, devLogIds)) : Promise.resolve([]),
    msIds.length > 0 ? db.select().from(milestones).where(inArray(milestones.itemId, msIds)) : Promise.resolve([]),
  ]);

  const focusMap = new Map(focusRows.map((f) => [f.itemId, f]));
  const captureMap = new Map(captureRows.map((c) => [c.itemId, c]));
  const pathMap = new Map(pathRows.map((p) => [p.itemId, p]));
  const stepMap = new Map(stepRows.map((s) => [s.itemId, s]));
  const logMap = new Map(logRows.map((l) => [l.itemId, l]));
  const noteMap = new Map(noteRows.map((n) => [n.itemId, n]));
  const paperMap = new Map(paperRows.map((p) => [p.itemId, p]));
  const qMap = new Map(questionRows.map((q) => [q.itemId, q]));
  const dsName = new Map(dsRows.map((d) => [d.itemId, d.name]));
  const dsVerMap = new Map(dsVerRows.map((v) => [v.itemId, v]));
  const mName = new Map(mRows.map((m) => [m.itemId, m.name]));
  const mVerMap = new Map(mVerRows.map((v) => [v.itemId, v]));
  const expMap = new Map(expRows.map((e) => [e.itemId, e]));
  const projMap = new Map(projRows.map((p) => [p.itemId, p]));
  const archMap = new Map(archRows.map((a) => [a.itemId, a]));
  const devLogMap = new Map(devLogRows.map((l) => [l.itemId, l]));
  const msMap = new Map(msRows.map((m) => [m.itemId, m]));

  const hydrated: TimelineEventDto[] = [];
  for (const row of pageRows) {
    const base = {
      id: row.id,
      itemId: row.itemId,
      kind: row.kind,
      action: row.action,
      occurredAt: row.occurredAt.toISOString(),
    };
    if (row.kind === "focus_items") {
      const f = focusMap.get(row.itemId);
      if (f) hydrated.push({ ...base, summary: f.title, localDate: f.localDate, completed: f.completedAt !== null });
    } else if (row.kind === "captures") {
      const c = captureMap.get(row.itemId);
      if (c) hydrated.push({ ...base, summary: c.body, archived: c.archivedAt !== null });
    } else if (row.kind === "learning_paths") {
      const p = pathMap.get(row.itemId);
      if (p) hydrated.push({ ...base, summary: p.title, pathId: p.itemId });
    } else if (row.kind === "learning_steps") {
      const s = stepMap.get(row.itemId);
      if (s) hydrated.push({ ...base, summary: s.title, completed: s.completedAt !== null, pathId: s.pathId });
    } else if (row.kind === "learning_logs") {
      const l = logMap.get(row.itemId);
      if (l) hydrated.push({ ...base, summary: l.body, localDate: l.localDate });
    } else if (row.kind === "notes") {
      const n = noteMap.get(row.itemId);
      if (n) hydrated.push({ ...base, summary: n.title });
    } else if (row.kind === "papers") {
      const p = paperMap.get(row.itemId);
      if (p) hydrated.push({ ...base, summary: p.title });
    } else if (row.kind === "research_questions") {
      const q = qMap.get(row.itemId);
      if (q) hydrated.push({ ...base, summary: q.title });
    } else if (row.kind === "dataset_versions") {
      const v = dsVerMap.get(row.itemId);
      if (v) hydrated.push({ ...base, summary: `${dsName.get(v.datasetId) ?? "数据集"} @ ${v.versionLabel}` });
    } else if (row.kind === "model_versions") {
      const v = mVerMap.get(row.itemId);
      if (v) hydrated.push({ ...base, summary: `${mName.get(v.modelId) ?? "模型"} @ ${v.versionLabel}` });
    } else if (row.kind === "experiments") {
      const e = expMap.get(row.itemId);
      if (e) hydrated.push({ ...base, summary: e.title });
    } else if (row.kind === "projects") {
      const p = projMap.get(row.itemId);
      if (p) hydrated.push({ ...base, summary: p.title, projectId: p.itemId });
    } else if (row.kind === "architecture_records") {
      const a = archMap.get(row.itemId);
      if (a) hydrated.push({ ...base, summary: a.title, projectId: a.projectId });
    } else if (row.kind === "development_logs") {
      const l = devLogMap.get(row.itemId);
      if (l) hydrated.push({ ...base, summary: l.body, localDate: l.localDate, projectId: l.projectId });
    } else if (row.kind === "milestones") {
      const m = msMap.get(row.itemId);
      if (m) hydrated.push({ ...base, summary: m.title, completed: m.completedAt !== null, projectId: m.projectId });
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
  const [focusRows, captureRows, pathRows, logRows, noteRows, paperRows, qRows, expRows, projRows] =
    await Promise.all([
      db.select().from(focusItems).orderBy(desc(focusItems.localDate), desc(focusItems.updatedAt)),
      db.select().from(captures).orderBy(desc(captures.createdAt)),
      db.select().from(learningPaths).orderBy(desc(learningPaths.updatedAt)),
      db.select().from(learningLogs).orderBy(desc(learningLogs.localDate), desc(learningLogs.updatedAt)),
      db.select().from(notes).orderBy(desc(notes.updatedAt)),
      db.select().from(papers).orderBy(desc(papers.updatedAt)),
      db.select().from(researchQuestions).orderBy(desc(researchQuestions.updatedAt)),
      db.select().from(experiments).orderBy(desc(experiments.updatedAt)),
      db.select().from(projects).orderBy(desc(projects.updatedAt)),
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
  for (const p of pathRows) {
    if (!needle || `${p.title} ${p.goal ?? ""}`.toLowerCase().includes(needle)) {
      results.push({
        id: p.itemId,
        kind: "learning_paths",
        text: p.title,
        localDate: formatIsoDateInZone(p.updatedAt, timeZone),
        updatedAt: p.updatedAt.toISOString(),
      });
    }
  }
  for (const l of logRows) {
    if (!needle || l.body.toLowerCase().includes(needle)) {
      results.push({
        id: l.itemId,
        kind: "learning_logs",
        text: l.body,
        localDate: l.localDate,
        updatedAt: l.updatedAt.toISOString(),
      });
    }
  }
  for (const n of noteRows) {
    if (!needle || `${n.title} ${n.body}`.toLowerCase().includes(needle)) {
      results.push({
        id: n.itemId,
        kind: "notes",
        text: n.title,
        localDate: formatIsoDateInZone(n.updatedAt, timeZone),
        updatedAt: n.updatedAt.toISOString(),
      });
    }
  }
  for (const p of paperRows) {
    if (!needle || `${p.title} ${p.authors ?? ""} ${p.doi ?? ""}`.toLowerCase().includes(needle)) {
      results.push({
        id: p.itemId,
        kind: "papers",
        text: p.title,
        localDate: formatIsoDateInZone(p.updatedAt, timeZone),
        updatedAt: p.updatedAt.toISOString(),
      });
    }
  }
  for (const q of qRows) {
    if (!needle || `${q.title} ${q.description ?? ""}`.toLowerCase().includes(needle)) {
      results.push({
        id: q.itemId,
        kind: "research_questions",
        text: q.title,
        localDate: formatIsoDateInZone(q.updatedAt, timeZone),
        updatedAt: q.updatedAt.toISOString(),
      });
    }
  }
  for (const e of expRows) {
    if (!needle || `${e.title} ${e.protocol}`.toLowerCase().includes(needle)) {
      results.push({
        id: e.itemId,
        kind: "experiments",
        text: e.title,
        localDate: formatIsoDateInZone(e.updatedAt, timeZone),
        updatedAt: e.updatedAt.toISOString(),
      });
    }
  }
  for (const p of projRows) {
    if (!needle || `${p.title} ${p.summary ?? ""}`.toLowerCase().includes(needle)) {
      results.push({
        id: p.itemId,
        kind: "projects",
        text: p.title,
        localDate: formatIsoDateInZone(p.updatedAt, timeZone),
        updatedAt: p.updatedAt.toISOString(),
      });
    }
  }

  return results;
}
