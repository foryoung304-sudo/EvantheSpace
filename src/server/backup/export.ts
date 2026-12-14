import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { CURRENT_SCHEMA_VERSION } from "../db/migrate";
import { files, items, owners } from "../db/schema";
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
  formatVersion: 1;
  schemaVersion: string;
  exportedAt: string;
  includesJournalNotice: true;
  owner: {
    timeZone: string;
  };
  counts: {
    items: number;
    files: number;
  };
  items: Array<{ id: string; kind: string; createdAt: string }>;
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

  const itemRows = await db.select().from(items);
  const readyFileRows = await db.select().from(files).where(eq(files.state, "ready"));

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
    formatVersion: 1,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    includesJournalNotice: true,
    owner: { timeZone: ownerRows[0].timeZone },
    counts: { items: itemRows.length, files: fileManifest.length },
    items: itemRows.map((i) => ({
      id: i.id,
      kind: i.kind,
      createdAt: i.createdAt.toISOString(),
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
  if (parsed.kind !== "portable_export" || parsed.formatVersion !== 1) {
    throw new Error("不是有效的便携导出包");
  }
  if (parsed.counts.items !== parsed.items.length || parsed.counts.files !== parsed.files.length) {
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
