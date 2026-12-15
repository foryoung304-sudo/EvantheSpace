import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDatabase, DatabaseHandle } from "../db";
import { applyMigrations, CURRENT_SCHEMA_VERSION } from "../db/migrate";
import {
  captures,
  files,
  focusItems,
  type ItemKind,
  itemLinks,
  items,
  owners,
  sessions,
  type TimelineAction,
  timelineEvents,
} from "../db/schema";
import { isValidUuid, resolveSafeStoragePath, sha256Hex } from "../storage/files";
import { decryptEnvelope, encryptEnvelope } from "./crypto";

export interface RecoveryBackupPayload {
  kind: "recovery_backup";
  formatVersion: 2;
  schemaVersion: string;
  createdAt: string;
  counts: {
    owners: number;
    items: number;
    focusItems: number;
    captures: number;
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
    itemId: string;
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
  const owner = ownerRows[0];
  const itemRows = await db.select().from(items);
  const focusRows = await db.select().from(focusItems);
  const captureRows = await db.select().from(captures);
  const linkRows = await db.select().from(itemLinks);
  const eventRows = await db.select().from(timelineEvents);
  const readyFiles = await db.select().from(files).where(eq(files.state, "ready"));

  const fileEntries: RecoveryBackupPayload["files"] = [];
  const blobsBase64: Record<string, string> = {};

  for (const f of readyFiles) {
    if (!f.itemId) {
      throw new Error(`备份中止：就绪文件缺少父对象 ${f.id}`);
    }
    const diskPath = resolveSafeStoragePath(storageDir, f.storageKey);
    if (!fs.existsSync(diskPath)) {
      throw new Error(`备份中止：缺失就绪原件 ${f.id}`);
    }
    const bytes = fs.readFileSync(diskPath);
    if (bytes.length !== f.byteSize || sha256Hex(bytes) !== f.sha256) {
      throw new Error(`备份中止：原件校验和不一致 ${f.id}`);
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
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    });
    blobsBase64[f.storageKey] = bytes.toString("base64");
  }

  const payload: RecoveryBackupPayload = {
    kind: "recovery_backup",
    formatVersion: 2,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    counts: {
      owners: 1,
      items: itemRows.length,
      focusItems: focusRows.length,
      captures: captureRows.length,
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

  if (payload.kind !== "recovery_backup" || payload.formatVersion !== 2) {
    throw new Error("无效的恢复备份格式");
  }
  if (payload.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    throw new Error(`架构版本不匹配：归档为 ${payload.schemaVersion}，当前为 ${CURRENT_SCHEMA_VERSION}`);
  }
  if (
    payload.counts.owners !== 1 ||
    payload.counts.items !== payload.items.length ||
    payload.counts.focusItems !== payload.focusItems.length ||
    payload.counts.captures !== payload.captures.length ||
    payload.counts.itemLinks !== payload.itemLinks.length ||
    payload.counts.timelineEvents !== payload.timelineEvents.length ||
    payload.counts.files !== payload.files.length
  ) {
    throw new Error("备份清单数量校验失败");
  }

  const itemIdSet = new Set(payload.items.map((i) => i.id));
  const decodedBlobs = new Map<string, Buffer>();

  for (const f of payload.files) {
    if (!isValidUuid(f.id) || !isValidUuid(f.storageKey) || !itemIdSet.has(f.itemId)) {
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
      await tx.delete(sessions);
      await tx.delete(timelineEvents);
      await tx.delete(itemLinks);
      await tx.delete(focusItems);
      await tx.delete(captures);
      await tx.delete(files);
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
          createdAt: new Date(f.createdAt),
          updatedAt: new Date(f.updatedAt),
        });
      }
    });

    const restoredOwners = await targetHandle.db.select().from(owners);
    const restoredSessions = await targetHandle.db.select().from(sessions);
    const restoredItems = await targetHandle.db.select().from(items);
    const restoredFocus = await targetHandle.db.select().from(focusItems);
    const restoredCaptures = await targetHandle.db.select().from(captures);
    const restoredLinks = await targetHandle.db.select().from(itemLinks);
    const restoredEvents = await targetHandle.db.select().from(timelineEvents);
    const restoredFiles = await targetHandle.db.select().from(files);

    if (
      restoredOwners.length !== 1 ||
      restoredSessions.length !== 0 ||
      restoredItems.length !== payload.items.length ||
      restoredFocus.length !== payload.focusItems.length ||
      restoredCaptures.length !== payload.captures.length ||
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
