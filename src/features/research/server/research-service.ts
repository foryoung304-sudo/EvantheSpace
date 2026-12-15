import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { isPgUniqueViolation } from "@/features/home/server/types";
import { normalizeOptionalText, normalizeRequiredText } from "@/features/learning/server/types";
import type { AppDatabase } from "@/server/db";
import {
  captures,
  datasets,
  datasetVersions,
  type ExperimentState,
  experimentDatasets,
  experimentModels,
  experiments,
  focusItems,
  itemLinks,
  items,
  models,
  modelVersions,
  notes,
  papers,
  projects,
  type ResearchQuestionState,
  researchQuestions,
  timelineEvents,
} from "@/server/db/schema";
import { isValidUuid } from "@/server/storage/files";
import {
  type DatasetDto,
  type DatasetVersionDto,
  type ExperimentDto,
  MAX_RESEARCH_TEXT_LEN,
  MAX_RESEARCH_TITLE_LEN,
  MAX_VERSION_LABEL_LEN,
  type ModelDto,
  type ModelVersionDto,
  normalizeDoi,
  type PaperBacklinkDto,
  type PaperDto,
  type ResearchOverviewDto,
  type ResearchQuestionDto,
} from "./types";

// Allowed experiment state transitions per docs/DATABASE.md
const ALLOWED_EXPERIMENT_TRANSITIONS: Record<ExperimentState, ReadonlySet<ExperimentState>> = {
  planned: new Set<ExperimentState>(["running", "cancelled"]),
  running: new Set<ExperimentState>(["succeeded", "failed", "cancelled"]),
  succeeded: new Set<ExperimentState>(),
  failed: new Set<ExperimentState>(),
  cancelled: new Set<ExperimentState>(),
};

function parseYear(raw: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isInteger(n) || n < 1400 || n > 2200) {
    return { ok: false, error: "发表年份需为 1400–2200 之间的整数" };
  }
  return { ok: true, value: n };
}

function parseParameters(
  raw: unknown,
): { ok: true; value: Record<string, unknown> | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "实验参数必须为 JSON 对象" };
      }
      return { ok: true, value: parsed as Record<string, unknown> };
    } catch {
      return { ok: false, error: "实验参数 JSON 格式无效" };
    }
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return { ok: true, value: raw as Record<string, unknown> };
  }
  return { ok: false, error: "实验参数必须为 JSON 对象" };
}

// ---------- Papers ----------

export async function listPapers(db: AppDatabase): Promise<PaperDto[]> {
  const paperRows = await db
    .select()
    .from(papers)
    .orderBy(desc(papers.updatedAt), desc(papers.itemId));
  if (paperRows.length === 0) return [];

  const paperIds = paperRows.map((p) => p.itemId);
  const linkRows = await db
    .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
    .from(itemLinks)
    .where(inArray(itemLinks.targetId, paperIds));

  const sourceIds = Array.from(new Set(linkRows.map((l) => l.sourceId)));
  const [noteRows, questionRows] = await Promise.all([
    sourceIds.length > 0
      ? db.select().from(notes).where(inArray(notes.itemId, sourceIds))
      : Promise.resolve([]),
    sourceIds.length > 0
      ? db.select().from(researchQuestions).where(inArray(researchQuestions.itemId, sourceIds))
      : Promise.resolve([]),
  ]);
  const noteMap = new Map(noteRows.map((n) => [n.itemId, n]));
  const qMap = new Map(questionRows.map((q) => [q.itemId, q]));

  const backlinksByPaper = new Map<string, PaperBacklinkDto[]>();
  for (const l of linkRows) {
    const arr = backlinksByPaper.get(l.targetId) ?? [];
    const n = noteMap.get(l.sourceId);
    if (n) {
      arr.push({ id: n.itemId, kind: "notes", summary: n.title });
    } else {
      const q = qMap.get(l.sourceId);
      if (q) arr.push({ id: q.itemId, kind: "research_questions", summary: q.title });
    }
    backlinksByPaper.set(l.targetId, arr);
  }

  return paperRows.map((p) => ({
    id: p.itemId,
    title: p.title,
    authors: p.authors,
    publishedYear: p.publishedYear,
    doi: p.doi,
    notes: p.notes,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    backlinks: backlinksByPaper.get(p.itemId) ?? [],
  }));
}

export async function getPaper(db: AppDatabase, id: string): Promise<PaperDto | null> {
  if (!isValidUuid(id)) return null;
  const all = await listPapers(db);
  return all.find((p) => p.id === id) ?? null;
}

export async function createPaper(
  db: AppDatabase,
  input: {
    title: string;
    authors?: string | null;
    publishedYear?: number | string | null;
    doi?: string | null;
    notes?: string | null;
    now?: Date;
  },
): Promise<
  | { ok: true; paper: PaperDto }
  | { ok: false; status: 400 | 409; error: string; existingPaper?: PaperDto }
