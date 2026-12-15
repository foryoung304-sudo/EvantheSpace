import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { CURRENT_SCHEMA_VERSION } from "../db/migrate";
import {
  captures,
  files,
  focusItems,
  itemLinks,
  items,
  learningLogs,
  learningPaths,
  learningSteps,
  notes,
  owners,
  timelineEvents,
  toolFavorites,
} from "../db/schema";
import { resolveSafeStoragePath, sha256Hex } from "../storage/files";
import { decryptEnvelope, encryptEnvelope } from "./crypto";

export interface PortableFileManifestEntry {
  id: string;
  itemId: string;
  originalName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  relativePath: string;
}

export interface PortableBundlePayload {
  kind: "portable_export";
  formatVersion: 3;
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
    db.select().from(itemLinks),
    db.select().from(timelineEvents),
    db.select().from(files).where(eq(files.state, "ready")),
  ]);

  const fileManifest: PortableFileManifestEntry[] = [];
  const blobsBase64: Record<string, string> = {};

  for (const f of readyFileRows) {
    if (!f.itemId) {
      throw new Error(`就绪文件缺少父对象关联: ${f.id}`);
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
      originalName: f.originalName,
      mediaType: f.mediaType,
      byteSize: f.byteSize,
      sha256: f.sha256,
      relativePath,
    });
    blobsBase64[relativePath] = bytes.toString("base64");
  }

  // Strictly exclude password_hash, sessions, secrets, staged/pending_delete files.
  const payload: PortableBundlePayload = {
    kind: "portable_export",
    formatVersion: 3,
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
      itemLinks: linkRows.length,
      timelineEvents: eventRows.length,
      files: fileManifest.length,
    },
    items: itemRows.map((i) => ({
      id: i.id,
      kind: i.kind,
      createdAt: i.createdAt.toISOString(),
    })),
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
  if (parsed.kind !== "portable_export" || parsed.formatVersion !== 3) {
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
