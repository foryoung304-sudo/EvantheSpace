import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { isValidIsoDate } from "@/features/home/server/types";
import type { AppDatabase } from "@/server/db";
import {
  captures,
  focusItems,
  itemLinks,
  items,
  learningLogs,
  learningPaths,
  learningSteps,
  notes,
  timelineEvents,
} from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import {
  type LearningLogDto,
  type LearningOverviewDto,
  type LearningPathDto,
  type LearningStepDto,
  MAX_LEARNING_BODY_LEN,
  MAX_NOTE_TITLE_LEN,
  MAX_PATH_GOAL_LEN,
  MAX_PATH_TITLE_LEN,
  MAX_STEP_TITLE_LEN,
  type NoteBacklinkDto,
  type NoteDto,
  normalizeOptionalText,
  normalizeRequiredText,
} from "./types";

function toStepDto(row: typeof learningSteps.$inferSelect): LearningStepDto {
  return {
    id: row.itemId,
    pathId: row.pathId,
    position: row.position,
    title: row.title,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildPathDto(
  row: typeof learningPaths.$inferSelect,
  stepRows: Array<typeof learningSteps.$inferSelect>,
): LearningPathDto {
  const steps = stepRows.sort((a, b) => a.position - b.position).map(toStepDto);
  const totalSteps = steps.length;
  const completedSteps = steps.filter((s) => s.completedAt !== null).length;
  return {
    id: row.itemId,
    title: row.title,
    goal: row.goal,
    steps,
    totalSteps,
    completedSteps,
    progressPercent: totalSteps === 0 ? null : Math.round((completedSteps / totalSteps) * 100),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listLearningPaths(db: AppDatabase): Promise<LearningPathDto[]> {
  const [pathRows, stepRows] = await Promise.all([
    db.select().from(learningPaths).orderBy(desc(learningPaths.updatedAt), desc(learningPaths.itemId)),
    db.select().from(learningSteps).orderBy(asc(learningSteps.position)),
  ]);
  const byPath = new Map<string, Array<typeof learningSteps.$inferSelect>>();
  for (const s of stepRows) {
    const arr = byPath.get(s.pathId) ?? [];
    arr.push(s);
    byPath.set(s.pathId, arr);
  }
  return pathRows.map((p) => buildPathDto(p, byPath.get(p.itemId) ?? []));
}

export async function getLearningPath(db: AppDatabase, id: string): Promise<LearningPathDto | null> {
  if (!isValidUuid(id)) return null;
  const rows = await db.select().from(learningPaths).where(eq(learningPaths.itemId, id)).limit(1);
  if (!rows[0]) return null;
  const stepRows = await db
    .select()
    .from(learningSteps)
    .where(eq(learningSteps.pathId, id))
    .orderBy(asc(learningSteps.position));
  return buildPathDto(rows[0], stepRows);
}

export async function createLearningPath(
  db: AppDatabase,
  input: { title: string; goal?: string | null; now?: Date },
): Promise<{ ok: true; path: LearningPathDto } | { ok: false; status: 400; error: string }> {
  const titleCheck = normalizeRequiredText(input.title, "路线标题", MAX_PATH_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const goalCheck = normalizeOptionalText(input.goal, "路线目标", MAX_PATH_GOAL_LEN);
  if (!goalCheck.ok) return { ok: false, status: 400, error: goalCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();

  const row = await db.transaction(async (tx) => {
    await tx.insert(items).values({ id: itemId, kind: "learning_paths", createdAt: now });
    const [inserted] = await tx
      .insert(learningPaths)
      .values({
        itemId,
        title: titleCheck.value,
        goal: goalCheck.value,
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
    return inserted;
  });

  return { ok: true, path: buildPathDto(row, []) };
}

export async function updateLearningPath(
  db: AppDatabase,
  id: string,
  input: { title?: string; goal?: string | null; expectedUpdatedAt?: string; now?: Date },
): Promise<
  | { ok: true; path: LearningPathDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: LearningPathDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "学习路线不存在" };

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "路线标题", MAX_PATH_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }

  let nextGoal: string | null | undefined;
  if (input.goal !== undefined) {
    const check = normalizeOptionalText(input.goal, "路线目标", MAX_PATH_GOAL_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextGoal = check.value;
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(learningPaths)
      .where(eq(learningPaths.itemId, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return { kind: "not_found" as const };
    const stepRows = await tx
      .select()
      .from(learningSteps)
      .where(eq(learningSteps.pathId, id))
      .orderBy(asc(learningSteps.position));

    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const, latest: buildPathDto(existing, stepRows) };
    }

    const [updated] = await tx
      .update(learningPaths)
      .set({
        title: nextTitle ?? existing.title,
        goal: nextGoal !== undefined ? nextGoal : existing.goal,
        updatedAt: now,
      })
      .where(eq(learningPaths.itemId, id))
      .returning();

    return { kind: "ok" as const, path: buildPathDto(updated, stepRows) };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "学习路线不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "路线已在别处更新，请核对最新版本", latest: res.latest };
  }
  return { ok: true, path: res.path };
}

export async function deleteLearningPath(
  db: AppDatabase,
  id: string,
): Promise<
  | { ok: true }
  | { ok: false; status: 404 | 409; error: string; stepCount?: number }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "学习路线不存在" };

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: learningPaths.itemId })
      .from(learningPaths)
      .where(eq(learningPaths.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "学习路线不存在" };

    const steps = await tx
      .select({ itemId: learningSteps.itemId })
      .from(learningSteps)
      .where(eq(learningSteps.pathId, id));
    if (steps.length > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该路线仍有 ${steps.length} 个学习节点，请先删除全部节点后再删除路线`,
        stepCount: steps.length,
      };
    }

    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

export async function createLearningStep(
  db: AppDatabase,
  pathId: string,
  input: { title: string; now?: Date },
): Promise<{ ok: true; step: LearningStepDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(pathId)) return { ok: false, status: 404, error: "学习路线不存在" };
  const titleCheck = normalizeRequiredText(input.title, "节点名称", MAX_STEP_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();

  const row = await db.transaction(async (tx) => {
    const parent = await tx
      .select({ itemId: learningPaths.itemId })
      .from(learningPaths)
      .where(eq(learningPaths.itemId, pathId))
      .limit(1);
    if (!parent[0]) return null;

    const existingSteps = await tx
      .select({ position: learningSteps.position })
      .from(learningSteps)
      .where(eq(learningSteps.pathId, pathId));
    const maxPos = existingSteps.reduce((acc, s) => Math.max(acc, s.position), 0);

    await tx.insert(items).values({ id: itemId, kind: "learning_steps", createdAt: now });
    // Per docs/DATABASE.md: learning_steps does NOT emit a "created" timeline event; only completed/reopened.
    const [inserted] = await tx
      .insert(learningSteps)
      .values({
        itemId,
        pathId,
        position: maxPos + 1,
        title: titleCheck.value,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx
      .update(learningPaths)
      .set({ updatedAt: now })
      .where(eq(learningPaths.itemId, pathId));

    return inserted;
  });

  if (!row) return { ok: false, status: 404, error: "学习路线不存在" };
  return { ok: true, step: toStepDto(row) };
}

export async function updateLearningStep(
  db: AppDatabase,
  id: string,
  input: { title?: string; done?: boolean; expectedUpdatedAt?: string; now?: Date },
): Promise<
  | { ok: true; step: LearningStepDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: LearningStepDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "学习节点不存在" };

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "节点名称", MAX_STEP_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(learningSteps)
      .where(eq(learningSteps.itemId, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return { kind: "not_found" as const };

    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const, latest: toStepDto(existing) };
    }

    const wasDone = existing.completedAt !== null;
    const willBeDone = input.done !== undefined ? input.done : wasDone;
    const completionChanged = wasDone !== willBeDone;
    const titleChanged = nextTitle !== undefined && nextTitle !== existing.title;

    if (!completionChanged && !titleChanged) {
      return { kind: "ok" as const, step: toStepDto(existing) };
    }

    const nextCompletedAt = completionChanged
      ? willBeDone
        ? now
        : null
      : existing.completedAt;

    const [updated] = await tx
      .update(learningSteps)
      .set({
        title: nextTitle ?? existing.title,
        completedAt: nextCompletedAt,
        updatedAt: now,
      })
      .where(eq(learningSteps.itemId, id))
      .returning();

    if (completionChanged) {
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId: id,
        action: willBeDone ? "completed" : "reopened",
        occurredAt: now,
      });
    }

    await tx
      .update(learningPaths)
      .set({ updatedAt: now })
      .where(eq(learningPaths.itemId, existing.pathId));

    return { kind: "ok" as const, step: toStepDto(updated) };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "学习节点不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "节点已在别处更新，请核对最新版本", latest: res.latest };
  }
  return { ok: true, step: res.step };
}

export async function reorderLearningSteps(
  db: AppDatabase,
  pathId: string,
  orderedStepIds: string[],
): Promise<{ ok: true; steps: LearningStepDto[] } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(pathId)) return { ok: false, status: 404, error: "学习路线不存在" };
  if (!Array.isArray(orderedStepIds) || orderedStepIds.some((id) => !isValidUuid(id))) {
    return { ok: false, status: 400, error: "无效的节点排序列表" };
  }

  return db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(learningSteps)
      .where(eq(learningSteps.pathId, pathId))
      .orderBy(asc(learningSteps.position));

    if (existing.length === 0) {
      const parent = await tx
        .select({ itemId: learningPaths.itemId })
        .from(learningPaths)
        .where(eq(learningPaths.itemId, pathId))
        .limit(1);
      if (!parent[0]) return { ok: false as const, status: 404 as const, error: "学习路线不存在" };
      if (orderedStepIds.length === 0) return { ok: true as const, steps: [] };
      return { ok: false as const, status: 400 as const, error: "节点排序列表与当前路线不一致" };
    }

    const existingSet = new Set(existing.map((s) => s.itemId));
    const uniqueInput = new Set(orderedStepIds);
    if (
      uniqueInput.size !== orderedStepIds.length ||
      orderedStepIds.length !== existing.length ||
      orderedStepIds.some((id) => !existingSet.has(id))
    ) {
      return { ok: false as const, status: 400 as const, error: "节点排序列表必须完整包含该路线的所有节点" };
    }

    // Two-phase positive offset avoids UNIQUE(path_id, position) collision in a single transaction.
    await tx
      .update(learningSteps)
      .set({ position: sql`${learningSteps.position} + 1000000` })
      .where(eq(learningSteps.pathId, pathId));

    const now = new Date();
    for (let idx = 0; idx < orderedStepIds.length; idx++) {
      await tx
        .update(learningSteps)
        .set({ position: idx + 1, updatedAt: now })
        .where(and(eq(learningSteps.pathId, pathId), eq(learningSteps.itemId, orderedStepIds[idx])));
    }

    const reordered = await tx
      .select()
      .from(learningSteps)
      .where(eq(learningSteps.pathId, pathId))
      .orderBy(asc(learningSteps.position));

    return { ok: true as const, steps: reordered.map(toStepDto) };
  });
}

export async function deleteLearningStep(
  db: AppDatabase,
  id: string,
  options: { detachDependencies?: boolean } = {},
): Promise<
  | { ok: true }
  | { ok: false; status: 404 | 409; error: string; logCount?: number; noteCount?: number }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "学习节点不存在" };

  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(learningSteps)
      .where(eq(learningSteps.itemId, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return { ok: false as const, status: 404 as const, error: "学习节点不存在" };

    const [attachedLogs, attachedNotes] = await Promise.all([
      tx.select({ itemId: learningLogs.itemId }).from(learningLogs).where(eq(learningLogs.stepId, id)),
      tx.select({ itemId: notes.itemId }).from(notes).where(eq(notes.stepId, id)),
    ]);

    if ((attachedLogs.length > 0 || attachedNotes.length > 0) && !options.detachDependencies) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该节点下仍有 ${attachedLogs.length} 条学习日志和 ${attachedNotes.length} 篇笔记，可先解除关联再删除`,
        logCount: attachedLogs.length,
        noteCount: attachedNotes.length,
      };
    }

    const now = new Date();
    if (attachedLogs.length > 0) {
      await tx
        .update(learningLogs)
        .set({ stepId: null, updatedAt: now })
        .where(eq(learningLogs.stepId, id));
    }
    if (attachedNotes.length > 0) {
      await tx
        .update(notes)
        .set({ stepId: null, updatedAt: now })
        .where(eq(notes.stepId, id));
    }

    await tx.delete(items).where(eq(items.id, id));

    // Compact remaining sibling positions cleanly
    const siblings = await tx
      .select({ itemId: learningSteps.itemId })
      .from(learningSteps)
      .where(eq(learningSteps.pathId, existing.pathId))
      .orderBy(asc(learningSteps.position));

    if (siblings.length > 0) {
      await tx
        .update(learningSteps)
        .set({ position: sql`${learningSteps.position} + 1000000` })
        .where(eq(learningSteps.pathId, existing.pathId));
      for (let idx = 0; idx < siblings.length; idx++) {
        await tx
          .update(learningSteps)
          .set({ position: idx + 1 })
          .where(eq(learningSteps.itemId, siblings[idx].itemId));
      }
    }

    await tx
      .update(learningPaths)
      .set({ updatedAt: now })
      .where(eq(learningPaths.itemId, existing.pathId));

    return { ok: true as const };
  });
}

async function buildStepLookup(db: AppDatabase) {
  const [stepRows, pathRows] = await Promise.all([
    db.select().from(learningSteps),
    db.select().from(learningPaths),
  ]);
  const pathTitleById = new Map(pathRows.map((p) => [p.itemId, p.title]));
  return new Map(
    stepRows.map((s) => [
      s.itemId,
      {
        title: s.title,
        pathId: s.pathId,
        pathTitle: pathTitleById.get(s.pathId) ?? null,
      },
    ]),
  );
}

export async function listLearningLogs(
  db: AppDatabase,
  options: { stepId?: string; localDate?: string } = {},
): Promise<LearningLogDto[]> {
  const conditions = [];
  if (options.stepId && isValidUuid(options.stepId)) {
    conditions.push(eq(learningLogs.stepId, options.stepId));
  }
  if (options.localDate && isValidIsoDate(options.localDate)) {
    conditions.push(eq(learningLogs.localDate, options.localDate));
  }

  const [rows, stepLookup] = await Promise.all([
    conditions.length > 0
      ? db
          .select()
          .from(learningLogs)
          .where(and(...conditions))
          .orderBy(desc(learningLogs.localDate), desc(learningLogs.createdAt))
      : db
          .select()
          .from(learningLogs)
          .orderBy(desc(learningLogs.localDate), desc(learningLogs.createdAt)),
    buildStepLookup(db),
  ]);

  return rows.map((row) => {
    const stepMeta = row.stepId ? stepLookup.get(row.stepId) : undefined;
    return {
      id: row.itemId,
      stepId: row.stepId,
      stepTitle: stepMeta?.title ?? null,
      pathId: stepMeta?.pathId ?? null,
      pathTitle: stepMeta?.pathTitle ?? null,
      localDate: row.localDate,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export async function getLearningLog(db: AppDatabase, id: string): Promise<LearningLogDto | null> {
  if (!isValidUuid(id)) return null;
  const rows = await db.select().from(learningLogs).where(eq(learningLogs.itemId, id)).limit(1);
  if (!rows[0]) return null;
  const stepLookup = await buildStepLookup(db);
  const row = rows[0];
  const stepMeta = row.stepId ? stepLookup.get(row.stepId) : undefined;
  return {
    id: row.itemId,
    stepId: row.stepId,
    stepTitle: stepMeta?.title ?? null,
    pathId: stepMeta?.pathId ?? null,
    pathTitle: stepMeta?.pathTitle ?? null,
    localDate: row.localDate,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createLearningLog(
  db: AppDatabase,
  input: { localDate: string; body: string; stepId?: string | null; now?: Date },
): Promise<{ ok: true; log: LearningLogDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidIsoDate(input.localDate)) {
    return { ok: false, status: 400, error: "无效的日志日期" };
  }
  const bodyCheck = normalizeRequiredText(input.body, "日志内容", MAX_LEARNING_BODY_LEN);
  if (!bodyCheck.ok) return { ok: false, status: 400, error: bodyCheck.error };

  const stepId = input.stepId ? input.stepId.trim() : null;
  if (stepId && !isValidUuid(stepId)) {
    return { ok: false, status: 400, error: "无效的学习节点标识" };
  }

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();

  const created = await db.transaction(async (tx) => {
    if (stepId) {
      const stepExists = await tx
        .select({ itemId: learningSteps.itemId })
        .from(learningSteps)
        .where(eq(learningSteps.itemId, stepId))
        .limit(1);
      if (!stepExists[0]) return null;
    }

    await tx.insert(items).values({ id: itemId, kind: "learning_logs", createdAt: now });
    // Writing a log NEVER automatically completes the attached learning_step (docs/PRD.md).
    const [inserted] = await tx
      .insert(learningLogs)
      .values({
        itemId,
        stepId,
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
    return inserted;
  });

  if (!created) return { ok: false, status: 404, error: "关联的学习节点不存在" };
  const hydrated = await getLearningLog(db, created.itemId);
  if (!hydrated) return { ok: false, status: 404, error: "学习日志创建后读取失败" };
  return { ok: true, log: hydrated };
}

export async function updateLearningLog(
  db: AppDatabase,
  id: string,
  input: {
    localDate?: string;
    body?: string;
    stepId?: string | null;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; log: LearningLogDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: LearningLogDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "学习日志不存在" };

  if (input.localDate !== undefined && !isValidIsoDate(input.localDate)) {
    return { ok: false, status: 400, error: "无效的日志日期" };
  }
  let nextBody: string | undefined;
  if (input.body !== undefined) {
    const check = normalizeRequiredText(input.body, "日志内容", MAX_LEARNING_BODY_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextBody = check.value;
  }
  if (input.stepId && !isValidUuid(input.stepId)) {
    return { ok: false, status: 400, error: "无效的学习节点标识" };
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(learningLogs)
      .where(eq(learningLogs.itemId, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return { kind: "not_found" as const };

    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const };
    }

    if (input.stepId) {
      const stepExists = await tx
        .select({ itemId: learningSteps.itemId })
        .from(learningSteps)
        .where(eq(learningSteps.itemId, input.stepId))
        .limit(1);
      if (!stepExists[0]) return { kind: "missing_step" as const };
    }

    await tx
      .update(learningLogs)
      .set({
        localDate: input.localDate ?? existing.localDate,
        body: nextBody ?? existing.body,
        stepId: input.stepId !== undefined ? input.stepId : existing.stepId,
        updatedAt: now,
      })
      .where(eq(learningLogs.itemId, id));

    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "学习日志不存在" };
  if (res.kind === "missing_step") return { ok: false, status: 404, error: "关联的学习节点不存在" };
  const latest = await getLearningLog(db, id);
  if (!latest) return { ok: false, status: 404, error: "学习日志不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "日志已在别处修改，请核对最新版本", latest };
  }
  return { ok: true, log: latest };
}

export async function deleteLearningLog(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "learning_logs")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

async function loadNoteBacklinks(db: AppDatabase, noteIds: string[]): Promise<Map<string, NoteBacklinkDto[]>> {
  const result = new Map<string, NoteBacklinkDto[]>();
  if (noteIds.length === 0) return result;

  const linkRows = await db
    .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
    .from(itemLinks)
    .where(inArray(itemLinks.targetId, noteIds));

  if (linkRows.length === 0) return result;

  const sourceIds = Array.from(new Set(linkRows.map((l) => l.sourceId)));
  const [focusRows, captureRows] = await Promise.all([
    db.select().from(focusItems).where(inArray(focusItems.itemId, sourceIds)),
    db.select().from(captures).where(inArray(captures.itemId, sourceIds)),
  ]);

  const focusMap = new Map(focusRows.map((f) => [f.itemId, f]));
  const captureMap = new Map(captureRows.map((c) => [c.itemId, c]));

  for (const link of linkRows) {
    const list = result.get(link.targetId) ?? [];
    const f = focusMap.get(link.sourceId);
    if (f) {
      list.push({
        id: f.itemId,
        kind: "focus_items",
        summary: f.title,
        localDate: f.localDate,
      });
    } else {
      const c = captureMap.get(link.sourceId);
      if (c) {
        list.push({
          id: c.itemId,
          kind: "captures",
          summary: c.body,
        });
      }
    }
    result.set(link.targetId, list);
  }
  return result;
}

export async function listNotes(
  db: AppDatabase,
  options: { stepId?: string; includeBacklinks?: boolean } = {},
): Promise<NoteDto[]> {
  const [rows, stepLookup] = await Promise.all([
    options.stepId && isValidUuid(options.stepId)
      ? db
          .select()
          .from(notes)
          .where(eq(notes.stepId, options.stepId))
          .orderBy(desc(notes.updatedAt), desc(notes.itemId))
      : db.select().from(notes).orderBy(desc(notes.updatedAt), desc(notes.itemId)),
    buildStepLookup(db),
  ]);

  const backlinksMap = options.includeBacklinks
    ? await loadNoteBacklinks(
        db,
        rows.map((r) => r.itemId),
      )
    : null;

  return rows.map((row) => {
    const stepMeta = row.stepId ? stepLookup.get(row.stepId) : undefined;
    return {
      id: row.itemId,
      stepId: row.stepId,
      stepTitle: stepMeta?.title ?? null,
      pathId: stepMeta?.pathId ?? null,
      pathTitle: stepMeta?.pathTitle ?? null,
      title: row.title,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      ...(backlinksMap ? { backlinks: backlinksMap.get(row.itemId) ?? [] } : {}),
    };
  });
}

export async function getNoteWithBacklinks(db: AppDatabase, id: string): Promise<NoteDto | null> {
  if (!isValidUuid(id)) return null;
  const rows = await db.select().from(notes).where(eq(notes.itemId, id)).limit(1);
  if (!rows[0]) return null;
  const [stepLookup, backlinksMap] = await Promise.all([
    buildStepLookup(db),
    loadNoteBacklinks(db, [id]),
  ]);
  const row = rows[0];
  const stepMeta = row.stepId ? stepLookup.get(row.stepId) : undefined;
  return {
    id: row.itemId,
    stepId: row.stepId,
    stepTitle: stepMeta?.title ?? null,
    pathId: stepMeta?.pathId ?? null,
    pathTitle: stepMeta?.pathTitle ?? null,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    backlinks: backlinksMap.get(id) ?? [],
  };
}

export async function createNote(
  db: AppDatabase,
  input: { title: string; body: string; stepId?: string | null; now?: Date },
): Promise<{ ok: true; note: NoteDto } | { ok: false; status: 400 | 404; error: string }> {
  const titleCheck = normalizeRequiredText(input.title, "笔记标题", MAX_NOTE_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const bodyCheck = normalizeRequiredText(input.body, "笔记正文", MAX_LEARNING_BODY_LEN);
  if (!bodyCheck.ok) return { ok: false, status: 400, error: bodyCheck.error };

  const stepId = input.stepId ? input.stepId.trim() : null;
  if (stepId && !isValidUuid(stepId)) {
    return { ok: false, status: 400, error: "无效的学习节点标识" };
  }

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();

  const created = await db.transaction(async (tx) => {
    if (stepId) {
      const stepExists = await tx
        .select({ itemId: learningSteps.itemId })
        .from(learningSteps)
        .where(eq(learningSteps.itemId, stepId))
        .limit(1);
      if (!stepExists[0]) return null;
    }

    await tx.insert(items).values({ id: itemId, kind: "notes", createdAt: now });
    const [inserted] = await tx
      .insert(notes)
      .values({
        itemId,
        stepId,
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
    return inserted;
  });

  if (!created) return { ok: false, status: 404, error: "关联的学习节点不存在" };
  const hydrated = await getNoteWithBacklinks(db, created.itemId);
  if (!hydrated) return { ok: false, status: 404, error: "知识笔记创建后读取失败" };
  return { ok: true, note: hydrated };
}

export async function updateNote(
  db: AppDatabase,
  id: string,
  input: {
    title?: string;
    body?: string;
    stepId?: string | null;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; note: NoteDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: NoteDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "知识笔记不存在" };

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "笔记标题", MAX_NOTE_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  let nextBody: string | undefined;
  if (input.body !== undefined) {
    const check = normalizeRequiredText(input.body, "笔记正文", MAX_LEARNING_BODY_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextBody = check.value;
  }
  if (input.stepId && !isValidUuid(input.stepId)) {
    return { ok: false, status: 400, error: "无效的学习节点标识" };
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const existingRows = await tx.select().from(notes).where(eq(notes.itemId, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) return { kind: "not_found" as const };

    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const };
    }

    if (input.stepId) {
      const stepExists = await tx
        .select({ itemId: learningSteps.itemId })
        .from(learningSteps)
        .where(eq(learningSteps.itemId, input.stepId))
        .limit(1);
      if (!stepExists[0]) return { kind: "missing_step" as const };
    }

    await tx
      .update(notes)
      .set({
        title: nextTitle ?? existing.title,
        body: nextBody ?? existing.body,
        stepId: input.stepId !== undefined ? input.stepId : existing.stepId,
        updatedAt: now,
      })
      .where(eq(notes.itemId, id));

    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "知识笔记不存在" };
  if (res.kind === "missing_step") return { ok: false, status: 404, error: "关联的学习节点不存在" };
  const latest = await getNoteWithBacklinks(db, id);
  if (!latest) return { ok: false, status: 404, error: "知识笔记不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "笔记已在别处修改，请核对最新版本", latest };
  }
  return { ok: true, note: latest };
}

export async function deleteNote(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "notes")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

export async function getLearningOverview(db: AppDatabase): Promise<LearningOverviewDto> {
  const [paths, logs, allNotes] = await Promise.all([
    listLearningPaths(db),
    listLearningLogs(db),
    listNotes(db, { includeBacklinks: true }),
  ]);
  return { paths, logs, notes: allNotes };
}