> {
  const titleCheck = normalizeRequiredText(input.title, "论文标题", MAX_RESEARCH_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const authorsCheck = normalizeOptionalText(input.authors, "作者", 400);
  if (!authorsCheck.ok) return { ok: false, status: 400, error: authorsCheck.error };
  const yearCheck = parseYear(input.publishedYear);
  if (!yearCheck.ok) return { ok: false, status: 400, error: yearCheck.error };
  const notesCheck = normalizeOptionalText(input.notes, "阅读备注", MAX_RESEARCH_TEXT_LEN);
  if (!notesCheck.ok) return { ok: false, status: 400, error: notesCheck.error };

  const { doi, normalizedDoi } = normalizeDoi(input.doi);

  if (normalizedDoi) {
    const dup = await db
      .select({ itemId: papers.itemId })
      .from(papers)
      .where(eq(papers.normalizedDoi, normalizedDoi))
      .limit(1);
    if (dup[0]) {
      const existing = await getPaper(db, dup[0].itemId);
      return {
        ok: false,
        status: 409,
        error: `DOI (${doi}) 已收录，可直接打开已有文献`,
        existingPaper: existing ?? undefined,
      };
    }
  }

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(items).values({ id: itemId, kind: "papers", createdAt: now });
      await tx.insert(papers).values({
        itemId,
        title: titleCheck.value,
        authors: authorsCheck.value,
        publishedYear: yearCheck.value,
        doi,
        normalizedDoi,
        notes: notesCheck.value,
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
  } catch (err) {
    if (isPgUniqueViolation(err) && normalizedDoi) {
      const dup = await db
        .select({ itemId: papers.itemId })
        .from(papers)
        .where(eq(papers.normalizedDoi, normalizedDoi))
        .limit(1);
      const existing = dup[0] ? await getPaper(db, dup[0].itemId) : null;
      return {
        ok: false,
        status: 409,
        error: `DOI (${doi}) 已收录，可直接打开已有文献`,
        existingPaper: existing ?? undefined,
      };
    }
    throw err;
  }

  const created = await getPaper(db, itemId);
  if (!created) return { ok: false, status: 400, error: "论文创建后读取失败" };
  return { ok: true, paper: created };
}

export async function updatePaper(
  db: AppDatabase,
  id: string,
  input: {
    title?: string;
    authors?: string | null;
    publishedYear?: number | string | null;
    doi?: string | null;
    notes?: string | null;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; paper: PaperDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: PaperDto; existingPaper?: PaperDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "论文不存在" };

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "论文标题", MAX_RESEARCH_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  const authorsCheck =
    input.authors !== undefined ? normalizeOptionalText(input.authors, "作者", 400) : null;
  if (authorsCheck && !authorsCheck.ok) return { ok: false, status: 400, error: authorsCheck.error };
  const yearCheck = input.publishedYear !== undefined ? parseYear(input.publishedYear) : null;
  if (yearCheck && !yearCheck.ok) return { ok: false, status: 400, error: yearCheck.error };
  const notesCheck =
    input.notes !== undefined
      ? normalizeOptionalText(input.notes, "阅读备注", MAX_RESEARCH_TEXT_LEN)
      : null;
  if (notesCheck && !notesCheck.ok) return { ok: false, status: 400, error: notesCheck.error };

  const doiInfo = input.doi !== undefined ? normalizeDoi(input.doi) : null;
  if (doiInfo?.normalizedDoi) {
    const dup = await db
      .select({ itemId: papers.itemId })
      .from(papers)
      .where(eq(papers.normalizedDoi, doiInfo.normalizedDoi))
      .limit(1);
    if (dup[0] && dup[0].itemId !== id) {
      const existing = await getPaper(db, dup[0].itemId);
      return {
        ok: false,
        status: 409,
        error: `DOI (${doiInfo.doi}) 与已有论文重复`,
        existingPaper: existing ?? undefined,
      };
    }
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const rows = await tx.select().from(papers).where(eq(papers.itemId, id)).limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };
    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const };
    }
    await tx
      .update(papers)
      .set({
        title: nextTitle ?? existing.title,
        authors: authorsCheck ? authorsCheck.value : existing.authors,
        publishedYear: yearCheck ? yearCheck.value : existing.publishedYear,
        doi: doiInfo ? doiInfo.doi : existing.doi,
        normalizedDoi: doiInfo ? doiInfo.normalizedDoi : existing.normalizedDoi,
        notes: notesCheck ? notesCheck.value : existing.notes,
        updatedAt: now,
      })
      .where(eq(papers.itemId, id));
    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "论文不存在" };
  const latest = await getPaper(db, id);
  if (!latest) return { ok: false, status: 404, error: "论文不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "论文已在别处修改，请核对最新版本", latest };
  }
  return { ok: true, paper: latest };
}

export async function deletePaper(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "papers")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

// ---------- Research Questions ----------

