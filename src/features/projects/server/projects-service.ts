import crypto from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { isValidIsoDate } from "@/features/home/server/types";
import { normalizeOptionalText, normalizeRequiredText } from "@/features/learning/server/types";
import type { AppDatabase } from "@/server/db";
import {
  architectureRecords,
  captures,
  developmentLogs,
  experiments,
  focusItems,
  itemLinks,
  items,
  milestones,
  PROJECT_STATES,
  type ProjectState,
  projects,
  timelineEvents,
} from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import {
  type ArchitectureRecordDto,
  type DevelopmentLogDto,
  MAX_PROJECT_BODY_LEN,
  MAX_PROJECT_TITLE_LEN,
  type MilestoneDto,
  type ProjectDto,
  type ProjectsOverviewDto,
} from "./types";

const PROJECT_STATE_SET = new Set<string>(PROJECT_STATES);

export async function listProjects(db: AppDatabase): Promise<ProjectDto[]> {
  const projRows = await db
    .select()
    .from(projects)
    .orderBy(desc(projects.updatedAt), desc(projects.itemId));
  if (projRows.length === 0) return [];

  const projIds = projRows.map((p) => p.itemId);
  const [archRows, logRows, msRows, outLinks, inLinks] = await Promise.all([
    db
      .select()
      .from(architectureRecords)
      .where(inArray(architectureRecords.projectId, projIds))
      .orderBy(desc(architectureRecords.createdAt)),
    db
      .select()
      .from(developmentLogs)
      .where(inArray(developmentLogs.projectId, projIds))
      .orderBy(desc(developmentLogs.localDate), desc(developmentLogs.createdAt)),
    db
      .select()
      .from(milestones)
      .where(inArray(milestones.projectId, projIds))
      .orderBy(asc(milestones.createdAt)),
    db
      .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
      .from(itemLinks)
      .where(inArray(itemLinks.sourceId, projIds)),
    db
      .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
      .from(itemLinks)
      .where(inArray(itemLinks.targetId, projIds)),
  ]);

  const expIds = Array.from(new Set(outLinks.map((l) => l.targetId)));
  const homeIds = Array.from(new Set(inLinks.map((l) => l.sourceId)));

  const [expRows, focusRows, captureRows] = await Promise.all([
    expIds.length > 0
      ? db.select().from(experiments).where(inArray(experiments.itemId, expIds))
      : Promise.resolve([]),
    homeIds.length > 0
      ? db.select().from(focusItems).where(inArray(focusItems.itemId, homeIds))
      : Promise.resolve([]),
    homeIds.length > 0
      ? db.select().from(captures).where(inArray(captures.itemId, homeIds))
      : Promise.resolve([]),
  ]);

  const expMap = new Map(expRows.map((e) => [e.itemId, e]));
  const focusMap = new Map(focusRows.map((f) => [f.itemId, f]));
  const captureMap = new Map(captureRows.map((c) => [c.itemId, c]));

  const archByProj = new Map<string, ArchitectureRecordDto[]>();
  for (const a of archRows) {
    const arr = archByProj.get(a.projectId) ?? [];
    arr.push({
      id: a.itemId,
      projectId: a.projectId,
      title: a.title,
      body: a.body,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    });
    archByProj.set(a.projectId, arr);
  }

  const logsByProj = new Map<string, DevelopmentLogDto[]>();
  for (const l of logRows) {
    const arr = logsByProj.get(l.projectId) ?? [];
    arr.push({
      id: l.itemId,
      projectId: l.projectId,
      localDate: l.localDate,
      body: l.body,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    });
    logsByProj.set(l.projectId, arr);
  }

  const msByProj = new Map<string, MilestoneDto[]>();
  for (const m of msRows) {
    const arr = msByProj.get(m.projectId) ?? [];
    arr.push({
      id: m.itemId,
      projectId: m.projectId,
      title: m.title,
      dueDate: m.dueDate,
      completedAt: m.completedAt ? m.completedAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    });
    msByProj.set(m.projectId, arr);
  }

  const expsByProj = new Map<string, ProjectDto["linkedExperiments"]>();
  for (const l of outLinks) {
    const e = expMap.get(l.targetId);
    if (!e) continue;
    const arr = expsByProj.get(l.sourceId) ?? [];
    arr.push({ id: e.itemId, title: e.title, state: e.state, questionId: e.questionId });
    expsByProj.set(l.sourceId, arr);
  }

  const backlinksByProj = new Map<string, ProjectDto["homeBacklinks"]>();
  for (const l of inLinks) {
    const arr = backlinksByProj.get(l.targetId) ?? [];
    const f = focusMap.get(l.sourceId);
    if (f) {
      arr.push({ id: f.itemId, kind: "focus_items", summary: f.title, localDate: f.localDate });
    } else {
      const c = captureMap.get(l.sourceId);
      if (c) arr.push({ id: c.itemId, kind: "captures", summary: c.body });
    }
    backlinksByProj.set(l.targetId, arr);
  }

  return projRows.map((p) => ({
    id: p.itemId,
    title: p.title,
    summary: p.summary,
    state: p.state,
    architectureRecords: archByProj.get(p.itemId) ?? [],
    developmentLogs: logsByProj.get(p.itemId) ?? [],
    milestones: msByProj.get(p.itemId) ?? [],
    linkedExperiments: expsByProj.get(p.itemId) ?? [],
    homeBacklinks: backlinksByProj.get(p.itemId) ?? [],
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  }));
}

