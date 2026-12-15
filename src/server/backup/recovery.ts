import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDatabase, DatabaseHandle } from "../db";
import { applyMigrations, CURRENT_SCHEMA_VERSION } from "../db/migrate";
import {
  architectureRecords,
  captures,
  datasets,
  datasetVersions,
  developmentLogs,
  type ExperimentState,
  experimentDatasets,
  experimentModels,
  experiments,
  files,
  focusItems,
  type ItemKind,
  itemLinks,
  items,
  type JournalKind,
  journalEntries,
  learningLogs,
  learningPaths,
  learningSteps,
  milestones,
  models,
  modelVersions,
  notes,
  owners,
  type ProjectState,
  papers,
  projects,
  type ResearchQuestionState,
  researchQuestions,
  sessions,
  type TimelineAction,
  timelineEvents,
  toolFavorites,
} from "../db/schema";
import { isValidUuid, resolveSafeStoragePath, sha256Hex } from "../storage/files";
import { decryptEnvelope, encryptEnvelope } from "./crypto";

export interface RecoveryBackupPayload {
  kind: "recovery_backup";
  formatVersion: 5;
  schemaVersion: string;
  createdAt: string;
  counts: {
    owners: number;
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
  owner: {
    id: 1;
    passwordHash: string;
    timeZone: string;
    createdAt: string;
    updatedAt: string;
  };
  items: Array<{ id: string; kind: ItemKind; createdAt: string }>;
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
    state: ResearchQuestionState;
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
    state: ExperimentState;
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
    state: ProjectState;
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
    kind: JournalKind;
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
  timelineEvents: Array<{
    id: string;
    itemId: string;
    action: TimelineAction;
    occurredAt: string;
  }>;
  files: Array<{
    id: string;
    storageKey: string;
    originalName: string;
    mediaType: string;
    byteSize: number;
    sha256: string;
    state: "ready";
    itemId: string | null;
    journalEntryId: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  blobsBase64: Record<string, string>;
}

export async function createRecoveryBackup(
  db: AppDatabase,
  storageDir: string,
  outputPath: string,
  passphrase: string,
): Promise<{ outputPath: string; itemCount: number; fileCount: number; sha256: string }> {
  const ownerRows = await db.select().from(owners).where(eq(owners.id, 1)).limit(1);
  if (ownerRows.length === 0) {
    throw new Error("所有者账户尚未初始化，无法生成恢复备份");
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

  const fileEntries: RecoveryBackupPayload["files"] = [];
  const blobsBase64: Record<string, string> = {};

  for (const f of readyFileRows) {
    if (Boolean(f.itemId) === Boolean(f.journalEntryId)) {
      throw new Error(`备份中止：文件父对象归属不合法 ${f.id}`);
    }
    const diskPath = resolveSafeStoragePath(storageDir, f.storageKey);
    if (!fs.existsSync(diskPath)) {
      throw new Error(`备份中止：缺失就绪原件 ${f.id}`);
    }
    const bytes = fs.readFileSync(diskPath);
    if (bytes.length !== f.byteSize || sha256Hex(bytes) !== f.sha256) {
      throw new Error(`备份中止：文件校验和不一致 ${f.id}`);
    }
    fileEntries.push({
      id: f.id,
      storageKey: f.storageKey,
      originalName: f.originalName,
      mediaType: f.mediaType,
      byteSize: f.byteSize,
      sha256: f.sha256,
      state: "ready",
      itemId: f.itemId,
      journalEntryId: f.journalEntryId,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    });
    blobsBase64[f.storageKey] = bytes.toString("base64");
  }

  const owner = ownerRows[0];
  const payload: RecoveryBackupPayload = {
    kind: "recovery_backup",
    formatVersion: 5,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    counts: {
      owners: 1,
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
      files: fileEntries.length,
    },
    owner: {
      id: 1,
      passwordHash: owner.passwordHash,
      timeZone: owner.timeZone,
      createdAt: owner.createdAt.toISOString(),
      updatedAt: owner.updatedAt.toISOString(),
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
    files: fileEntries,
    blobsBase64,
  };

  const encrypted = encryptEnvelope(Buffer.from(JSON.stringify(payload), "utf8"), passphrase);
  const resolvedOut = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  const tmpOut = `${resolvedOut}.tmp-${process.pid}`;
  fs.writeFileSync(tmpOut, encrypted, { mode: 0o600 });
  fs.renameSync(tmpOut, resolvedOut);

  return {
    outputPath: resolvedOut,
    itemCount: itemRows.length,
    fileCount: fileEntries.length,
    sha256: sha256Hex(encrypted),
  };
}

export async function restoreRecoveryBackup(
  targetHandle: DatabaseHandle,
  targetStorageDir: string,
  archivePath: string,
  passphrase: string,
): Promise<{ itemCount: number; fileCount: number; sessionsCleared: true }> {
  const encrypted = fs.readFileSync(path.resolve(archivePath));
  const decrypted = decryptEnvelope(encrypted, passphrase);
  const payload = JSON.parse(decrypted.toString("utf8")) as RecoveryBackupPayload;

  if (payload.kind !== "recovery_backup" || payload.formatVersion !== 5) {
    throw new Error("无效的恢复备份格式");
  }
  if (payload.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `架构版本不匹配：归档为 ${payload.schemaVersion}，当前为 ${CURRENT_SCHEMA_VERSION}`,
    );
  }
  if (
    payload.counts.owners !== 1 ||
    payload.counts.items !== payload.items.length ||
    payload.counts.focusItems !== payload.focusItems.length ||
    payload.counts.captures !== payload.captures.length ||
    payload.counts.toolFavorites !== payload.toolFavorites.length ||
    payload.counts.learningPaths !== payload.learningPaths.length ||
    payload.counts.learningSteps !== payload.learningSteps.length ||
    payload.counts.learningLogs !== payload.learningLogs.length ||
    payload.counts.notes !== payload.notes.length ||
    payload.counts.papers !== payload.papers.length ||
    payload.counts.researchQuestions !== payload.researchQuestions.length ||
    payload.counts.datasets !== payload.datasets.length ||
    payload.counts.datasetVersions !== payload.datasetVersions.length ||
    payload.counts.models !== payload.models.length ||
    payload.counts.modelVersions !== payload.modelVersions.length ||
    payload.counts.experiments !== payload.experiments.length ||
    payload.counts.experimentDatasets !== payload.experimentDatasets.length ||
    payload.counts.experimentModels !== payload.experimentModels.length ||
    payload.counts.projects !== payload.projects.length ||
    payload.counts.architectureRecords !== payload.architectureRecords.length ||
    payload.counts.developmentLogs !== payload.developmentLogs.length ||
    payload.counts.milestones !== payload.milestones.length ||
    payload.counts.journalEntries !== payload.journalEntries.length ||
    payload.counts.itemLinks !== payload.itemLinks.length ||
    payload.counts.timelineEvents !== payload.timelineEvents.length ||
    payload.counts.files !== payload.files.length
  ) {
    throw new Error("备份清单数量校验失败");
  }

  const itemIdSet = new Set(payload.items.map((i) => i.id));
  const journalIdSet = new Set(payload.journalEntries.map((j) => j.id));
  const decodedBlobs = new Map<string, Buffer>();

  for (const f of payload.files) {
    const hasItem = Boolean(f.itemId);
    const hasJournal = Boolean(f.journalEntryId);
    const parentValid =
      hasItem !== hasJournal &&
      (hasItem ? itemIdSet.has(f.itemId as string) : journalIdSet.has(f.journalEntryId as string));
    if (!isValidUuid(f.id) || !isValidUuid(f.storageKey) || !parentValid) {
      throw new Error(`备份文件归属或标识非法: ${f.id}`);
    }
    const b64 = payload.blobsBase64[f.storageKey];
    if (typeof b64 !== "string") {
      throw new Error(`恢复中止：归档缺失文件原件 ${f.id}`);
    }
    const bytes = Buffer.from(b64, "base64");
    if (bytes.length !== f.byteSize || sha256Hex(bytes) !== f.sha256) {
      throw new Error(`恢复中止：归档文件哈希校验失败 ${f.id}`);
    }
    decodedBlobs.set(f.storageKey, bytes);
  }

  await applyMigrations(targetHandle);

  const resolvedRoot = path.resolve(targetStorageDir);
  fs.mkdirSync(resolvedRoot, { recursive: true });
  const writtenPaths: string[] = [];

  try {
    for (const [storageKey, bytes] of decodedBlobs.entries()) {
      const dest = resolveSafeStoragePath(resolvedRoot, storageKey);
      const tmp = path.join(resolvedRoot, `.restore-${storageKey}`);
      fs.writeFileSync(tmp, bytes, { mode: 0o600 });
      fs.renameSync(tmp, dest);
      writtenPaths.push(dest);
    }

    await targetHandle.db.transaction(async (tx) => {
      // Delete children before parents to respect RESTRICT FKs
      await tx.delete(sessions);
      await tx.delete(timelineEvents);
      await tx.delete(itemLinks);
      await tx.delete(milestones);
      await tx.delete(developmentLogs);
      await tx.delete(architectureRecords);
      await tx.delete(projects);
      await tx.delete(experimentModels);
      await tx.delete(experimentDatasets);
      await tx.delete(experiments);
      await tx.delete(modelVersions);
      await tx.delete(models);
      await tx.delete(datasetVersions);
      await tx.delete(datasets);
      await tx.delete(researchQuestions);
      await tx.delete(papers);
      await tx.delete(notes);
      await tx.delete(learningLogs);
      await tx.delete(learningSteps);
      await tx.delete(learningPaths);
      await tx.delete(toolFavorites);
      await tx.delete(focusItems);
      await tx.delete(captures);
      await tx.delete(files);
      await tx.delete(journalEntries);
      await tx.delete(items);
      await tx.delete(owners);

      await tx.insert(owners).values({
        id: 1,
        passwordHash: payload.owner.passwordHash,
        timeZone: payload.owner.timeZone,
        createdAt: new Date(payload.owner.createdAt),
        updatedAt: new Date(payload.owner.updatedAt),
      });

      for (const item of payload.items) {
        await tx.insert(items).values({
          id: item.id,
          kind: item.kind,
          createdAt: new Date(item.createdAt),
        });
      }

      for (const f of payload.focusItems) {
        await tx.insert(focusItems).values({
          itemId: f.itemId,
          localDate: f.localDate,
          slot: f.slot,
          title: f.title,
          completedAt: f.completedAt ? new Date(f.completedAt) : null,
          createdAt: new Date(f.createdAt),
          updatedAt: new Date(f.updatedAt),
        });
      }

      for (const c of payload.captures) {
        await tx.insert(captures).values({
          itemId: c.itemId,
          body: c.body,
          archivedAt: c.archivedAt ? new Date(c.archivedAt) : null,
          createdAt: new Date(c.createdAt),
          updatedAt: new Date(c.updatedAt),
        });
      }

      for (const fav of payload.toolFavorites) {
        await tx.insert(toolFavorites).values({
          toolKey: fav.toolKey,
          createdAt: new Date(fav.createdAt),
        });
      }

      for (const p of payload.learningPaths) {
        await tx.insert(learningPaths).values({
          itemId: p.itemId,
          title: p.title,
          goal: p.goal,
          createdAt: new Date(p.createdAt),
          updatedAt: new Date(p.updatedAt),
        });
      }

      for (const s of payload.learningSteps) {
        await tx.insert(learningSteps).values({
          itemId: s.itemId,
          pathId: s.pathId,
          position: s.position,
          title: s.title,
          completedAt: s.completedAt ? new Date(s.completedAt) : null,
          createdAt: new Date(s.createdAt),
          updatedAt: new Date(s.updatedAt),
        });
      }

      for (const l of payload.learningLogs) {
        await tx.insert(learningLogs).values({
          itemId: l.itemId,
          stepId: l.stepId,
          localDate: l.localDate,
          body: l.body,
          createdAt: new Date(l.createdAt),
          updatedAt: new Date(l.updatedAt),
        });
      }

      for (const n of payload.notes) {
        await tx.insert(notes).values({
          itemId: n.itemId,
          stepId: n.stepId,
          title: n.title,
          body: n.body,
          createdAt: new Date(n.createdAt),
          updatedAt: new Date(n.updatedAt),
        });
      }

      for (const p of payload.papers) {
        await tx.insert(papers).values({
          itemId: p.itemId,
          title: p.title,
          authors: p.authors,
          publishedYear: p.publishedYear,
          doi: p.doi,
          normalizedDoi: p.normalizedDoi,
          notes: p.notes,
          createdAt: new Date(p.createdAt),
          updatedAt: new Date(p.updatedAt),
        });
      }

      for (const q of payload.researchQuestions) {
        await tx.insert(researchQuestions).values({
          itemId: q.itemId,
          title: q.title,
          description: q.description,
          state: q.state,
          conclusion: q.conclusion,
          createdAt: new Date(q.createdAt),
          updatedAt: new Date(q.updatedAt),
        });
      }

      for (const d of payload.datasets) {
        await tx.insert(datasets).values({
          itemId: d.itemId,
          name: d.name,
          description: d.description,
          createdAt: new Date(d.createdAt),
          updatedAt: new Date(d.updatedAt),
        });
      }

      for (const dv of payload.datasetVersions) {
        await tx.insert(datasetVersions).values({
          itemId: dv.itemId,
          datasetId: dv.datasetId,
          versionLabel: dv.versionLabel,
          source: dv.source,
          description: dv.description,
          createdAt: new Date(dv.createdAt),
          updatedAt: new Date(dv.updatedAt),
        });
      }

      for (const m of payload.models) {
        await tx.insert(models).values({
          itemId: m.itemId,
          name: m.name,
          description: m.description,
          createdAt: new Date(m.createdAt),
          updatedAt: new Date(m.updatedAt),
        });
      }

      for (const mv of payload.modelVersions) {
        await tx.insert(modelVersions).values({
          itemId: mv.itemId,
          modelId: mv.modelId,
          versionLabel: mv.versionLabel,
          source: mv.source,
          description: mv.description,
          createdAt: new Date(mv.createdAt),
          updatedAt: new Date(mv.updatedAt),
        });
      }

      for (const ex of payload.experiments) {
        await tx.insert(experiments).values({
          itemId: ex.itemId,
          questionId: ex.questionId,
          title: ex.title,
          state: ex.state,
          protocol: ex.protocol,
          parameters: ex.parameters,
          result: ex.result,
          startedAt: ex.startedAt ? new Date(ex.startedAt) : null,
          endedAt: ex.endedAt ? new Date(ex.endedAt) : null,
          createdAt: new Date(ex.createdAt),
          updatedAt: new Date(ex.updatedAt),
        });
      }

      for (const ed of payload.experimentDatasets) {
        await tx.insert(experimentDatasets).values({
          experimentId: ed.experimentId,
          datasetVersionId: ed.datasetVersionId,
        });
      }

      for (const em of payload.experimentModels) {
        await tx.insert(experimentModels).values({
          experimentId: em.experimentId,
          modelVersionId: em.modelVersionId,
        });
      }

      for (const p of payload.projects) {
        await tx.insert(projects).values({
          itemId: p.itemId,
          title: p.title,
          summary: p.summary,
          state: p.state,
          createdAt: new Date(p.createdAt),
          updatedAt: new Date(p.updatedAt),
        });
      }

      for (const a of payload.architectureRecords) {
        await tx.insert(architectureRecords).values({
          itemId: a.itemId,
          projectId: a.projectId,
          title: a.title,
          body: a.body,
          createdAt: new Date(a.createdAt),
          updatedAt: new Date(a.updatedAt),
        });
      }

      for (const dl of payload.developmentLogs) {
        await tx.insert(developmentLogs).values({
          itemId: dl.itemId,
          projectId: dl.projectId,
          localDate: dl.localDate,
          body: dl.body,
          createdAt: new Date(dl.createdAt),
          updatedAt: new Date(dl.updatedAt),
        });
      }

      for (const m of payload.milestones) {
        await tx.insert(milestones).values({
          itemId: m.itemId,
          projectId: m.projectId,
          title: m.title,
          dueDate: m.dueDate,
          completedAt: m.completedAt ? new Date(m.completedAt) : null,
          createdAt: new Date(m.createdAt),
          updatedAt: new Date(m.updatedAt),
        });
      }

      for (const l of payload.itemLinks) {
        await tx.insert(itemLinks).values({
          sourceId: l.sourceId,
          targetId: l.targetId,
          createdAt: new Date(l.createdAt),
        });
      }

      for (const e of payload.timelineEvents) {
        await tx.insert(timelineEvents).values({
          id: e.id,
          itemId: e.itemId,
          action: e.action,
          occurredAt: new Date(e.occurredAt),
        });
      }

      for (const j of payload.journalEntries) {
        await tx.insert(journalEntries).values({
          id: j.id,
          kind: j.kind,
          localDate: j.localDate,
          body: j.body,
          mood: j.mood,
          musicTitle: j.musicTitle,
          musicArtist: j.musicArtist,
          unlockAt: j.unlockAt ? new Date(j.unlockAt) : null,
          createdAt: new Date(j.createdAt),
          updatedAt: new Date(j.updatedAt),
        });
      }

      for (const f of payload.files) {
        await tx.insert(files).values({
          id: f.id,
          storageKey: f.storageKey,
          originalName: f.originalName,
          mediaType: f.mediaType,
          byteSize: f.byteSize,
          sha256: f.sha256,
          state: "ready",
          itemId: f.itemId,
          journalEntryId: f.journalEntryId,
          createdAt: new Date(f.createdAt),
          updatedAt: new Date(f.updatedAt),
        });
      }
    });

    const [
      restoredOwners,
      restoredSessions,
      restoredItems,
      restoredFocus,
      restoredCaptures,
      restoredFavorites,
      restoredPaths,
      restoredSteps,
      restoredLogs,
      restoredNotes,
      restoredPapers,
      restoredQuestions,
      restoredDatasets,
      restoredDatasetVers,
      restoredModels,
      restoredModelVers,
      restoredExperiments,
      restoredExpDatasets,
      restoredExpModels,
      restoredProjects,
      restoredArch,
      restoredDevLogs,
      restoredMilestones,
      restoredJournals,
      restoredLinks,
      restoredEvents,
      restoredFiles,
    ] = await Promise.all([
      targetHandle.db.select().from(owners),
      targetHandle.db.select().from(sessions),
      targetHandle.db.select().from(items),
      targetHandle.db.select().from(focusItems),
      targetHandle.db.select().from(captures),
      targetHandle.db.select().from(toolFavorites),
      targetHandle.db.select().from(learningPaths),
      targetHandle.db.select().from(learningSteps),
      targetHandle.db.select().from(learningLogs),
      targetHandle.db.select().from(notes),
      targetHandle.db.select().from(papers),
      targetHandle.db.select().from(researchQuestions),
      targetHandle.db.select().from(datasets),
      targetHandle.db.select().from(datasetVersions),
      targetHandle.db.select().from(models),
      targetHandle.db.select().from(modelVersions),
      targetHandle.db.select().from(experiments),
      targetHandle.db.select().from(experimentDatasets),
      targetHandle.db.select().from(experimentModels),
      targetHandle.db.select().from(projects),
      targetHandle.db.select().from(architectureRecords),
      targetHandle.db.select().from(developmentLogs),
      targetHandle.db.select().from(milestones),
      targetHandle.db.select().from(journalEntries),
      targetHandle.db.select().from(itemLinks),
      targetHandle.db.select().from(timelineEvents),
      targetHandle.db.select().from(files),
    ]);

    if (
      restoredOwners.length !== 1 ||
      restoredSessions.length !== 0 ||
      restoredItems.length !== payload.items.length ||
      restoredFocus.length !== payload.focusItems.length ||
      restoredCaptures.length !== payload.captures.length ||
      restoredFavorites.length !== payload.toolFavorites.length ||
      restoredPaths.length !== payload.learningPaths.length ||
      restoredSteps.length !== payload.learningSteps.length ||
      restoredLogs.length !== payload.learningLogs.length ||
      restoredNotes.length !== payload.notes.length ||
      restoredPapers.length !== payload.papers.length ||
      restoredQuestions.length !== payload.researchQuestions.length ||
      restoredDatasets.length !== payload.datasets.length ||
      restoredDatasetVers.length !== payload.datasetVersions.length ||
      restoredModels.length !== payload.models.length ||
      restoredModelVers.length !== payload.modelVersions.length ||
      restoredExperiments.length !== payload.experiments.length ||
      restoredExpDatasets.length !== payload.experimentDatasets.length ||
      restoredExpModels.length !== payload.experimentModels.length ||
      restoredProjects.length !== payload.projects.length ||
      restoredArch.length !== payload.architectureRecords.length ||
      restoredDevLogs.length !== payload.developmentLogs.length ||
      restoredMilestones.length !== payload.milestones.length ||
      restoredJournals.length !== payload.journalEntries.length ||
      restoredLinks.length !== payload.itemLinks.length ||
      restoredEvents.length !== payload.timelineEvents.length ||
      restoredFiles.length !== payload.files.length
    ) {
      throw new Error("恢复后核验失败：行数或会话状态异常");
    }

    for (const f of restoredFiles) {
      const diskPath = resolveSafeStoragePath(resolvedRoot, f.storageKey);
      const diskBytes = fs.readFileSync(diskPath);
      if (diskBytes.length !== f.byteSize || sha256Hex(diskBytes) !== f.sha256) {
        throw new Error(`恢复后磁盘文件核验失败: ${f.id}`);
      }
    }

    return {
      itemCount: restoredItems.length,
      fileCount: restoredFiles.length,
      sessionsCleared: true,
    };
  } catch (error) {
    for (const p of writtenPaths) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {}
    }
    throw error;
  }
}