export async function listResearchQuestions(db: AppDatabase): Promise<ResearchQuestionDto[]> {
  const qRows = await db
    .select()
    .from(researchQuestions)
    .orderBy(desc(researchQuestions.updatedAt), desc(researchQuestions.itemId));
  if (qRows.length === 0) return [];

  const qIds = qRows.map((q) => q.itemId);
  const [expRows, outLinks, inLinks] = await Promise.all([
    db.select({ questionId: experiments.questionId }).from(experiments),
    db
      .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
      .from(itemLinks)
      .where(inArray(itemLinks.sourceId, qIds)),
    db
      .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
      .from(itemLinks)
      .where(inArray(itemLinks.targetId, qIds)),
  ]);

  const expCountByQ = new Map<string, number>();
  for (const e of expRows) {
    expCountByQ.set(e.questionId, (expCountByQ.get(e.questionId) ?? 0) + 1);
  }

  const paperIds = Array.from(new Set(outLinks.map((l) => l.targetId)));
  const homeSourceIds = Array.from(new Set(inLinks.map((l) => l.sourceId)));

  const [paperRows, focusRows, captureRows] = await Promise.all([
    paperIds.length > 0
      ? db.select().from(papers).where(inArray(papers.itemId, paperIds))
      : Promise.resolve([]),
    homeSourceIds.length > 0
      ? db.select().from(focusItems).where(inArray(focusItems.itemId, homeSourceIds))
      : Promise.resolve([]),
    homeSourceIds.length > 0
      ? db.select().from(captures).where(inArray(captures.itemId, homeSourceIds))
      : Promise.resolve([]),
  ]);

  const paperMap = new Map(paperRows.map((p) => [p.itemId, p]));
  const focusMap = new Map(focusRows.map((f) => [f.itemId, f]));
  const captureMap = new Map(captureRows.map((c) => [c.itemId, c]));

  const papersByQ = new Map<string, ResearchQuestionDto["linkedPapers"]>();
  for (const l of outLinks) {
    const p = paperMap.get(l.targetId);
    if (!p) continue;
    const arr = papersByQ.get(l.sourceId) ?? [];
    arr.push({ id: p.itemId, title: p.title, doi: p.doi });
    papersByQ.set(l.sourceId, arr);
  }

  const backlinksByQ = new Map<string, ResearchQuestionDto["homeBacklinks"]>();
  for (const l of inLinks) {
    const arr = backlinksByQ.get(l.targetId) ?? [];
    const f = focusMap.get(l.sourceId);
    if (f) {
      arr.push({ id: f.itemId, kind: "focus_items", summary: f.title, localDate: f.localDate });
    } else {
      const c = captureMap.get(l.sourceId);
      if (c) arr.push({ id: c.itemId, kind: "captures", summary: c.body });
    }
    backlinksByQ.set(l.targetId, arr);
  }

  return qRows.map((q) => ({
    id: q.itemId,
    title: q.title,
    description: q.description,
    state: q.state,
    conclusion: q.conclusion,
    experimentCount: expCountByQ.get(q.itemId) ?? 0,
    linkedPapers: papersByQ.get(q.itemId) ?? [],
    homeBacklinks: backlinksByQ.get(q.itemId) ?? [],
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
  }));
}

export async function createResearchQuestion(
  db: AppDatabase,
  input: { title: string; description?: string | null; now?: Date },
): Promise<{ ok: true; question: ResearchQuestionDto } | { ok: false; status: 400; error: string }> {
  const titleCheck = normalizeRequiredText(input.title, "研究问题标题", MAX_RESEARCH_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const descCheck = normalizeOptionalText(input.description, "问题描述", MAX_RESEARCH_TEXT_LEN);
  if (!descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(items).values({ id: itemId, kind: "research_questions", createdAt: now });
    await tx.insert(researchQuestions).values({
      itemId,
      title: titleCheck.value,
      description: descCheck.value,
      state: "open",
      conclusion: null,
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

  const all = await listResearchQuestions(db);
  const created = all.find((q) => q.id === itemId);
  if (!created) return { ok: false, status: 400, error: "研究问题创建后读取失败" };
  return { ok: true, question: created };
}

export async function updateResearchQuestion(
  db: AppDatabase,
  id: string,
  input: {
    title?: string;
    description?: string | null;
    state?: ResearchQuestionState;
    conclusion?: string | null;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; question: ResearchQuestionDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: ResearchQuestionDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "研究问题不存在" };
  if (input.state !== undefined && input.state !== "open" && input.state !== "resolved") {
    return { ok: false, status: 400, error: "无效的问题状态" };
  }

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "研究问题标题", MAX_RESEARCH_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  const descCheck =
    input.description !== undefined
      ? normalizeOptionalText(input.description, "问题描述", MAX_RESEARCH_TEXT_LEN)
      : null;
  if (descCheck && !descCheck.ok) return { ok: false, status: 400, error: descCheck.error };
  const conclusionCheck =
    input.conclusion !== undefined
      ? normalizeOptionalText(input.conclusion, "研究结论", MAX_RESEARCH_TEXT_LEN)
      : null;
  if (conclusionCheck && !conclusionCheck.ok) {
    return { ok: false, status: 400, error: conclusionCheck.error };
  }

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(researchQuestions)
      .where(eq(researchQuestions.itemId, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };
    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const };
    }
    await tx
      .update(researchQuestions)
      .set({
        title: nextTitle ?? existing.title,
        description: descCheck ? descCheck.value : existing.description,
        state: input.state ?? existing.state,
        conclusion: conclusionCheck ? conclusionCheck.value : existing.conclusion,
        updatedAt: now,
      })
      .where(eq(researchQuestions.itemId, id));
    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "研究问题不存在" };
  const all = await listResearchQuestions(db);
  const latest = all.find((q) => q.id === id);
  if (!latest) return { ok: false, status: 404, error: "研究问题不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "研究问题已在别处修改，请核对最新版本", latest };
  }
  return { ok: true, question: latest };
}

export async function deleteResearchQuestion(
  db: AppDatabase,
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string; experimentCount?: number }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "研究问题不存在" };
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: researchQuestions.itemId })
      .from(researchQuestions)
      .where(eq(researchQuestions.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "研究问题不存在" };

    const exps = await tx
      .select({ itemId: experiments.itemId })
      .from(experiments)
      .where(eq(experiments.questionId, id));
    if (exps.length > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该研究问题仍有 ${exps.length} 条实验记录，请先处理或删除相关实验`,
        experimentCount: exps.length,
      };
    }

    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

// ---------- Datasets & Dataset Versions ----------

export async function listDatasets(db: AppDatabase): Promise<DatasetDto[]> {
  const [dsRows, verRows, usageRows] = await Promise.all([
    db.select().from(datasets).orderBy(desc(datasets.createdAt)),
    db.select().from(datasetVersions).orderBy(desc(datasetVersions.createdAt)),
    db.select().from(experimentDatasets),
  ]);

  const usageCount = new Map<string, number>();
  for (const u of usageRows) {
    usageCount.set(u.datasetVersionId, (usageCount.get(u.datasetVersionId) ?? 0) + 1);
  }
  const nameById = new Map(dsRows.map((d) => [d.itemId, d.name]));
  const versionsByDataset = new Map<string, DatasetVersionDto[]>();
  for (const v of verRows) {
    const arr = versionsByDataset.get(v.datasetId) ?? [];
    arr.push({
      id: v.itemId,
      datasetId: v.datasetId,
      datasetName: nameById.get(v.datasetId) ?? "",
      versionLabel: v.versionLabel,
      source: v.source,
      description: v.description,
      lockedByCount: usageCount.get(v.itemId) ?? 0,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    });
    versionsByDataset.set(v.datasetId, arr);
  }

  return dsRows.map((d) => ({
    id: d.itemId,
    name: d.name,
    description: d.description,
    versions: versionsByDataset.get(d.itemId) ?? [],
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  }));
}

export async function createDataset(
  db: AppDatabase,
  input: { name: string; description?: string | null; now?: Date },
): Promise<{ ok: true; dataset: DatasetDto } | { ok: false; status: 400; error: string }> {
  const nameCheck = normalizeRequiredText(input.name, "数据集名称", MAX_RESEARCH_TITLE_LEN);
  if (!nameCheck.ok) return { ok: false, status: 400, error: nameCheck.error };
  const descCheck = normalizeOptionalText(input.description, "数据集说明", MAX_RESEARCH_TEXT_LEN);
  if (!descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(items).values({ id: itemId, kind: "datasets", createdAt: now });
    await tx.insert(datasets).values({
      itemId,
      name: nameCheck.value,
      description: descCheck.value,
      createdAt: now,
      updatedAt: now,
    });
  });

  return {
    ok: true,
    dataset: {
      id: itemId,
      name: nameCheck.value,
      description: descCheck.value,
      versions: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  };
}

export async function deleteDataset(
  db: AppDatabase,
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "数据集不存在" };
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: datasets.itemId })
      .from(datasets)
      .where(eq(datasets.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "数据集不存在" };

    const vers = await tx
      .select({ itemId: datasetVersions.itemId })
      .from(datasetVersions)
      .where(eq(datasetVersions.datasetId, id));
    if (vers.length > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该数据集下仍有 ${vers.length} 个版本，请先删除未使用的版本`,
      };
    }
    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