export async function getProject(db: AppDatabase, id: string): Promise<ProjectDto | null> {
  if (!isValidUuid(id)) return null;
  const all = await listProjects(db);
  return all.find((p) => p.id === id) ?? null;
}

export async function createProject(
  db: AppDatabase,
  input: { title: string; summary?: string | null; state?: ProjectState; now?: Date },
): Promise<{ ok: true; project: ProjectDto } | { ok: false; status: 400; error: string }> {
  const titleCheck = normalizeRequiredText(input.title, "项目名称", MAX_PROJECT_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const summaryCheck = normalizeOptionalText(input.summary, "项目简介", MAX_PROJECT_BODY_LEN);
  if (!summaryCheck.ok) return { ok: false, status: 400, error: summaryCheck.error };

  const state: ProjectState = input.state ?? "planned";
  if (!PROJECT_STATE_SET.has(state)) return { ok: false, status: 400, error: "无效的项目状态" };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(items).values({ id: itemId, kind: "projects", createdAt: now });
    await tx.insert(projects).values({
      itemId,
      title: titleCheck.value,
      summary: summaryCheck.value,
      state,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(timelineEvents).values({
      id: crypto.randomUUID(),
      itemId,
      action: "created",
      occurredAt: now,
    });
  });

  const created = await getProject(db, itemId);
  if (!created) return { ok: false, status: 400, error: "项目创建后读取失败" };
  return { ok: true, project: created };
}

export async function updateProject(
  db: AppDatabase,
  id: string,
  input: {
    title?: string;
    summary?: string | null;
    state?: ProjectState;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; project: ProjectDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: ProjectDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "项目不存在" };
  if (input.state !== undefined && !PROJECT_STATE_SET.has(input.state)) {
    return { ok: false, status: 400, error: "无效的项目状态" };
  }
  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "项目名称", MAX_PROJECT_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  const summaryCheck =
    input.summary !== undefined
      ? normalizeOptionalText(input.summary, "项目简介", MAX_PROJECT_BODY_LEN)
      : null;
  if (summaryCheck && !summaryCheck.ok) return { ok: false, status: 400, error: summaryCheck.error };

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const rows = await tx.select().from(projects).where(eq(projects.itemId, id)).limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };
    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const };
    }
    await tx
      .update(projects)
      .set({
        title: nextTitle ?? existing.title,
        summary: summaryCheck ? summaryCheck.value : existing.summary,
        state: input.state ?? existing.state,
        updatedAt: now,
      })
      .where(eq(projects.itemId, id));
    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "项目不存在" };
  const latest = await getProject(db, id);
  if (!latest) return { ok: false, status: 404, error: "项目不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "项目已在别处修改，请核对最新版本", latest };
  }
  return { ok: true, project: latest };
}

