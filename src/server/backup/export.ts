import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { CURRENT_SCHEMA_VERSION } from "../db/migrate";
import {
  architectureRecords,
  captures,
  datasets,
  datasetVersions,
  developmentLogs,
  experimentDatasets,
  experimentModels,
  experiments,
  files,
  focusItems,
  itemLinks,
  items,
  journalEntries,
  learningLogs,
  learningPaths,
  learningSteps,
  milestones,
  models,
  modelVersions,
  notes,
  owners,
  papers,
  projects,
  researchQuestions,
  timelineEvents,
  toolFavorites,
} from "../db/schema";
import { resolveSafeStoragePath, sha256Hex } from "../storage/files";
import { decryptEnvelope, encryptEnvelope } from "./crypto";

export interface PortableFileManifestEntry {
  id: string;
  itemId: string | null;
  journalEntryId: string | null;
  originalName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  relativePath: string;
}

export interface PortableBundlePayload {
  kind: "portable_export";
  formatVersion: 5;
  schemaVersion: string;
  exportedAt: string;
  includesJournalNotice: true;
  owner: {
    timeZone: string;
  };
  counts: {
    items: number;
    focusItems: number;
    captures: number;
    toolFavorites: number;
    learningPaths: number;
    learningSteps: number;
    learningLogs: number;
    notes: number;
    papers: number;
    researchQuestions: number;
    datasets: number;
    datasetVersions: number;
    models: number;
    modelVersions: number;
    experiments: number;
    experimentDatasets: number;
    experimentModels: number;
    projects: number;
    architectureRecords: number;
    developmentLogs: number;
    milestones: number;
    journalEntries: number;
    itemLinks: number;
    timelineEvents: number;
    files: number;
  };
  items: Array<{ id: string; kind: string; createdAt: string }>;
  focusItems: Array<{
    itemId: string;
    localDate: string;
    slot: number;
    title: string;
    completedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  captures: Array<{
    itemId: string;
    body: string;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  toolFavorites: Array<{ toolKey: string; createdAt: string }>;
  learningPaths: Array<{
    itemId: string;
    title: string;
    goal: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  learningSteps: Array<{
    itemId: string;
    pathId: string;
    position: number;
    title: string;
    completedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  learningLogs: Array<{
    itemId: string;
    stepId: string | null;
    localDate: string;
    body: string;
    createdAt: string;
    updatedAt: string;
  }>;
  notes: Array<{
    itemId: string;
    stepId: string | null;
    title: string;
    body: string;
    createdAt: string;
    updatedAt: string;
  }>;
  papers: Array<{
    itemId: string;
    title: string;
    authors: string | null;
    publishedYear: number | null;
    doi: string | null;
    normalizedDoi: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  researchQuestions: Array<{
    itemId: string;
    title: string;
    description: string | null;
    state: string;
    conclusion: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  datasets: Array<{
    itemId: string;
    name: string;
    description: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  datasetVersions: Array<{
    itemId: string;
    datasetId: string;
    versionLabel: string;
    source: string | null;
    description: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  models: Array<{
    itemId: string;
    name: string;
    description: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  modelVersions: Array<{
    itemId: string;
    modelId: string;
    versionLabel: string;
    source: string | null;
    description: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  experiments: Array<{
    itemId: string;
    questionId: string;
    title: string;
    state: string;
    protocol: string;
    parameters: Record<string, unknown> | null;
    result: string | null;
    startedAt: string | null;
    endedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  experimentDatasets: Array<{ experimentId: string; datasetVersionId: string }>;
  experimentModels: Array<{ experimentId: string; modelVersionId: string }>;
  projects: Array<{
    itemId: string;
    title: string;
    summary: string | null;
    state: string;
    createdAt: string;
    updatedAt: string;
  }>;
  architectureRecords: Array<{
    itemId: string;
    projectId: string;
    title: string;
    body: string;
    createdAt: string;
    updatedAt: string;
  }>;
  developmentLogs: Array<{
    itemId: string;
    projectId: string;
    localDate: string;
    body: string;
    createdAt: string;
    updatedAt: string;
  }>;
  milestones: Array<{
    itemId: string;
    projectId: string;
    title: string;
    dueDate: string | null;
    completedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  journalEntries: Array<{
    id: string;
    kind: string;
    localDate: string;
    body: string;
    mood: string | null;
    musicTitle: string | null;
    musicArtist: string | null;
    unlockAt: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  itemLinks: Array<{ sourceId: string; targetId: string; createdAt: string }>;
  timelineEvents: Array<{ id: string; itemId: string; action: string; occurredAt: string }>;
  files: PortableFileManifestEntry[];
  blobsBase64: Record<string, string>;
}

export async function createPortableExport(
  db: AppDatabase,
  storageDir: string,
  outputPath: string,
  passphrase: string,
): Promise<{ outputPath: string; itemCount: number; fileCount: number; sha256: string }> {
  const ownerRows = await db
    .select({ timeZone: owners.timeZone })
    .from(owners)
    .where(eq(owners.id, 1))
    .limit(1);
  if (ownerRows.length === 0) {
    throw new Error("所有者账户尚未初始化，无法导出");
  }

  const [
    itemRows,
    focusRows,
    captureRows,
    favoriteRows,
    pathRows,
    stepRows,
    logRows,
    noteRows,
    paperRows,
    questionRows,
    datasetRows,
    datasetVerRows,
    modelRows,
    modelVerRows,
    experimentRows,
    expDatasetRows,
    expModelRows,
    projectRows,
    archRows,
    devLogRows,
    milestoneRows,
    journalRows,
    linkRows,
    eventRows,
    readyFileRows,
  ] = await Promise.all([
    db.select().from(items),
    db.select().from(focusItems),
    db.select().from(captures),
    db.select().from(toolFavorites),
    db.select().from(learningPaths),
    db.select().from(learningSteps),
    db.select().from(learningLogs),
    db.select().from(notes),
    db.select().from(papers),
    db.select().from(researchQuestions),
    db.select().from(datasets),
    db.select().from(datasetVersions),
    db.select().from(models),
    db.select().from(modelVersions),
    db.select().from(experiments),
    db.select().from(experimentDatasets),
    db.select().from(experimentModels),
    db.select().from(projects),
    db.select().from(architectureRecords),
    db.select().from(developmentLogs),
    db.select().from(milestones),
    db.select().from(journalEntries),
    db.select().from(itemLinks),
    db.select().from(timelineEvents),
    db.select().from(files).where(eq(files.state, "ready")),
  ]);

  const fileManifest: PortableFileManifestEntry[] = [];
  const blobsBase64: Record<string, string> = {};

  for (const f of readyFileRows) {
    if (Boolean(f.itemId) === Boolean(f.journalEntryId)) {
      throw new Error(`就绪文件父对象归属不合法: ${f.id}`);
    }
    const diskPath = resolveSafeStoragePath(storageDir, f.storageKey);
    if (!fs.existsSync(diskPath)) {
      throw new Error(`导出中止：缺失就绪原件 ${f.id}`);
    }
    const bytes = fs.readFileSync(diskPath);
    if (bytes.length !== f.byteSize || sha256Hex(bytes) !== f.sha256) {
      throw new Error(`导出中止：原件校验和不一致 ${f.id}`);
    }
    const relativePath = `files/${f.id}`;
    fileManifest.push({
      id: f.id,
      itemId: f.itemId,
      journalEntryId: f.journalEntryId,
      originalName: f.originalName,
      mediaType: f.mediaType,
      byteSize: f.byteSize,
      sha256: f.sha256,
      relativePath,
    });
    blobsBase64[relativePath] = bytes.toString("base64");
  }

  // Strictly exclude password_hash, sessions, secrets, staged/pending_delete files.
  // Explicitly includes ALL Journal entries (including sealed future letters) and private photos.
  const payload: PortableBundlePayload = {
    kind: "portable_export",
    formatVersion: 5,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    includesJournalNotice: true,
    owner: { timeZone: ownerRows[0].timeZone },
    counts: {
      items: itemRows.length,
      focusItems: focusRows.length,
      captures: captureRows.length,
      toolFavorites: favoriteRows.length,
      learningPaths: pathRows.length,
      learningSteps: stepRows.length,
      learningLogs: logRows.length,
      notes: noteRows.length,
      papers: paperRows.length,
      researchQuestions: questionRows.length,
      datasets: datasetRows.length,
      datasetVersions: datasetVerRows.length,
      models: modelRows.length,
      modelVersions: modelVerRows.length,
      experiments: experimentRows.length,
      experimentDatasets: expDatasetRows.length,
      experimentModels: expModelRows.length,
      projects: projectRows.length,
      architectureRecords: archRows.length,
      developmentLogs: devLogRows.length,
      milestones: milestoneRows.length,
      journalEntries: journalRows.length,
      itemLinks: linkRows.length,
      timelineEvents: eventRows.length,
      files: fileManifest.length,
    },
    items: itemRows.map((i) => ({ id: i.id, kind: i.kind, createdAt: i.createdAt.toISOString() })),
    focusItems: focusRows.map((f) => ({
      itemId: f.itemId,
      localDate: f.localDate,
      slot: f.slot,
      title: f.title,
      completedAt: f.completedAt ? f.completedAt.toISOString() : null,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    })),
    captures: captureRows.map((c) => ({
      itemId: c.itemId,
      body: c.body,
      archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
    toolFavorites: favoriteRows.map((fav) => ({
      toolKey: fav.toolKey,
      createdAt: fav.createdAt.toISOString(),
    })),
    learningPaths: pathRows.map((p) => ({
      itemId: p.itemId,
      title: p.title,
      goal: p.goal,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    learningSteps: stepRows.map((s) => ({
      itemId: s.itemId,
      pathId: s.pathId,
      position: s.position,
      title: s.title,
      completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    })),
    learningLogs: logRows.map((l) => ({
      itemId: l.itemId,
      stepId: l.stepId,
      localDate: l.localDate,
      body: l.body,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    })),
    notes: noteRows.map((n) => ({
      itemId: n.itemId,
      stepId: n.stepId,
      title: n.title,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    })),
    papers: paperRows.map((p) => ({
      itemId: p.itemId,
      title: p.title,
      authors: p.authors,
      publishedYear: p.publishedYear,
      doi: p.doi,
      normalizedDoi: p.normalizedDoi,
      notes: p.notes,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    researchQuestions: questionRows.map((q) => ({
      itemId: q.itemId,
      title: q.title,
      description: q.description,
      state: q.state,
      conclusion: q.conclusion,
      createdAt: q.createdAt.toISOString(),
      updatedAt: q.updatedAt.toISOString(),
    })),
    datasets: datasetRows.map((d) => ({
      itemId: d.itemId,
      name: d.name,
      description: d.description,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    datasetVersions: datasetVerRows.map((dv) => ({
      itemId: dv.itemId,
      datasetId: dv.datasetId,
      versionLabel: dv.versionLabel,
      source: dv.source,
      description: dv.description,
      createdAt: dv.createdAt.toISOString(),
      updatedAt: dv.updatedAt.toISOString(),
    })),
    models: modelRows.map((m) => ({
      itemId: m.itemId,
      name: m.name,
      description: m.description,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    })),
    modelVersions: modelVerRows.map((mv) => ({
      itemId: mv.itemId,
      modelId: mv.modelId,
      versionLabel: mv.versionLabel,
      source: mv.source,
      description: mv.description,
      createdAt: mv.createdAt.toISOString(),
      updatedAt: mv.updatedAt.toISOString(),
    })),
    experiments: experimentRows.map((ex) => ({
      itemId: ex.itemId,
      questionId: ex.questionId,
      title: ex.title,
      state: ex.state,
      protocol: ex.protocol,
      parameters: ex.parameters,
      result: ex.result,
      startedAt: ex.startedAt ? ex.startedAt.toISOString() : null,
      endedAt: ex.endedAt ? ex.endedAt.toISOString() : null,
      createdAt: ex.createdAt.toISOString(),
      updatedAt: ex.updatedAt.toISOString(),
    })),
    experimentDatasets: expDatasetRows.map((ed) => ({
      experimentId: ed.experimentId,
      datasetVersionId: ed.datasetVersionId,
    })),
    experimentModels: expModelRows.map((em) => ({
      experimentId: em.experimentId,
      modelVersionId: em.modelVersionId,
    })),
    projects: projectRows.map((p) => ({
      itemId: p.itemId,
      title: p.title,
      summary: p.summary,
      state: p.state,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    architectureRecords: archRows.map((a) => ({
      itemId: a.itemId,
      projectId: a.projectId,
      title: a.title,
      body: a.body,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    })),
    developmentLogs: devLogRows.map((dl) => ({
      itemId: dl.itemId,
      projectId: dl.projectId,
      localDate: dl.localDate,
      body: dl.body,
      createdAt: dl.createdAt.toISOString(),
      updatedAt: dl.updatedAt.toISOString(),
    })),
    milestones: milestoneRows.map((m) => ({
      itemId: m.itemId,
      projectId: m.projectId,
      title: m.title,
      dueDate: m.dueDate,
      completedAt: m.completedAt ? m.completedAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    })),
    journalEntries: journalRows.map((j) => ({
      id: j.id,
      kind: j.kind,
      localDate: j.localDate,
      body: j.body,
      mood: j.mood,
      musicTitle: j.musicTitle,
      musicArtist: j.musicArtist,
      unlockAt: j.unlockAt ? j.unlockAt.toISOString() : null,
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString(),
    })),
    itemLinks: linkRows.map((l) => ({
      sourceId: l.sourceId,
      targetId: l.targetId,
      createdAt: l.createdAt.toISOString(),
    })),
    timelineEvents: eventRows.map((e) => ({
      id: e.id,
      itemId: e.itemId,
      action: e.action,
      occurredAt: e.occurredAt.toISOString(),
    })),
    files: fileManifest,
    blobsBase64,
  };

  const jsonBuffer = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
  const encrypted = encryptEnvelope(jsonBuffer, passphrase);

  const resolvedOut = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  const tmpOut = `${resolvedOut}.tmp-${process.pid}`;
  fs.writeFileSync(tmpOut, encrypted, { mode: 0o600 });
  fs.renameSync(tmpOut, resolvedOut);

  return {
    outputPath: resolvedOut,
    itemCount: itemRows.length,
    fileCount: fileManifest.length,
    sha256: sha256Hex(encrypted),
  };
}

export function readAndVerifyPortableExport(
  archivePath: string,
  passphrase: string,
): PortableBundlePayload {
  const encrypted = fs.readFileSync(path.resolve(archivePath));
  const decrypted = decryptEnvelope(encrypted, passphrase);
  const parsed = JSON.parse(decrypted.toString("utf8")) as PortableBundlePayload;
  if (parsed.kind !== "portable_export" || parsed.formatVersion !== 5) {
    throw new Error("不是有效的便携导出包");
  }
  if (
    parsed.counts.items !== parsed.items.length ||
    parsed.counts.focusItems !== parsed.focusItems.length ||
    parsed.counts.captures !== parsed.captures.length ||
    parsed.counts.toolFavorites !== parsed.toolFavorites.length ||
    parsed.counts.learningPaths !== parsed.learningPaths.length ||
    parsed.counts.learningSteps !== parsed.learningSteps.length ||
    parsed.counts.learningLogs !== parsed.learningLogs.length ||
    parsed.counts.notes !== parsed.notes.length ||
    parsed.counts.papers !== parsed.papers.length ||
    parsed.counts.researchQuestions !== parsed.researchQuestions.length ||
    parsed.counts.datasets !== parsed.datasets.length ||
    parsed.counts.datasetVersions !== parsed.datasetVersions.length ||
    parsed.counts.models !== parsed.models.length ||
    parsed.counts.modelVersions !== parsed.modelVersions.length ||
    parsed.counts.experiments !== parsed.experiments.length ||
    parsed.counts.experimentDatasets !== parsed.experimentDatasets.length ||
    parsed.counts.experimentModels !== parsed.experimentModels.length ||
    parsed.counts.projects !== parsed.projects.length ||
    parsed.counts.architectureRecords !== parsed.architectureRecords.length ||
    parsed.counts.developmentLogs !== parsed.developmentLogs.length ||
    parsed.counts.milestones !== parsed.milestones.length ||
    parsed.counts.journalEntries !== parsed.journalEntries.length ||
    parsed.counts.itemLinks !== parsed.itemLinks.length ||
    parsed.counts.timelineEvents !== parsed.timelineEvents.length ||
    parsed.counts.files !== parsed.files.length
  ) {
    throw new Error("导出包清单计数与内容不匹配");
  }
  for (const f of parsed.files) {
    const b64 = parsed.blobsBase64[f.relativePath];
    if (typeof b64 !== "string") {
      throw new Error(`导出包缺失附件字节: ${f.id}`);
    }
    const bytes = Buffer.from(b64, "base64");
    if (bytes.length !== f.byteSize || sha256Hex(bytes) !== f.sha256) {
      throw new Error(`导出包附件摘要校验失败: ${f.id}`);
    }
  }
  return parsed;
}