export async function createDatasetVersion(
  db: AppDatabase,
  datasetId: string,
  input: { versionLabel: string; source?: string | null; description?: string | null; now?: Date },
): Promise<
  { ok: true; version: DatasetVersionDto } | { ok: false; status: 400 | 404 | 409; error: string }
> {
  if (!isValidUuid(datasetId)) return { ok: false, status: 404, error: "数据集不存在" };
  const labelCheck = normalizeRequiredText(input.versionLabel, "版本标识", MAX_VERSION_LABEL_LEN);
  if (!labelCheck.ok) return { ok: false, status: 400, error: labelCheck.error };
  const srcCheck = normalizeOptionalText(input.source, "来源说明", 500);
  if (!srcCheck.ok) return { ok: false, status: 400, error: srcCheck.error };
  const descCheck = normalizeOptionalText(input.description, "版本说明", MAX_RESEARCH_TEXT_LEN);
  if (!descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const parent = await db
    .select()
    .from(datasets)
    .where(eq(datasets.itemId, datasetId))
    .limit(1);
  if (!parent[0]) return { ok: false, status: 404, error: "数据集不存在" };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(items).values({ id: itemId, kind: "dataset_versions", createdAt: now });
      await tx.insert(datasetVersions).values({
        itemId,
        datasetId,
        versionLabel: labelCheck.value,
        source: srcCheck.value,
        description: descCheck.value,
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
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return { ok: false, status: 409, error: `版本 ${labelCheck.value} 已存在，请使用新的版本标识` };
    }
    throw err;
  }

  return {
    ok: true,
    version: {
      id: itemId,
      datasetId,
      datasetName: parent[0].name,
      versionLabel: labelCheck.value,
      source: srcCheck.value,
      description: descCheck.value,
      lockedByCount: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  };
}

export async function updateDatasetVersion(
  db: AppDatabase,
  id: string,
  input: { source?: string | null; description?: string | null; now?: Date },
): Promise<{ ok: true; version: DatasetVersionDto } | { ok: false; status: 400 | 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "数据集版本不存在" };
  const srcCheck =
    input.source !== undefined ? normalizeOptionalText(input.source, "来源说明", 500) : null;
  if (srcCheck && !srcCheck.ok) return { ok: false, status: 400, error: srcCheck.error };
  const descCheck =
    input.description !== undefined
      ? normalizeOptionalText(input.description, "版本说明", MAX_RESEARCH_TEXT_LEN)
      : null;
  if (descCheck && !descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const res = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(datasetVersions)
      .where(eq(datasetVersions.itemId, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };

    const used = await tx
      .select({ experimentId: experimentDatasets.experimentId })
      .from(experimentDatasets)
      .where(eq(experimentDatasets.datasetVersionId, id));
    if (used.length > 0) {
      return { kind: "locked" as const, count: used.length };
    }

    const now = input.now ?? new Date();
    await tx
      .update(datasetVersions)
      .set({
        source: srcCheck ? srcCheck.value : existing.source,
        description: descCheck ? descCheck.value : existing.description,
        updatedAt: now,
      })
      .where(eq(datasetVersions.itemId, id));
    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "数据集版本不存在" };
  if (res.kind === "locked") {
    return {
      ok: false,
      status: 409,
      error: `该数据集版本已被 ${res.count} 次实验绑定，禁止覆盖修改；请发布新版本`,
    };
  }
  const all = await listDatasets(db);
  for (const ds of all) {
    const found = ds.versions.find((v) => v.id === id);
    if (found) return { ok: true, version: found };
  }
  return { ok: false, status: 404, error: "数据集版本不存在" };
}

export async function deleteDatasetVersion(
  db: AppDatabase,
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "数据集版本不存在" };
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: datasetVersions.itemId })
      .from(datasetVersions)
      .where(eq(datasetVersions.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "数据集版本不存在" };

    const used = await tx
      .select({ experimentId: experimentDatasets.experimentId })
      .from(experimentDatasets)
      .where(eq(experimentDatasets.datasetVersionId, id));
    if (used.length > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该数据集版本正被 ${used.length} 次实验使用，禁止删除`,
      };
    }

    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

// ---------- Models & Model Versions ----------

export async function listModels(db: AppDatabase): Promise<ModelDto[]> {
  const [mRows, verRows, usageRows] = await Promise.all([
    db.select().from(models).orderBy(desc(models.createdAt)),
    db.select().from(modelVersions).orderBy(desc(modelVersions.createdAt)),
    db.select().from(experimentModels),
  ]);

  const usageCount = new Map<string, number>();
  for (const u of usageRows) {
    usageCount.set(u.modelVersionId, (usageCount.get(u.modelVersionId) ?? 0) + 1);
  }
  const nameById = new Map(mRows.map((m) => [m.itemId, m.name]));
  const versionsByModel = new Map<string, ModelVersionDto[]>();
  for (const v of verRows) {
    const arr = versionsByModel.get(v.modelId) ?? [];
    arr.push({
      id: v.itemId,
      modelId: v.modelId,
      modelName: nameById.get(v.modelId) ?? "",
      versionLabel: v.versionLabel,
      source: v.source,
      description: v.description,
      lockedByCount: usageCount.get(v.itemId) ?? 0,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    });
    versionsByModel.set(v.modelId, arr);
  }

  return mRows.map((m) => ({
    id: m.itemId,
    name: m.name,
    description: m.description,
    versions: versionsByModel.get(m.itemId) ?? [],
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  }));
}

export async function createModel(
  db: AppDatabase,
  input: { name: string; description?: string | null; now?: Date },
): Promise<{ ok: true; model: ModelDto } | { ok: false; status: 400; error: string }> {
  const nameCheck = normalizeRequiredText(input.name, "模型名称", MAX_RESEARCH_TITLE_LEN);
  if (!nameCheck.ok) return { ok: false, status: 400, error: nameCheck.error };
  const descCheck = normalizeOptionalText(input.description, "模型说明", MAX_RESEARCH_TEXT_LEN);
  if (!descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(items).values({ id: itemId, kind: "models", createdAt: now });
    await tx.insert(models).values({
      itemId,
      name: nameCheck.value,
      description: descCheck.value,
      createdAt: now,
      updatedAt: now,
    });
  });

  return {
    ok: true,
    model: {
      id: itemId,
      name: nameCheck.value,
      description: descCheck.value,
      versions: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  };
}

export async function deleteModel(
  db: AppDatabase,
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "模型不存在" };
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: models.itemId })
      .from(models)
      .where(eq(models.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "模型不存在" };

    const vers = await tx
      .select({ itemId: modelVersions.itemId })
      .from(modelVersions)
      .where(eq(modelVersions.modelId, id));
    if (vers.length > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该模型下仍有 ${vers.length} 个版本，请先删除未使用的版本`,
      };
    }
    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

