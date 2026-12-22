import crypto from "node:crypto";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import {
  MAX_FOCUS_PER_DAY,
  shiftIsoDate,
} from "@/features/home/server/types";
import type { AppDatabase } from "@/server/db";
import {
  focusItems,
  items,
  learningLogs,
  learningPaths,
  learningSteps,
  notes,
  timelineEvents,
} from "@/server/db/schema";
import {
  buildChatGptSyncPrompt,
  LEARNING_IMPORT_SCHEMA_VERSION,
  type LearningPromptContext,
  type NormalizedLearningImportPayload,
  normalizeMatchKey,
  parseLearningImportInput,
} from "./import-schema";

export type ImportOperationKind =
  | "create_path"
  | "reuse_path"
  | "create_step"
  | "complete_step"
  | "create_log"
  | "create_note"
  | "create_focus";

export type ImportOperationStatus =
  | "create"
  | "reuse"
  | "update_status"
  | "duplicate_skip"
  | "conflict_blocked";

export interface ImportPlanItem {
  opId: string;
  kind: ImportOperationKind;
  module: "learning" | "home";
  status: ImportOperationStatus;
  selectable: boolean;
  defaultSelected: boolean;
  dependsOnOpId: string | null;
  title: string;
  subtitle: string | null;
  before: string | null;
  after: string | null;
  reason: string | null;
  warnings: string[];
  existingId: string | null;
}

export interface ImportPreviewSummary {
  total: number;
  creatable: number;
  statusUpdates: number;
  reused: number;
  skippedDuplicates: number;
  blockedConflicts: number;
}

export interface LearningImportPreviewDto {
  schemaVersion: typeof LEARNING_IMPORT_SCHEMA_VERSION;
  planHash: string;
  date: string;
  summary: string | null;
  counts: ImportPreviewSummary;
  operations: ImportPlanItem[];
}

export interface LearningImportCommitResultDto {
  createdPaths: number;
  createdSteps: number;
  completedSteps: number;
  createdLogs: number;
  createdNotes: number;
  createdFocus: number;
  totalApplied: number;
}

interface InternalOpMeta {
  item: ImportPlanItem;
  pathIndex?: number;
  stepIndex?: number;
  logIndex?: number;
  noteIndex?: number;
  focusIndex?: number;
  resolvedPathId?: string | null;
  resolvedStepId?: string | null;
  linkedPathOpId?: string | null;
  linkedStepOpId?: string | null;
  localDate?: string;
}

interface InternalPlan {
  preview: LearningImportPreviewDto;
  opsById: Map<string, InternalOpMeta>;
  payload: NormalizedLearningImportPayload;
}

