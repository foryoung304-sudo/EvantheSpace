import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { AppDatabase } from "../db";
import {
  ATTACHMENT_PARENT_KINDS,
  type AttachmentParentKind,
  files,
  items,
  journalEntries,
} from "../db/schema";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ALLOWED_PARENT_SET = new Set<string>(ATTACHMENT_PARENT_KINDS);

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MiB

export const ALLOWED_MEDIA_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
]);

export const INLINE_PREVIEW_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
export const JOURNAL_PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export interface StoredFileRecord {
  id: string;
  storageKey: string;
  originalName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  state: "staged" | "ready" | "pending_delete";
  itemId: string | null;
  journalEntryId: string | null;
}

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function sanitizeDisplayFilename(raw: string): string {
  const base = path.basename(raw || "attachment").replace(/[\r\n\0/\\]/g, "_").trim();
  const safe = base.slice(0, 180);
  return safe || "attachment";
}

export function detectAllowedMediaType(declared: string, bytes: Buffer): string | null {
  const normalized = (declared || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_MEDIA_TYPES.has(normalized)) return null;

  if (normalized === "image/png") {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return bytes.length >= 8 && bytes.subarray(0, 8).equals(pngSig) ? normalized : null;
  }
  if (normalized === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      ? normalized
      : null;
  }
  if (normalized === "image/webp") {
    return bytes.length >= 12 &&
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP"
      ? normalized
      : null;
  }
  if (normalized === "application/pdf") {
    return bytes.length >= 5 && bytes.subarray(0, 5).toString("ascii") === "%PDF-"
      ? normalized
      : null;
  }
  // Text / Markdown / JSON: reject NUL bytes to avoid binary masquerading.
  if (bytes.includes(0)) return null;
  if (normalized === "application/json") {
    try {
      JSON.parse(bytes.toString("utf8"));
    } catch {
      return null;
    }
  }
  return normalized;
}

export function resolveSafeStoragePath(rootDir: string, storageKey: string): string {
  if (!isValidUuid(storageKey)) {
    throw new Error("Invalid storage key");
  }
  const resolvedRoot = path.resolve(rootDir);
  const fullPath = path.resolve(resolvedRoot, storageKey);
  const relative = path.relative(resolvedRoot, fullPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Path traversal blocked");
  }
  if (fs.existsSync(fullPath)) {
    const stat = fs.lstatSync(fullPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error("Symlink or non-regular file blocked");
    }
  }
  return fullPath;
}