export async function createModelVersion(
  db: AppDatabase,
  modelId: string,
  input: { versionLabel: string; source?: string | null; description?: string | null; now?: Date },
): Promise<
  { ok: true; version: ModelVersionDto } | { ok: false; status: 400 | 404 | 409; error: string }
> {
  if (!isValidUuid(modelId)) return { ok: false, status: 404, error: "模型不存在" };
  const labelCheck = normalizeRequiredText(input.versionLabel, "版本标识", MAX_VERSION_LABEL_LEN);
  if (!labelCheck.ok) return { ok: false, status: 400, error: labelCheck.error };
  const srcCheck = normalizeOptionalText(input.source, "来源/Commit", 500);
  if (!srcCheck.ok) return { ok: false, status: 400, error: srcCheck.error };
  const descCheck = normalizeOptionalText(input.description, "版本说明", MAX_RESEARCH_TEXT_LEN);
  if (!descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const parent = await db.select().from(models).where(eq(models.itemId, modelId)).limit(1);
  if (!parent[0]) return { ok: false, status: 404, error: "模型不存在" };

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(items).values({ id: itemId, kind: "model_versions", createdAt: now });
      await tx.insert(modelVersions).values({
        itemId,
        modelId,
        versionLabel: labelCheck.value,
        source: srcCheck.value,
        description: descCheck.value,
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
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return { ok: false, status: 409, error: `版本 ${labelCheck.value} 已存在，请使用新的版本标识` };
    }
    throw err;
  }

  return {
    ok: true,
    version: {
      id: itemId,
      modelId,
      modelName: parent[0].name,
      versionLabel: labelCheck.value,
      source: srcCheck.value,
      description: descCheck.value,
      lockedByCount: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
  };
}

export async function updateModelVersion(
  db: AppDatabase,
  id: string,
  input: { source?: string | null; description?: string | null; now?: Date },
): Promise<{ ok: true; version: ModelVersionDto } | { ok: false; status: 400 | 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "模型版本不存在" };
  const srcCheck =
    input.source !== undefined ? normalizeOptionalText(input.source, "来源/Commit", 500) : null;
  if (srcCheck && !srcCheck.ok) return { ok: false, status: 400, error: srcCheck.error };
  const descCheck =
    input.description !== undefined
      ? normalizeOptionalText(input.description, "版本说明", MAX_RESEARCH_TEXT_LEN)
      : null;
  if (descCheck && !descCheck.ok) return { ok: false, status: 400, error: descCheck.error };

  const res = await db.transaction(async (tx) => {
    const rows = await tx.select().from(modelVersions).where(eq(modelVersions.itemId, id)).limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };

    const used = await tx
      .select({ experimentId: experimentModels.experimentId })
      .from(experimentModels)
      .where(eq(experimentModels.modelVersionId, id));
    if (used.length > 0) {
      return { kind: "locked" as const, count: used.length };
    }

    const now = input.now ?? new Date();
    await tx
      .update(modelVersions)
      .set({
        source: srcCheck ? srcCheck.value : existing.source,
        description: descCheck ? descCheck.value : existing.description,
        updatedAt: now,
      })
      .where(eq(modelVersions.itemId, id));
    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "模型版本不存在" };
  if (res.kind === "locked") {
    return {
      ok: false,
      status: 409,
      error: `该模型版本已被 ${res.count} 次实验绑定，禁止覆盖修改；请发布新版本`,
    };
  }
  const all = await listModels(db);
  for (const m of all) {
    const found = m.versions.find((v) => v.id === id);
    if (found) return { ok: true, version: found };
  }
  return { ok: false, status: 404, error: "模型版本不存在" };
}

export async function deleteModelVersion(
  db: AppDatabase,
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "模型版本不存在" };
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ itemId: modelVersions.itemId })
      .from(modelVersions)
      .where(eq(modelVersions.itemId, id))
      .limit(1);
    if (!existing[0]) return { ok: false as const, status: 404 as const, error: "模型版本不存在" };

    const used = await tx
      .select({ experimentId: experimentModels.experimentId })
      .from(experimentModels)
      .where(eq(experimentModels.modelVersionId, id));
    if (used.length > 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `该模型版本正被 ${used.length} 次实验使用，禁止删除`,
      };
    }

    await tx.delete(items).where(eq(items.id, id));
    return { ok: true as const };
  });
}