function snippet(text: string, maxLen = 140): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}…`;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function pickAvailableSlot(usedSlots: number[]): number | null {
  const used = new Set(usedSlots);
  for (let slot = 1; slot <= MAX_FOCUS_PER_DAY; slot++) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

/**
 * Core deterministic diff planner. Runs cleanly against either top-level db or inside a transaction.
 * Never touches Journal or sensitive tables.
 */
async function buildImportPlan(
  db: Pick<AppDatabase, "select">,
  payload: NormalizedLearningImportPayload,
): Promise<InternalPlan> {
  const referencedLogDates = Array.from(new Set(payload.logs.map((l) => l.localDate))).sort();
  const referencedFocusDates = Array.from(
    new Set(payload.dailyFocus.map((f) => f.localDate)),
  ).sort();

  const [existingPaths, existingSteps, existingNotes, existingLogs, existingFocus] =
    await Promise.all([
      db.select().from(learningPaths).orderBy(asc(learningPaths.itemId)),
      db.select().from(learningSteps).orderBy(asc(learningSteps.pathId), asc(learningSteps.position)),
      db.select().from(notes).orderBy(asc(notes.itemId)),
      referencedLogDates.length > 0
        ? db
            .select()
            .from(learningLogs)
            .where(inArray(learningLogs.localDate, referencedLogDates))
            .orderBy(asc(learningLogs.itemId))
        : Promise.resolve([]),
      referencedFocusDates.length > 0
        ? db
            .select()
            .from(focusItems)
            .where(inArray(focusItems.localDate, referencedFocusDates))
            .orderBy(asc(focusItems.localDate), asc(focusItems.slot))
        : Promise.resolve([]),
    ]);

  // Snapshot fingerprint ensures commit rejects stale previews (409) if DB changed concurrently.
  const snapshotFingerprint = sha256Hex(
    JSON.stringify({
      payload,
      paths: existingPaths.map((p) => [p.itemId, p.title, p.goal, p.updatedAt.toISOString()]),
      steps: existingSteps.map((s) => [
        s.itemId,
        s.pathId,
        s.title,
        s.completedAt ? s.completedAt.toISOString() : null,
        s.updatedAt.toISOString(),
      ]),
      notes: existingNotes.map((n) => [n.itemId, n.title, n.updatedAt.toISOString()]),
      logs: existingLogs.map((l) => [
        l.itemId,
        l.localDate,
        l.stepId,
        sha256Hex(normalizeMatchKey(l.body)),
      ]),
      focus: existingFocus.map((f) => [
        f.itemId,
        f.localDate,
        f.slot,
        f.title,
        f.updatedAt.toISOString(),
      ]),
    }),
  );

  const pathByNormTitle = new Map<string, typeof learningPaths.$inferSelect>();
  for (const p of existingPaths) {
    const key = normalizeMatchKey(p.title);
    if (!pathByNormTitle.has(key)) {
      pathByNormTitle.set(key, p);
    }
  }

  const stepsByPathId = new Map<string, Map<string, typeof learningSteps.$inferSelect>>();
  for (const s of existingSteps) {
    let inner = stepsByPathId.get(s.pathId);
    if (!inner) {
      inner = new Map();
      stepsByPathId.set(s.pathId, inner);
    }
    const key = normalizeMatchKey(s.title);
    if (!inner.has(key)) {
      inner.set(key, s);
    }
  }

  const noteByNormTitle = new Map<string, typeof notes.$inferSelect>();
  for (const n of existingNotes) {
    const key = normalizeMatchKey(n.title);
    if (!noteByNormTitle.has(key)) {
      noteByNormTitle.set(key, n);
    }
  }

  const existingLogKeysByDate = new Map<string, Set<string>>();
  for (const l of existingLogs) {
    let set = existingLogKeysByDate.get(l.localDate);
    if (!set) {
      set = new Set();
      existingLogKeysByDate.set(l.localDate, set);
    }
    set.add(normalizeMatchKey(l.body));
  }

  const focusByDate = new Map<
    string,
    { usedCount: number; titles: Set<string>; existingTitles: string[] }
  >();
  for (const f of existingFocus) {
    let entry = focusByDate.get(f.localDate);
    if (!entry) {
      entry = { usedCount: 0, titles: new Set(), existingTitles: [] };
      focusByDate.set(f.localDate, entry);
    }
    entry.usedCount += 1;
    entry.titles.add(normalizeMatchKey(f.title));
    entry.existingTitles.push(f.title);
  }

  const plannedPathOpByKey = new Map<string, string>();
  const plannedStepOpByCompositeKey = new Map<string, string>();
  const operations: ImportPlanItem[] = [];
  const opsById = new Map<string, InternalOpMeta>();

  const pushOp = (meta: InternalOpMeta) => {
    operations.push(meta.item);
    opsById.set(meta.item.opId, meta);
  };

  // 1. Paths & Steps
  for (let i = 0; i < payload.paths.length; i++) {
    const p = payload.paths[i];
    const pKey = normalizeMatchKey(p.title);
    const existingPath = pathByNormTitle.get(pKey) ?? null;
    const pathOpId = `path:${i}`;

    if (!existingPath) {
      plannedPathOpByKey.set(pKey, pathOpId);
      pushOp({
        item: {
          opId: pathOpId,
          kind: "create_path",
          module: "learning",
          status: "create",
          selectable: true,
          defaultSelected: true,
          dependsOnOpId: null,
          title: p.title,
          subtitle: "新建学习路线",
          before: null,
          after: p.goal ? `目标：${p.goal}` : "空目标路线",
          reason: null,
          warnings: [],
          existingId: null,
        },
        pathIndex: i,
        resolvedPathId: null,
      });
    } else {
      const warnings: string[] = [];
      let before: string | null = null;
      let after: string | null = null;
      if (p.goal && normalizeMatchKey(p.goal) !== normalizeMatchKey(existingPath.goal ?? "")) {
        warnings.push("路线已存在：已保留原路线目标，未覆盖 AI 建议目标");
        before = existingPath.goal ? `原目标：${existingPath.goal}` : "原目标：（空）";
        after = `AI 建议（未覆写）：${p.goal}`;
      }
      pushOp({
        item: {
          opId: pathOpId,
          kind: "reuse_path",
          module: "learning",
          status: "reuse",
          selectable: false,
          defaultSelected: false,
          dependsOnOpId: null,
          title: existingPath.title,
          subtitle: "复用已有学习路线",
          before,
          after,
          reason: "匹配到已有同名路线，保持原内容不变",
          warnings,
          existingId: existingPath.itemId,
        },
        pathIndex: i,
        resolvedPathId: existingPath.itemId,
      });
    }

    const existingStepMap = existingPath ? stepsByPathId.get(existingPath.itemId) : undefined;
    for (let j = 0; j < p.steps.length; j++) {
      const s = p.steps[j];
      const sKey = normalizeMatchKey(s.title);
      const existingStep = existingStepMap?.get(sKey) ?? null;
      const stepOpId = `step:${i}:${j}`;
      const completeOpId = `step-done:${i}:${j}`;

      if (!existingStep) {
        plannedStepOpByCompositeKey.set(`${pKey}::${sKey}`, stepOpId);
        pushOp({
          item: {
            opId: stepOpId,
            kind: "create_step",
            module: "learning",
            status: "create",
            selectable: true,
            defaultSelected: true,
            dependsOnOpId: existingPath ? null : pathOpId,
            title: s.title,
            subtitle: `归属路线：${p.title}`,
            before: null,
            after: "新建学习节点（初始未完成）",
            reason: null,
            warnings: [],
            existingId: null,
          },
          pathIndex: i,
          stepIndex: j,
          resolvedPathId: existingPath?.itemId ?? null,
          linkedPathOpId: existingPath ? null : pathOpId,
        });

        if (s.suggestedDone) {
          pushOp({
            item: {
              opId: completeOpId,
              kind: "complete_step",
              module: "learning",
              status: "update_status",
              selectable: true,
              defaultSelected: false,
              dependsOnOpId: stepOpId,
              title: s.title,
              subtitle: `归属路线：${p.title} · 进度确认`,
              before: "未完成",
              after: "标记为已完成",
              reason: "遵循手动进度原则：AI 建议完成默认不勾选，请人工核对后勾选",
              warnings: [],
              existingId: null,
            },
            pathIndex: i,
            stepIndex: j,
            linkedStepOpId: stepOpId,
          });
        }
      } else if (s.suggestedDone && existingStep.completedAt === null) {
        pushOp({
          item: {
            opId: completeOpId,
            kind: "complete_step",
            module: "learning",
            status: "update_status",
            selectable: true,
            defaultSelected: false,
            dependsOnOpId: null,
            title: existingStep.title,
            subtitle: `归属路线：${existingPath?.title ?? p.title} · 进度确认`,
            before: "未完成",
            after: "标记为已完成",
            reason: "遵循手动进度原则：AI 建议完成默认不勾选，请人工核对后勾选",
            warnings: [],
            existingId: existingStep.itemId,
          },
          pathIndex: i,
          stepIndex: j,
          resolvedStepId: existingStep.itemId,
        });
      } else {
        pushOp({
          item: {
            opId: stepOpId,
            kind: "create_step",
            module: "learning",
            status: "duplicate_skip",
            selectable: false,
            defaultSelected: false,
            dependsOnOpId: null,
            title: existingStep.title,
            subtitle: `归属路线：${existingPath?.title ?? p.title}`,
            before: existingStep.completedAt ? "已完成" : "未完成",
            after: null,
            reason: existingStep.completedAt
              ? "该节点已存在且已完成，跳过"
              : "该节点已存在，跳过以防重复",
            warnings: [],
            existingId: existingStep.itemId,
          },
          pathIndex: i,
          stepIndex: j,
          resolvedStepId: existingStep.itemId,
        });
      }
    }
  }

  // Helper to resolve optional pathTitle + stepTitle reference
  const resolveStepReference = (
    pathTitle: string | null,
    stepTitle: string | null,
  ): {
    existingStepId: string | null;
    plannedStepOpId: string | null;
    label: string | null;
    warning: string | null;
  } => {
    if (!stepTitle || !pathTitle) {
      return { existingStepId: null, plannedStepOpId: null, label: null, warning: null };
    }
    const pKey = normalizeMatchKey(pathTitle);
    const sKey = normalizeMatchKey(stepTitle);
    const existingPath = pathByNormTitle.get(pKey);
    const existingStep = existingPath ? stepsByPathId.get(existingPath.itemId)?.get(sKey) : undefined;
    if (existingStep && existingPath) {
      return {
        existingStepId: existingStep.itemId,
        plannedStepOpId: null,
        label: `${existingPath.title} / ${existingStep.title}`,
        warning: null,
      };
    }
    const plannedStepOpId = plannedStepOpByCompositeKey.get(`${pKey}::${sKey}`) ?? null;
    if (plannedStepOpId) {
      return {
        existingStepId: null,
        plannedStepOpId,
        label: `${pathTitle} / ${stepTitle}（将关联本次新建节点）`,
        warning: null,
      };
    }
    return {
      existingStepId: null,
      plannedStepOpId: null,
      label: null,
      warning: `未找到节点「${pathTitle} / ${stepTitle}」，将保存为独立记录`,
    };
  };

  // 2. Learning Logs (append-only, idempotent dedupe on same localDate + normalized body)
  const seenBatchLogKeysByDate = new Map<string, Set<string>>();
  for (let i = 0; i < payload.logs.length; i++) {
    const log = payload.logs[i];
    const logOpId = `log:${i}`;
    const normBody = normalizeMatchKey(log.body);
    const existingForDate = existingLogKeysByDate.get(log.localDate);
    let batchForDate = seenBatchLogKeysByDate.get(log.localDate);
    if (!batchForDate) {
      batchForDate = new Set();
      seenBatchLogKeysByDate.set(log.localDate, batchForDate);
    }

    const isDupExisting = existingForDate?.has(normBody) ?? false;
    const isDupBatch = batchForDate.has(normBody);
    const ref = resolveStepReference(log.pathTitle, log.stepTitle);

    if (isDupExisting || isDupBatch) {
      pushOp({
        item: {
          opId: logOpId,
          kind: "create_log",
          module: "learning",
          status: "duplicate_skip",
          selectable: false,
          defaultSelected: false,
          dependsOnOpId: null,
          title: `${log.localDate} 学习日志`,
          subtitle: ref.label ? `关联节点：${ref.label}` : "独立学习日志",
          before: snippet(log.body),
          after: null,
          reason: isDupExisting
            ? "当日已存在内容相同的学习日志，跳过以防重复"
            : "本次导入中存在重复日志条目，已自动去重",
          warnings: [],
          existingId: null,
        },
        logIndex: i,
        localDate: log.localDate,
      });
      continue;
    }

    batchForDate.add(normBody);
    pushOp({
      item: {
        opId: logOpId,
        kind: "create_log",
        module: "learning",
        status: "create",
        selectable: true,
        defaultSelected: true,
        dependsOnOpId: null,
        title: `${log.localDate} 学习日志`,
        subtitle: ref.label ? `关联节点：${ref.label}` : "独立学习日志",
        before: null,
        after: snippet(log.body, 220),
        reason: null,
        warnings: ref.warning ? [ref.warning] : [],
        existingId: null,
      },
      logIndex: i,
      resolvedStepId: ref.existingStepId,
      linkedStepOpId: ref.plannedStepOpId,
      localDate: log.localDate,
    });
  }

  // 3. Notes (never overwrite existing note with same title)
  for (let i = 0; i < payload.notes.length; i++) {
    const note = payload.notes[i];
    const noteOpId = `note:${i}`;
    const existingNote = noteByNormTitle.get(normalizeMatchKey(note.title)) ?? null;
    const ref = resolveStepReference(note.pathTitle, note.stepTitle);

    if (existingNote) {
      pushOp({
        item: {
          opId: noteOpId,
          kind: "create_note",
          module: "learning",
          status: "conflict_blocked",
          selectable: false,
          defaultSelected: false,
          dependsOnOpId: null,
          title: note.title,
          subtitle: "同名知识笔记已存在（受保护，禁止覆盖）",
          before: `已有正文：${snippet(existingNote.body, 140)}`,
          after: `AI 正文（已拦截）：${snippet(note.body, 140)}`,
          reason: "检测到同名知识笔记，为防止覆盖手写笔记已拦截；如需保留请改标题后再导入",
          warnings: [],
          existingId: existingNote.itemId,
        },
        noteIndex: i,
      });
      continue;
    }

    pushOp({
      item: {
        opId: noteOpId,
        kind: "create_note",
        module: "learning",
        status: "create",
        selectable: true,
        defaultSelected: true,
        dependsOnOpId: null,
        title: note.title,
        subtitle: ref.label ? `关联节点：${ref.label}` : "独立知识笔记",
        before: null,
        after: snippet(note.body, 220),
        reason: null,
        warnings: ref.warning ? [ref.warning] : [],
        existingId: null,
      },
      noteIndex: i,
      resolvedStepId: ref.existingStepId,
      linkedStepOpId: ref.plannedStepOpId,
    });
  }

  // 4. Daily Focus (respect 3-slot cap per day & never overwrite existing focus items)
  for (let i = 0; i < payload.dailyFocus.length; i++) {
    const focus = payload.dailyFocus[i];
    const focusOpId = `focus:${i}`;
    let dayBucket = focusByDate.get(focus.localDate);
    if (!dayBucket) {
      dayBucket = { usedCount: 0, titles: new Set(), existingTitles: [] };
      focusByDate.set(focus.localDate, dayBucket);
    }

    const titleKey = normalizeMatchKey(focus.title);
    if (dayBucket.titles.has(titleKey)) {
      pushOp({
        item: {
          opId: focusOpId,
          kind: "create_focus",
          module: "home",
          status: "duplicate_skip",
          selectable: false,
          defaultSelected: false,
          dependsOnOpId: null,
          title: focus.title,
          subtitle: `${focus.localDate} · 首页每日关注`,
          before: "该日已存在同名关注",
          after: null,
          reason: "该日已有同名关注条目，跳过以防重复",
          warnings: [],
          existingId: null,
        },
        focusIndex: i,
        localDate: focus.localDate,
      });
      continue;
    }

    if (dayBucket.usedCount >= MAX_FOCUS_PER_DAY) {
      pushOp({
        item: {
          opId: focusOpId,
          kind: "create_focus",
          module: "home",
          status: "conflict_blocked",
          selectable: false,
          defaultSelected: false,
          dependsOnOpId: null,
          title: focus.title,
          subtitle: `${focus.localDate} · 首页每日关注（槽位已满）`,
          before: `已有 ${dayBucket.usedCount}/${MAX_FOCUS_PER_DAY} 项：${dayBucket.existingTitles.join(" / ") || "已满"}`,
          after: focus.title,
          reason: `该日关注已达 ${MAX_FOCUS_PER_DAY} 项上限，已保护原有安排，未覆盖`,
          warnings: [],
          existingId: null,
        },
        focusIndex: i,
        localDate: focus.localDate,
      });
      continue;
    }

    dayBucket.usedCount += 1;
    dayBucket.titles.add(titleKey);
    dayBucket.existingTitles.push(focus.title);
    pushOp({
      item: {
        opId: focusOpId,
        kind: "create_focus",
        module: "home",
        status: "create",
        selectable: true,
        defaultSelected: true,
        dependsOnOpId: null,
        title: focus.title,
        subtitle: `${focus.localDate} · 首页每日关注（槽位 ${dayBucket.usedCount}/${MAX_FOCUS_PER_DAY}）`,
        before: null,
        after: `新增至 ${focus.localDate} 每日关注`,
        reason: null,
        warnings: [],
        existingId: null,
      },
      focusIndex: i,
      localDate: focus.localDate,
    });
  }

  const counts: ImportPreviewSummary = {
    total: operations.length,
    creatable: operations.filter((o) => o.status === "create").length,
    statusUpdates: operations.filter((o) => o.status === "update_status").length,
    reused: operations.filter((o) => o.status === "reuse").length,
    skippedDuplicates: operations.filter((o) => o.status === "duplicate_skip").length,
    blockedConflicts: operations.filter((o) => o.status === "conflict_blocked").length,
  };

  return {
    preview: {
      schemaVersion: LEARNING_IMPORT_SCHEMA_VERSION,
      planHash: snapshotFingerprint,
      date: payload.date,
      summary: payload.summary,
      counts,
      operations,
    },
    opsById,
    payload,
  };
}

export async function previewLearningImport(
  db: AppDatabase,
  rawInput: unknown,
  defaultDate: string,
): Promise<
  | { ok: true; preview: LearningImportPreviewDto }
  | { ok: false; status: 400; error: string; issues: string[] }
> {
  const parsed = parseLearningImportInput(rawInput, defaultDate);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error, issues: parsed.issues };
  }
  const plan = await buildImportPlan(db, parsed.payload);
  return { ok: true, preview: plan.preview };
}

export async function commitLearningImport(
  db: AppDatabase,
  input: {
    rawInput: unknown;
    defaultDate: string;
    selectedOpIds: string[];
    expectedPlanHash: string;
    now?: Date;
  },
): Promise<
  | { ok: true; result: LearningImportCommitResultDto }
  | {
      ok: false;
      status: 400 | 409;
      error: string;
      issues?: string[];
      latestPreview?: LearningImportPreviewDto;
    }
> {
  const parsed = parseLearningImportInput(input.rawInput, input.defaultDate);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error, issues: parsed.issues };
  }

  if (!Array.isArray(input.selectedOpIds) || input.selectedOpIds.some((id) => typeof id !== "string")) {
    return { ok: false, status: 400, error: "勾选操作列表格式无效" };
  }
  if (typeof input.expectedPlanHash !== "string" || !input.expectedPlanHash.trim()) {
    return { ok: false, status: 400, error: "缺少预览指纹，请先执行 Diff 预览" };
  }

  const selectedSet = new Set(input.selectedOpIds.map((s) => s.trim()).filter(Boolean));
  if (selectedSet.size === 0) {
    return { ok: false, status: 400, error: "请至少勾选一项要写入的变更" };
  }

  const now = input.now ?? new Date();

  return db.transaction(async (tx) => {
    const plan = await buildImportPlan(tx, parsed.payload);
    if (plan.preview.planHash !== input.expectedPlanHash.trim()) {
      return {
        ok: false as const,
        status: 409 as const,
        error: "数据在预览后已发生变化，请核对最新 Diff 后再次确认提交",
        latestPreview: plan.preview,
      };
    }

    // Validate all requested opIds are selectable & dependencies are satisfied
    for (const opId of selectedSet) {
      const meta = plan.opsById.get(opId);
      if (!meta?.item.selectable) {
        return {
          ok: false as const,
          status: 400 as const,
          error: `操作「${opId}」不可写入或已被安全规则拦截`,
        };
      }
      if (meta.item.dependsOnOpId && !selectedSet.has(meta.item.dependsOnOpId)) {
        const parent = plan.opsById.get(meta.item.dependsOnOpId);
        return {
          ok: false as const,
          status: 400 as const,
          error: `「${meta.item.title}」依赖前置项「${parent?.item.title ?? meta.item.dependsOnOpId}」，请先勾选前置项`,
        };
      }
    }

    const createdPathIdByOp = new Map<string, string>();
    const createdStepIdByOp = new Map<string, string>();
    const counts: LearningImportCommitResultDto = {
      createdPaths: 0,
      createdSteps: 0,
      completedSteps: 0,
      createdLogs: 0,
      createdNotes: 0,
      createdFocus: 0,
      totalApplied: 0,
    };

    // Execute in strict dependency order: paths -> steps -> complete_step -> logs -> notes -> focus
    // 1. Create paths
    for (const op of plan.preview.operations) {
      if (op.kind !== "create_path" || !selectedSet.has(op.opId)) continue;
      const meta = plan.opsById.get(op.opId);
      const sourcePath = meta?.pathIndex !== undefined ? plan.payload.paths[meta.pathIndex] : undefined;
      if (!sourcePath) continue;

      const itemId = crypto.randomUUID();
      await tx.insert(items).values({ id: itemId, kind: "learning_paths", createdAt: now });
      await tx.insert(learningPaths).values({
        itemId,
        title: sourcePath.title,
        goal: sourcePath.goal,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId,
        action: "created",
        occurredAt: now,
      });
      createdPathIdByOp.set(op.opId, itemId);
      counts.createdPaths += 1;
    }

    // 2. Create steps (do NOT emit "created" timeline event per docs/DATABASE.md)
    const nextPosByPathId = new Map<string, number>();
    for (const op of plan.preview.operations) {
      if (op.kind !== "create_step" || op.status !== "create" || !selectedSet.has(op.opId)) continue;
      const meta = plan.opsById.get(op.opId);
      if (meta?.pathIndex === undefined || meta.stepIndex === undefined) continue;
      const sourceStep = plan.payload.paths[meta.pathIndex]?.steps[meta.stepIndex];
      if (!sourceStep) continue;

      const pathId =
        meta.resolvedPathId ??
        (meta.linkedPathOpId ? createdPathIdByOp.get(meta.linkedPathOpId) : undefined);
      if (!pathId) continue;

      let nextPos = nextPosByPathId.get(pathId);
      if (nextPos === undefined) {
        const existingStepPositions = await tx
          .select({ position: learningSteps.position })
          .from(learningSteps)
          .where(eq(learningSteps.pathId, pathId));
        nextPos = existingStepPositions.reduce((acc, s) => Math.max(acc, s.position), 0) + 1;
      }

      const itemId = crypto.randomUUID();
      await tx.insert(items).values({ id: itemId, kind: "learning_steps", createdAt: now });
      await tx.insert(learningSteps).values({
        itemId,
        pathId,
        position: nextPos,
        title: sourceStep.title,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      await tx
        .update(learningPaths)
        .set({ updatedAt: now })
        .where(eq(learningPaths.itemId, pathId));

      nextPosByPathId.set(pathId, nextPos + 1);
      createdStepIdByOp.set(op.opId, itemId);
      counts.createdSteps += 1;
    }

    // 3. Explicit user-checked step completions
    for (const op of plan.preview.operations) {
      if (op.kind !== "complete_step" || !selectedSet.has(op.opId)) continue;
      const meta = plan.opsById.get(op.opId);
      if (!meta) continue;
      const stepId =
        meta.resolvedStepId ??
        (meta.linkedStepOpId ? createdStepIdByOp.get(meta.linkedStepOpId) : undefined);
      if (!stepId) continue;

      const rows = await tx
        .select()
        .from(learningSteps)
        .where(eq(learningSteps.itemId, stepId))
        .limit(1);
      const current = rows[0];
      if (!current || current.completedAt !== null) continue;

      await tx
        .update(learningSteps)
        .set({ completedAt: now, updatedAt: now })
        .where(eq(learningSteps.itemId, stepId));
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId: stepId,
        action: "completed",
        occurredAt: now,
      });
      await tx
        .update(learningPaths)
        .set({ updatedAt: now })
        .where(eq(learningPaths.itemId, current.pathId));
      counts.completedSteps += 1;
    }

    // 4. Create logs (never automatically completes attached step)
    for (const op of plan.preview.operations) {
      if (op.kind !== "create_log" || op.status !== "create" || !selectedSet.has(op.opId)) continue;
      const meta = plan.opsById.get(op.opId);
      if (meta?.logIndex === undefined) continue;
      const sourceLog = plan.payload.logs[meta.logIndex];
      if (!sourceLog) continue;

      const stepId =
        meta.resolvedStepId ??
        (meta.linkedStepOpId ? (createdStepIdByOp.get(meta.linkedStepOpId) ?? null) : null);

      const itemId = crypto.randomUUID();
      await tx.insert(items).values({ id: itemId, kind: "learning_logs", createdAt: now });
      await tx.insert(learningLogs).values({
        itemId,
        stepId,
        localDate: sourceLog.localDate,
        body: sourceLog.body,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId,
        action: "created",
        occurredAt: now,
      });
      counts.createdLogs += 1;
    }

    // 5. Create notes (existing titles already blocked by planner)
    for (const op of plan.preview.operations) {
      if (op.kind !== "create_note" || op.status !== "create" || !selectedSet.has(op.opId)) continue;
      const meta = plan.opsById.get(op.opId);
      if (meta?.noteIndex === undefined) continue;
      const sourceNote = plan.payload.notes[meta.noteIndex];
      if (!sourceNote) continue;

      const stepId =
        meta.resolvedStepId ??
        (meta.linkedStepOpId ? (createdStepIdByOp.get(meta.linkedStepOpId) ?? null) : null);

      const itemId = crypto.randomUUID();
      await tx.insert(items).values({ id: itemId, kind: "notes", createdAt: now });
      await tx.insert(notes).values({
        itemId,
        stepId,
        title: sourceNote.title,
        body: sourceNote.body,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId,
        action: "created",
        occurredAt: now,
      });
      counts.createdNotes += 1;
    }

    // 6. Create daily focus items (re-check open slot inside transaction)
    for (const op of plan.preview.operations) {
      if (op.kind !== "create_focus" || op.status !== "create" || !selectedSet.has(op.opId)) continue;
      const meta = plan.opsById.get(op.opId);
      if (meta?.focusIndex === undefined) continue;
      const sourceFocus = plan.payload.dailyFocus[meta.focusIndex];
      if (!sourceFocus) continue;

      const existingOnDay = await tx
        .select({ slot: focusItems.slot })
        .from(focusItems)
        .where(eq(focusItems.localDate, sourceFocus.localDate));
      const slot = pickAvailableSlot(existingOnDay.map((r) => r.slot));
      if (slot === null) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `${sourceFocus.localDate} 已有 ${MAX_FOCUS_PER_DAY} 项关注，已中止写入以保护原有安排`,
          latestPreview: plan.preview,
        };
      }

      const itemId = crypto.randomUUID();
      await tx.insert(items).values({ id: itemId, kind: "focus_items", createdAt: now });
      await tx.insert(focusItems).values({
        itemId,
        localDate: sourceFocus.localDate,
        slot,
        title: sourceFocus.title,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId,
        action: "created",
        occurredAt: now,
      });
      counts.createdFocus += 1;
    }

    counts.totalApplied =
      counts.createdPaths +
      counts.createdSteps +
      counts.completedSteps +
      counts.createdLogs +
      counts.createdNotes +
      counts.createdFocus;

    return { ok: true as const, result: counts };
  });
}

/**
 * Exports a strictly minimal, non-sensitive context snapshot (ONLY Learning path/step titles
 * and today/tomorrow Focus slot availability — ZERO Journal, ZERO note bodies, ZERO files)
 * along with a ready-to-paste ChatGPT Plus system prompt.
 */
export async function getLearningImportContext(
  db: AppDatabase,
  today: string,
  timeZone: string,
): Promise<{ context: LearningPromptContext; promptText: string }> {
  const tomorrow = shiftIsoDate(today, 1);
  const [pathRows, stepRows, focusRows] = await Promise.all([
    db.select().from(learningPaths).orderBy(asc(learningPaths.createdAt), asc(learningPaths.itemId)),
    db.select().from(learningSteps).orderBy(asc(learningSteps.position)),
    db
      .select()
      .from(focusItems)
      .where(and(gte(focusItems.localDate, today), lte(focusItems.localDate, tomorrow)))
      .orderBy(asc(focusItems.localDate), asc(focusItems.slot)),
  ]);

  const stepsByPath = new Map<string, Array<{ title: string; done: boolean }>>();
  for (const s of stepRows) {
    const arr = stepsByPath.get(s.pathId) ?? [];
    arr.push({ title: s.title, done: s.completedAt !== null });
    stepsByPath.set(s.pathId, arr);
  }

  const upcomingFocusSlots = [today, tomorrow].map((date) => {
    const rows = focusRows.filter((f) => f.localDate === date);
    return {
      date,
      used: rows.length,
      remaining: Math.max(0, MAX_FOCUS_PER_DAY - rows.length),
      titles: rows.map((r) => r.title),
    };
  });

  const context: LearningPromptContext = {
    today,
    timeZone,
    paths: pathRows.map((p) => ({
      title: p.title,
      goal: p.goal,
      steps: stepsByPath.get(p.itemId) ?? [],
    })),
    upcomingFocusSlots,
  };

  return {
    context,
    promptText: buildChatGptSyncPrompt(context),
  };
}