export async function deleteProject(
  db: AppDatabase,
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "项目不存在" };
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: projects.itemId })
      .from(projects)
      .where(eq(projects.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "项目不存在" };

    const [a, l, m] = await Promise.all([
      tx
        .select({ itemId: architectureRecords.itemId })
        .from(architectureRecords)
        .where(eq(architectureRecords.projectId, id)),
      tx
        .select({ itemId: developmentLogs.itemId })
        .from(developmentLogs)
        .where(eq(developmentLogs.projectId, id)),
      tx.select({ itemId: milestones.itemId }).from(milestones).where(eq(milestones.projectId, id)),
    ]);
    const total = a.length + l.length + m.length;
    if (total > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该项目仍有 ${a.length} 篇架构记录、${l.length} 条开发日志与 ${m.length} 个里程碑，请先清空子记录`,
      };
    }

    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

// ---------- Architecture Records (ADR) ----------

export async function createArchitectureRecord(
  db: AppDatabase,
  projectId: string,
  input: { title: string; body: string; now?: Date },
): Promise<{ ok: true; record: ArchitectureRecordDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(projectId)) return { ok: false, status: 404, error: "项目不存在" };
  const titleCheck = normalizeRequiredText(input.title, "架构决策标题", MAX_PROJECT_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const bodyCheck = normalizeRequiredText(input.body, "决策正文", MAX_PROJECT_BODY_LEN);
  if (!bodyCheck.ok) return { ok: false, status: 400, error: bodyCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  const created = await db.transaction(async (tx) => {
    const parent = await tx
      .select({ itemId: projects.itemId })
      .from(projects)
      .where(eq(projects.itemId, projectId))
      .limit(1);
    if (!parent[0]) return null;

    await tx.insert(items).values({ id: itemId, kind: "architecture_records", createdAt: now });
    const [inserted] = await tx
      .insert(architectureRecords)
      .values({
        itemId,
        projectId,
        title: titleCheck.value,
        body: bodyCheck.value,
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
    await tx.update(projects).set({ updatedAt: now }).where(eq(projects.itemId, projectId));
    return inserted;
  });

  if (!created) return { ok: false, status: 404, error: "项目不存在" };
  return {
    ok: true,
    record: {
      id: created.itemId,
      projectId: created.projectId,
      title: created.title,
      body: created.body,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
  };
}

export async function updateArchitectureRecord(
  db: AppDatabase,
  id: string,
  input: { title?: string; body?: string; expectedUpdatedAt?: string; now?: Date },
): Promise<
  | { ok: true; record: ArchitectureRecordDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: ArchitectureRecordDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "架构记录不存在" };
  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "架构决策标题", MAX_PROJECT_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  let nextBody: string | undefined;
  if (input.body !== undefined) {
    const check = normalizeRequiredText(input.body, "决策正文", MAX_PROJECT_BODY_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextBody = check.value;
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(architectureRecords)
      .where(eq(architectureRecords.itemId, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };
    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const, row: existing };
    }
    const [updated] = await tx
      .update(architectureRecords)
      .set({
        title: nextTitle ?? existing.title,
        body: nextBody ?? existing.body,
        updatedAt: now,
      })
      .where(eq(architectureRecords.itemId, id))
      .returning();
    return { kind: "ok" as const, row: updated };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "架构记录不存在" };
  const dto: ArchitectureRecordDto = {
    id: res.row.itemId,
    projectId: res.row.projectId,
    title: res.row.title,
    body: res.row.body,
    createdAt: res.row.createdAt.toISOString(),
    updatedAt: res.row.updatedAt.toISOString(),
  };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "架构记录已在别处修改", latest: dto };
  }
  return { ok: true, record: dto };
}

export async function deleteArchitectureRecord(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "architecture_records")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

// ---------- Development Logs ----------

export async function createDevelopmentLog(
  db: AppDatabase,
  projectId: string,
  input: { localDate: string; body: string; now?: Date },
): Promise<{ ok: true; log: DevelopmentLogDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(projectId)) return { ok: false, status: 404, error: "项目不存在" };
  if (!isValidIsoDate(input.localDate)) return { ok: false, status: 400, error: "无效的日期" };
  const bodyCheck = normalizeRequiredText(input.body, "开发日志正文", MAX_PROJECT_BODY_LEN);
  if (!bodyCheck.ok) return { ok: false, status: 400, error: bodyCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  const created = await db.transaction(async (tx) => {
    const parent = await tx
      .select({ itemId: projects.itemId })
      .from(projects)
      .where(eq(projects.itemId, projectId))
      .limit(1);
    if (!parent[0]) return null;

    await tx.insert(items).values({ id: itemId, kind: "development_logs", createdAt: now });
    const [inserted] = await tx
      .insert(developmentLogs)
      .values({
        itemId,
        projectId,
        localDate: input.localDate,
        body: bodyCheck.value,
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
    await tx.update(projects).set({ updatedAt: now }).where(eq(projects.itemId, projectId));
    return inserted;
  });

  if (!created) return { ok: false, status: 404, error: "项目不存在" };
  return {
    ok: true,
    log: {
      id: created.itemId,
      projectId: created.projectId,
      localDate: created.localDate,
      body: created.body,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
  };
}

export async function deleteDevelopmentLog(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "development_logs")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

// ---------- Milestones ----------

export async function createMilestone(
  db: AppDatabase,
  projectId: string,
  input: { title: string; dueDate?: string | null; now?: Date },
): Promise<{ ok: true; milestone: MilestoneDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(projectId)) return { ok: false, status: 404, error: "项目不存在" };
  const titleCheck = normalizeRequiredText(input.title, "里程碑标题", MAX_PROJECT_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };

  const dueDate = input.dueDate?.trim() || null;
  if (dueDate && !isValidIsoDate(dueDate)) return { ok: false, status: 400, error: "无效的目标日期" };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  const created = await db.transaction(async (tx) => {
    const parent = await tx
      .select({ itemId: projects.itemId })
      .from(projects)
      .where(eq(projects.itemId, projectId))
      .limit(1);
    if (!parent[0]) return null;

    await tx.insert(items).values({ id: itemId, kind: "milestones", createdAt: now });
    const [inserted] = await tx
      .insert(milestones)
      .values({
        itemId,
        projectId,
        title: titleCheck.value,
        dueDate,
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
    await tx.update(projects).set({ updatedAt: now }).where(eq(projects.itemId, projectId));
    return inserted;
  });

  if (!created) return { ok: false, status: 404, error: "项目不存在" };
  return {
    ok: true,
    milestone: {
      id: created.itemId,
      projectId: created.projectId,
      title: created.title,
      dueDate: created.dueDate,
      completedAt: null,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
  };
}

export async function updateMilestone(
  db: AppDatabase,
  id: string,
  input: { title?: string; dueDate?: string | null; done?: boolean; now?: Date },
): Promise<{ ok: true; milestone: MilestoneDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "里程碑不存在" };
  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "里程碑标题", MAX_PROJECT_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  let nextDueDate: string | null | undefined;
  if (input.dueDate !== undefined) {
    const trimmed = input.dueDate?.trim() || null;
    if (trimmed && !isValidIsoDate(trimmed)) return { ok: false, status: 400, error: "无效的目标日期" };
    nextDueDate = trimmed;
  }

  const now = input.now ?? new Date();
  const updated = await db.transaction(async (tx) => {
    const rows = await tx.select().from(milestones).where(eq(milestones.itemId, id)).limit(1);
    const existing = rows[0];
    if (!existing) return null;

    const wasDone = existing.completedAt !== null;
    const willBeDone = input.done !== undefined ? input.done : wasDone;
    const completionChanged = wasDone !== willBeDone;

    // Completing the last milestone NEVER auto-closes the project (docs/PRD.md).
    const [row] = await tx
      .update(milestones)
      .set({
        title: nextTitle ?? existing.title,
        dueDate: nextDueDate !== undefined ? nextDueDate : existing.dueDate,
        completedAt: completionChanged ? (willBeDone ? now : null) : existing.completedAt,
        updatedAt: now,
      })
      .where(eq(milestones.itemId, id))
      .returning();

    if (completionChanged) {
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId: id,
        action: willBeDone ? "completed" : "reopened",
        occurredAt: now,
      });
    }
    return row;
  });

  if (!updated) return { ok: false, status: 404, error: "里程碑不存在" };
  return {
    ok: true,
    milestone: {
      id: updated.itemId,
      projectId: updated.projectId,
      title: updated.title,
      dueDate: updated.dueDate,
      completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },
  };
}

export async function deleteMilestone(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "milestones")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

export async function getProjectsOverview(db: AppDatabase): Promise<ProjectsOverviewDto> {
  const list = await listProjects(db);
  return { projects: list };
}