// ---------- Experiments ----------

export async function listExperiments(db: AppDatabase): Promise<ExperimentDto[]> {
  const expRows = await db
    .select()
    .from(experiments)
    .orderBy(desc(experiments.createdAt), desc(experiments.itemId));
  if (expRows.length === 0) return [];

  const expIds = expRows.map((e) => e.itemId);
  const [qRows, dsRows, dsVerRows, mRows, mVerRows, expDsRows, expMRows, projLinks] =
    await Promise.all([
      db.select().from(researchQuestions),
      db.select().from(datasets),
      db.select().from(datasetVersions),
      db.select().from(models),
      db.select().from(modelVersions),
      db.select().from(experimentDatasets).where(inArray(experimentDatasets.experimentId, expIds)),
      db.select().from(experimentModels).where(inArray(experimentModels.experimentId, expIds)),
      db
        .select({ sourceId: itemLinks.sourceId, targetId: itemLinks.targetId })
        .from(itemLinks)
        .where(inArray(itemLinks.targetId, expIds)),
    ]);

  const qTitle = new Map(qRows.map((q) => [q.itemId, q.title]));
  const dsName = new Map(dsRows.map((d) => [d.itemId, d.name]));
  const dsVerMap = new Map(
    dsVerRows.map((v) => [
      v.itemId,
      { id: v.itemId, assetName: dsName.get(v.datasetId) ?? "", versionLabel: v.versionLabel },
    ]),
  );
  const mName = new Map(mRows.map((m) => [m.itemId, m.name]));
  const mVerMap = new Map(
    mVerRows.map((v) => [
      v.itemId,
      { id: v.itemId, assetName: mName.get(v.modelId) ?? "", versionLabel: v.versionLabel },
    ]),
  );

  const projIds = Array.from(new Set(projLinks.map((l) => l.sourceId)));
  const projRows =
    projIds.length > 0 ? await db.select().from(projects).where(inArray(projects.itemId, projIds)) : [];
  const projMap = new Map(projRows.map((p) => [p.itemId, p.title]));

  const dsByExp = new Map<string, ExperimentDto["datasetVersions"]>();
  for (const row of expDsRows) {
    const meta = dsVerMap.get(row.datasetVersionId);
    if (!meta) continue;
    const arr = dsByExp.get(row.experimentId) ?? [];
    arr.push(meta);
    dsByExp.set(row.experimentId, arr);
  }

  const mByExp = new Map<string, ExperimentDto["modelVersions"]>();
  for (const row of expMRows) {
    const meta = mVerMap.get(row.modelVersionId);
    if (!meta) continue;
    const arr = mByExp.get(row.experimentId) ?? [];
    arr.push(meta);
    mByExp.set(row.experimentId, arr);
  }

  const projByExp = new Map<string, ExperimentDto["linkedProjects"]>();
  for (const l of projLinks) {
    const title = projMap.get(l.sourceId);
    if (!title) continue;
    const arr = projByExp.get(l.targetId) ?? [];
    arr.push({ id: l.sourceId, title });
    projByExp.set(l.targetId, arr);
  }

  return expRows.map((e) => ({
    id: e.itemId,
    questionId: e.questionId,
    questionTitle: qTitle.get(e.questionId) ?? "",
    title: e.title,
    state: e.state,
    protocol: e.protocol,
    parameters: e.parameters,
    result: e.result,
    startedAt: e.startedAt ? e.startedAt.toISOString() : null,
    endedAt: e.endedAt ? e.endedAt.toISOString() : null,
    datasetVersions: dsByExp.get(e.itemId) ?? [],
    modelVersions: mByExp.get(e.itemId) ?? [],
    linkedProjects: projByExp.get(e.itemId) ?? [],
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  }));
}