export function sha256Hex(bytes: Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export class PrivateFileStore {
  readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  private ensureRoot(): void {
    fs.mkdirSync(this.rootDir, { recursive: true });
    const stat = fs.lstatSync(this.rootDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error("Private storage root must be a real directory");
    }
  }

  resolvePath(storageKey: string): string {
    return resolveSafeStoragePath(this.rootDir, storageKey);
  }

  async stageAndAttach(
    db: AppDatabase,
    input: {
      itemId: string;
      originalName: string;
      mediaType: string;
      bytes: Buffer;
      maxBytes?: number;
    },
  ): Promise<{ ok: true; file: StoredFileRecord } | { ok: false; status: number; error: string }> {
    const maxBytes = input.maxBytes ?? MAX_ATTACHMENT_BYTES;
    if (!isValidUuid(input.itemId)) {
      return { ok: false, status: 400, error: "无效的父对象标识" };
    }
    if (!Buffer.isBuffer(input.bytes) || input.bytes.length === 0) {
      return { ok: false, status: 400, error: "文件内容不能为空" };
    }
    if (input.bytes.length > maxBytes) {
      return { ok: false, status: 413, error: "文件体积超出限制" };
    }

    const verifiedType = detectAllowedMediaType(input.mediaType, input.bytes);
    if (!verifiedType) {
      return { ok: false, status: 415, error: "不支持的文件类型或文件内容校验失败" };
    }

    const parentRows = await db.select().from(items).where(eq(items.id, input.itemId)).limit(1);
    const parent = parentRows[0];
    if (!parent || !ALLOWED_PARENT_SET.has(parent.kind as AttachmentParentKind)) {
      return { ok: false, status: 404, error: "目标对象不存在或不允许挂接附件" };
    }

    this.ensureRoot();
    const id = crypto.randomUUID();
    const storageKey = crypto.randomUUID();
    const displayName = sanitizeDisplayFilename(input.originalName);
    const digest = sha256Hex(input.bytes);
    const now = new Date();

    // Step 1: Record staged metadata first (unreadable until ready).
    await db.insert(files).values({
      id,
      storageKey,
      originalName: displayName,
      mediaType: verifiedType,
      byteSize: input.bytes.length,
      sha256: digest,
      state: "staged",
      itemId: null,
      journalEntryId: null,
      createdAt: now,
      updatedAt: now,
    });

    const targetPath = this.resolvePath(storageKey);
    const tmpPath = path.join(this.rootDir, `.tmp-${storageKey}`);

    try {
      fs.writeFileSync(tmpPath, input.bytes, { flag: "wx", mode: 0o600 });
      fs.renameSync(tmpPath, targetPath);

      // Verify persisted file matches expected digest before transitioning to ready.
      const diskBytes = fs.readFileSync(targetPath);
      if (diskBytes.length !== input.bytes.length || sha256Hex(diskBytes) !== digest) {
        throw new Error("Written file checksum mismatch");
      }

      // Step 2: Transition staged -> ready bound to verified parent item inside a transaction.
      await db.transaction(async (tx) => {
        const recheck = await tx.select().from(items).where(eq(items.id, input.itemId)).limit(1);
        if (recheck.length === 0 || !ALLOWED_PARENT_SET.has(recheck[0].kind)) {
          throw new Error("Parent disappeared before commit");
        }
        await tx
          .update(files)
          .set({ state: "ready", itemId: input.itemId, journalEntryId: null, updatedAt: new Date() })
          .where(and(eq(files.id, id), eq(files.state, "staged")));
      });

      return {
        ok: true,
        file: {
          id,
          storageKey,
          originalName: displayName,
          mediaType: verifiedType,
          byteSize: input.bytes.length,
          sha256: digest,
          state: "ready",
          itemId: input.itemId,
          journalEntryId: null,
        },
      };
    } catch {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {}
      }
      if (fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {}
      }
      await db
        .update(files)
        .set({ state: "pending_delete", itemId: null, journalEntryId: null, updatedAt: new Date() })
        .where(eq(files.id, id));
      return { ok: false, status: 500, error: "私有文件写入校验失败" };
    }
  }

  /**
   * Dedicated Journal photo upload path (M5.2):
   * Only allows image/png, image/jpeg, image/webp on `diary` or `idea` entries (never `letter`),
   * and enforces mutual exclusion (`item_id = NULL`, `journal_entry_id = entryId`).
   */
  async stageAndAttachJournalPhoto(
    db: AppDatabase,
    input: {
      journalEntryId: string;
      originalName: string;
      mediaType: string;
      bytes: Buffer;
      maxBytes?: number;
    },
  ): Promise<{ ok: true; file: StoredFileRecord } | { ok: false; status: number; error: string }> {
    const maxBytes = input.maxBytes ?? MAX_ATTACHMENT_BYTES;
    if (!isValidUuid(input.journalEntryId)) {
      return { ok: false, status: 400, error: "无效的日记标识" };
    }
    if (!Buffer.isBuffer(input.bytes) || input.bytes.length === 0) {
      return { ok: false, status: 400, error: "图片内容不能为空" };
    }
    if (input.bytes.length > maxBytes) {
      return { ok: false, status: 413, error: "图片体积超出限制" };
    }

    const verifiedType = detectAllowedMediaType(input.mediaType, input.bytes);
    if (!verifiedType || !JOURNAL_PHOTO_TYPES.has(verifiedType)) {
      return { ok: false, status: 415, error: "Journal 仅支持 PNG、JPEG、WebP 图片原件" };
    }

    const entryRows = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, input.journalEntryId))
      .limit(1);
    const entry = entryRows[0];
    if (!entry) {
      return { ok: false, status: 404, error: "记录不存在" };
    }
    if (entry.kind !== "diary" && entry.kind !== "idea") {
      return { ok: false, status: 403, error: "未来信件不支持挂接照片" };
    }

    this.ensureRoot();
    const id = crypto.randomUUID();
    const storageKey = crypto.randomUUID();
    const displayName = sanitizeDisplayFilename(input.originalName);
    const digest = sha256Hex(input.bytes);
    const now = new Date();

    await db.insert(files).values({
      id,
      storageKey,
      originalName: displayName,
      mediaType: verifiedType,
      byteSize: input.bytes.length,
      sha256: digest,
      state: "staged",
      itemId: null,
      journalEntryId: null,
      createdAt: now,
      updatedAt: now,
    });

    const targetPath = this.resolvePath(storageKey);
    const tmpPath = path.join(this.rootDir, `.tmp-${storageKey}`);

    try {
      fs.writeFileSync(tmpPath, input.bytes, { flag: "wx", mode: 0o600 });
      fs.renameSync(tmpPath, targetPath);

      const diskBytes = fs.readFileSync(targetPath);
      if (diskBytes.length !== input.bytes.length || sha256Hex(diskBytes) !== digest) {
        throw new Error("Written journal photo checksum mismatch");
      }

      await db.transaction(async (tx) => {
        const recheck = await tx
          .select({ id: journalEntries.id, kind: journalEntries.kind })
          .from(journalEntries)
          .where(eq(journalEntries.id, input.journalEntryId))
          .limit(1);
        if (recheck.length === 0 || (recheck[0].kind !== "diary" && recheck[0].kind !== "idea")) {
          throw new Error("Journal parent unavailable before commit");
        }
        await tx
          .update(files)
          .set({
            state: "ready",
            itemId: null,
            journalEntryId: input.journalEntryId,
            updatedAt: new Date(),
          })
          .where(and(eq(files.id, id), eq(files.state, "staged")));
      });

      return {
        ok: true,
        file: {
          id,
          storageKey,
          originalName: displayName,
          mediaType: verifiedType,
          byteSize: input.bytes.length,
          sha256: digest,
          state: "ready",
          itemId: null,
          journalEntryId: input.journalEntryId,
        },
      };
    } catch {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {}
      }
      if (fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {}
      }
      await db
        .update(files)
        .set({ state: "pending_delete", itemId: null, journalEntryId: null, updatedAt: new Date() })
        .where(eq(files.id, id));
      return { ok: false, status: 500, error: "私密照片写入校验失败" };
    }
  }

  async readReadyFile(
    db: AppDatabase,
    fileId: string,
  ): Promise<{ file: StoredFileRecord; bytes: Buffer } | null> {
    if (!isValidUuid(fileId)) return null;
    const rows = await db
      .select({
        id: files.id,
        storageKey: files.storageKey,
        originalName: files.originalName,
        mediaType: files.mediaType,
        byteSize: files.byteSize,
        sha256: files.sha256,
        state: files.state,
        itemId: files.itemId,
        parentKind: items.kind,
      })
      .from(files)
      .innerJoin(items, eq(files.itemId, items.id))
      .where(and(eq(files.id, fileId), eq(files.state, "ready"), isNull(files.journalEntryId)))
      .limit(1);

    const row = rows[0];
    if (!row?.itemId || !ALLOWED_PARENT_SET.has(row.parentKind)) return null;

    let filePath: string;
    try {
      filePath = this.resolvePath(row.storageKey);
    } catch {
      return null;
    }
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;

    const bytes = fs.readFileSync(filePath);
    if (bytes.length !== row.byteSize || sha256Hex(bytes) !== row.sha256) {
      return null;
    }

    return {
      file: {
        id: row.id,
        storageKey: row.storageKey,
        originalName: row.originalName,
        mediaType: row.mediaType,
        byteSize: row.byteSize,
        sha256: row.sha256,
        state: row.state,
        itemId: row.itemId,
        journalEntryId: null,
      },
      bytes,
    };
  }

  /**
   * Dedicated Journal photo reader (M5.1 / M5.2):
   * Strictly isolated from regular `/api/files/[id]`; verifies parent is a diary/idea entry and checksum matches.
   */
  async readReadyJournalFile(
    db: AppDatabase,
    fileId: string,
  ): Promise<{ file: StoredFileRecord; bytes: Buffer } | null> {
    if (!isValidUuid(fileId)) return null;
    const rows = await db
      .select({
        id: files.id,
        storageKey: files.storageKey,
        originalName: files.originalName,
        mediaType: files.mediaType,
        byteSize: files.byteSize,
        sha256: files.sha256,
        state: files.state,
        journalEntryId: files.journalEntryId,
        entryKind: journalEntries.kind,
      })
      .from(files)
      .innerJoin(journalEntries, eq(files.journalEntryId, journalEntries.id))
      .where(and(eq(files.id, fileId), eq(files.state, "ready"), isNull(files.itemId)))
      .limit(1);

    const row = rows[0];
    if (!row?.journalEntryId || (row.entryKind !== "diary" && row.entryKind !== "idea")) {
      return null;
    }

    let filePath: string;
    try {
      filePath = this.resolvePath(row.storageKey);
    } catch {
      return null;
    }
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;

    const bytes = fs.readFileSync(filePath);
    if (bytes.length !== row.byteSize || sha256Hex(bytes) !== row.sha256) {
      return null;
    }

    return {
      file: {
        id: row.id,
        storageKey: row.storageKey,
        originalName: row.originalName,
        mediaType: row.mediaType,
        byteSize: row.byteSize,
        sha256: row.sha256,
        state: row.state,
        itemId: null,
        journalEntryId: row.journalEntryId,
      },
      bytes,
    };
  }

  async listReadyJournalFiles(
    db: AppDatabase,
    journalEntryId: string,
  ): Promise<StoredFileRecord[]> {
    if (!isValidUuid(journalEntryId)) return [];
    const rows = await db
      .select()
      .from(files)
      .where(
        and(
          eq(files.journalEntryId, journalEntryId),
          eq(files.state, "ready"),
          isNull(files.itemId),
        ),
      )
      .orderBy(asc(files.createdAt));
    return rows.map((r) => ({
      id: r.id,
      storageKey: r.storageKey,
      originalName: r.originalName,
      mediaType: r.mediaType,
      byteSize: r.byteSize,
      sha256: r.sha256,
      state: r.state,
      itemId: r.itemId,
      journalEntryId: r.journalEntryId,
    }));
  }

  async deleteFile(
    db: AppDatabase,
    fileId: string,
  ): Promise<{ deleted: boolean; physicalRemoved: boolean }> {
    if (!isValidUuid(fileId)) return { deleted: false, physicalRemoved: false };

    // Regular attachment endpoint MUST NOT delete Journal files.
    const target = await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(files)
        .where(and(eq(files.id, fileId), isNull(files.journalEntryId)))
        .limit(1);
      if (existing.length === 0) return null;
      await tx
        .update(files)
        .set({ state: "pending_delete", itemId: null, journalEntryId: null, updatedAt: new Date() })
        .where(eq(files.id, fileId));
      return existing[0];
    });

    if (!target) return { deleted: false, physicalRemoved: false };

    let physicalRemoved = false;
    try {
      const fullPath = this.resolvePath(target.storageKey);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      physicalRemoved = true;
      await db.delete(files).where(and(eq(files.id, fileId), eq(files.state, "pending_delete")));
    } catch {
      physicalRemoved = false;
    }

    return { deleted: true, physicalRemoved };
  }

  async deleteJournalFile(
    db: AppDatabase,
    fileId: string,
  ): Promise<{ deleted: boolean; physicalRemoved: boolean }> {
    if (!isValidUuid(fileId)) return { deleted: false, physicalRemoved: false };

    const target = await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(files)
        .where(and(eq(files.id, fileId), isNull(files.itemId)))
        .limit(1);
      if (existing.length === 0 || !existing[0].journalEntryId) return null;
      await tx
        .update(files)
        .set({ state: "pending_delete", itemId: null, journalEntryId: null, updatedAt: new Date() })
        .where(eq(files.id, fileId));
      return existing[0];
    });

    if (!target) return { deleted: false, physicalRemoved: false };

    let physicalRemoved = false;
    try {
      const fullPath = this.resolvePath(target.storageKey);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      physicalRemoved = true;
      await db.delete(files).where(and(eq(files.id, fileId), eq(files.state, "pending_delete")));
    } catch {
      physicalRemoved = false;
    }

    return { deleted: true, physicalRemoved };
  }

  async purgePendingDeletes(db: AppDatabase): Promise<number> {
    const pending = await db.select().from(files).where(eq(files.state, "pending_delete"));
    let purged = 0;
    for (const row of pending) {
      try {
        const fullPath = this.resolvePath(row.storageKey);
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
        await db.delete(files).where(eq(files.id, row.id));
        purged++;
      } catch {
        // Leave pending_delete row intact for next retry.
      }
    }
    return purged;
  }
}