export async function getExperiment(db: AppDatabase, id: string): Promise<ExperimentDto | null> {
  if (!isValidUuid(id)) return null;
  const all = await listExperiments(db);
  return all.find((e) => e.id === id) ?? null;
}

export async function createExperiment(
  db: AppDatabase,
  input: {
    questionId: string;
    title: string;
    protocol: string;
    parameters?: Record<string, unknown> | string | null;
    datasetVersionIds?: string[];
    modelVersionIds?: string[];
    now?: Date;
  },
): Promise<{ ok: true; experiment: ExperimentDto } | { ok: false; status: 400 | 404; error: string }> {
  if (!isValidUuid(input.questionId)) return { ok: false, status: 400, error: "请选择有效的研究问题" };
  const titleCheck = normalizeRequiredText(input.title, "实验名称", MAX_RESEARCH_TITLE_LEN);
  if (!titleCheck.ok) return { ok: false, status: 400, error: titleCheck.error };
  const protoCheck = normalizeRequiredText(input.protocol, "实验方案", MAX_RESEARCH_TEXT_LEN);
  if (!protoCheck.ok) return { ok: false, status: 400, error: protoCheck.error };
  const paramCheck = parseParameters(input.parameters);
  if (!paramCheck.ok) return { ok: false, status: 400, error: paramCheck.error };

  const dsIds = Array.from(new Set((input.datasetVersionIds ?? []).filter(isValidUuid)));
  const mIds = Array.from(new Set((input.modelVersionIds ?? []).filter(isValidUuid)));

  const now = input.now ?? new Date();
  const itemId = crypto.randomUUID();

  const status = await db.transaction(async (tx) => {
    const q = await tx
      .select({ itemId: researchQuestions.itemId })
      .from(researchQuestions)
      .where(eq(researchQuestions.itemId, input.questionId))
      .limit(1);
    if (!q[0]) return "missing_question" as const;

    if (dsIds.length > 0) {
      const found = await tx
        .select({ itemId: datasetVersions.itemId })
        .from(datasetVersions)
        .where(inArray(datasetVersions.itemId, dsIds));
      if (found.length !== dsIds.length) return "missing_dataset" as const;
    }
    if (mIds.length > 0) {
      const found = await tx
        .select({ itemId: modelVersions.itemId })
        .from(modelVersions)
        .where(inArray(modelVersions.itemId, mIds));
      if (found.length !== mIds.length) return "missing_model" as const;
    }

    await tx.insert(items).values({ id: itemId, kind: "experiments", createdAt: now });
    await tx.insert(experiments).values({
      itemId,
      questionId: input.questionId,
      title: titleCheck.value,
      state: "planned",
      protocol: protoCheck.value,
      parameters: paramCheck.value,
      result: null,
      startedAt: null,
      endedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    for (const dsId of dsIds) {
      await tx.insert(experimentDatasets).values({ experimentId: itemId, datasetVersionId: dsId });
    }
    for (const mId of mIds) {
      await tx.insert(experimentModels).values({ experimentId: itemId, modelVersionId: mId });
    }

    await tx.insert(timelineEvents).values({
      id: crypto.randomUUID(),
      itemId,
      action: "created",
      occurredAt: now,
    });
    return "ok" as const;
  });

  if (status === "missing_question") return { ok: false, status: 404, error: "研究问题不存在" };
  if (status === "missing_dataset") return { ok: false, status: 404, error: "绑定的数据集版本不存在" };
  if (status === "missing_model") return { ok: false, status: 404, error: "绑定的模型版本不存在" };

  const created = await getExperiment(db, itemId);
  if (!created) return { ok: false, status: 404, error: "实验创建后读取失败" };
  return { ok: true, experiment: created };
}

export async function updateExperiment(
  db: AppDatabase,
  id: string,
  input: {
    title?: string;
    protocol?: string;
    parameters?: Record<string, unknown> | string | null;
    datasetVersionIds?: string[];
    modelVersionIds?: string[];
    state?: ExperimentState;
    result?: string | null;
    expectedUpdatedAt?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; experiment: ExperimentDto }
  | { ok: false; status: 400 | 404 | 409; error: string; latest?: ExperimentDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 404, error: "实验不存在" };

  let nextTitle: string | undefined;
  if (input.title !== undefined) {
    const check = normalizeRequiredText(input.title, "实验名称", MAX_RESEARCH_TITLE_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextTitle = check.value;
  }
  let nextProtocol: string | undefined;
  if (input.protocol !== undefined) {
    const check = normalizeRequiredText(input.protocol, "实验方案", MAX_RESEARCH_TEXT_LEN);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    nextProtocol = check.value;
  }
  const paramCheck = input.parameters !== undefined ? parseParameters(input.parameters) : null;
  if (paramCheck && !paramCheck.ok) return { ok: false, status: 400, error: paramCheck.error };
  const resultCheck =
    input.result !== undefined
      ? normalizeOptionalText(input.result, "实验结果/原因", MAX_RESEARCH_TEXT_LEN)
      : null;
  if (resultCheck && !resultCheck.ok) return { ok: false, status: 400, error: resultCheck.error };

  const wantsInputChange =
    nextProtocol !== undefined ||
    paramCheck !== null ||
    input.datasetVersionIds !== undefined ||
    input.modelVersionIds !== undefined;

  const now = input.now ?? new Date();
  const res = await db.transaction(async (tx) => {
    const rows = await tx.select().from(experiments).where(eq(experiments.itemId, id)).limit(1);
    const existing = rows[0];
    if (!existing) return { kind: "not_found" as const };

    if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { kind: "conflict" as const };
    }

    // Lock inputs once experiment has left "planned"
    if (existing.state !== "planned" && wantsInputChange) {
      return { kind: "locked" as const };
    }

    let nextState = existing.state;
    let stateChanged = false;
    if (input.state !== undefined && input.state !== existing.state) {
      if (!ALLOWED_EXPERIMENT_TRANSITIONS[existing.state]?.has(input.state)) {
        return { kind: "bad_transition" as const, from: existing.state, to: input.state };
      }
      nextState = input.state;
      stateChanged = true;
    }

    const nextStartedAt =
      stateChanged && nextState === "running" ? now : existing.startedAt;
    const nextEndedAt =
      stateChanged && (nextState === "succeeded" || nextState === "failed" || nextState === "cancelled")
        ? now
        : existing.endedAt;

    await tx
      .update(experiments)
      .set({
        title: nextTitle ?? existing.title,
        protocol: nextProtocol ?? existing.protocol,
        parameters: paramCheck ? paramCheck.value : existing.parameters,
        state: nextState,
        result: resultCheck ? resultCheck.value : existing.result,
        startedAt: nextStartedAt,
        endedAt: nextEndedAt,
        updatedAt: now,
      })
      .where(eq(experiments.itemId, id));

    if (existing.state === "planned" && input.datasetVersionIds !== undefined) {
      const dsIds = Array.from(new Set(input.datasetVersionIds.filter(isValidUuid)));
      await tx.delete(experimentDatasets).where(eq(experimentDatasets.experimentId, id));
      for (const dsId of dsIds) {
        await tx.insert(experimentDatasets).values({ experimentId: id, datasetVersionId: dsId });
      }
    }
    if (existing.state === "planned" && input.modelVersionIds !== undefined) {
      const mIds = Array.from(new Set(input.modelVersionIds.filter(isValidUuid)));
      await tx.delete(experimentModels).where(eq(experimentModels.experimentId, id));
      for (const mId of mIds) {
        await tx.insert(experimentModels).values({ experimentId: id, modelVersionId: mId });
      }
    }

    if (stateChanged && nextState !== "planned") {
      // Completing an experiment NEVER auto-resolves its research_question (docs/PRD.md).
      await tx.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        itemId: id,
        action: nextState,
        occurredAt: now,
      });
    }

    return { kind: "ok" as const };
  });

  if (res.kind === "not_found") return { ok: false, status: 404, error: "实验不存在" };
  const latest = await getExperiment(db, id);
  if (!latest) return { ok: false, status: 404, error: "实验不存在" };
  if (res.kind === "conflict") {
    return { ok: false, status: 409, error: "实验已在别处修改，请核对最新版本", latest };
  }
  if (res.kind === "locked") {
    return {
      ok: false,
      status: 409,
      error: "实验开始后输入方案、参数与绑定版本已锁定，如需修改请使用「重跑」创建新实验",
      latest,
    };
  }
  if (res.kind === "bad_transition") {
    return {
      ok: false,
      status: 400,
      error: `不允许的实验状态流转：${res.from} -> ${res.to}`,
      latest,
    };
  }
  return { ok: true, experiment: latest };
}

export async function rerunExperiment(
  db: AppDatabase,
  sourceExperimentId: string,
  input: { title?: string; now?: Date } = {},
): Promise<{ ok: true; experiment: ExperimentDto } | { ok: false; status: 400 | 404; error: string }> {
  const source = await getExperiment(db, sourceExperimentId);
  if (!source) return { ok: false, status: 404, error: "原实验不存在" };
  const nextTitle = input.title?.trim() || `${source.title}（重跑）`;
  return createExperiment(db, {
    questionId: source.questionId,
    title: nextTitle.slice(0, MAX_RESEARCH_TITLE_LEN),
    protocol: source.protocol,
    parameters: source.parameters,
    datasetVersionIds: source.datasetVersions.map((v) => v.id),
    modelVersionIds: source.modelVersions.map((v) => v.id),
    now: input.now,
  });
}

export async function deleteExperiment(db: AppDatabase, id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(items)
      .where(and(eq(items.id, id), eq(items.kind, "experiments")))
      .returning({ id: items.id });
    return deleted.length > 0;
  });
}

export async function getResearchOverview(db: AppDatabase): Promise<ResearchOverviewDto> {
  const [paperList, questionList, datasetList, modelList, experimentList] = await Promise.all([
    listPapers(db),
    listResearchQuestions(db),
    listDatasets(db),
    listModels(db),
    listExperiments(db),
  ]);
  return {
    papers: paperList,
    questions: questionList,
    datasets: datasetList,
    models: modelList,
    experiments: experimentList,
  };
}
