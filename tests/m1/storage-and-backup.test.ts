import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { LoginRateLimiter } from "@/server/auth/rate-limit";
import { initOwner, loginWithPassword } from "@/server/auth/service";
import { validateSessionToken } from "@/server/auth/session";
import { createPortableExport, readAndVerifyPortableExport } from "@/server/backup/export";
import { createRecoveryBackup, restoreRecoveryBackup } from "@/server/backup/recovery";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { files, items } from "@/server/db/schema";
import { PrivateFileStore, resolveSafeStoragePath, sha256Hex } from "@/server/storage/files";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

// Minimal valid 1x1 PNG header bytes for synthetic media-type testing.
const SYNTHETIC_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe("M1.3 & M1.4 — Private file storage, encrypted export, and isolated disaster recovery", () => {
  it("enforces path containment, parent kind whitelist, magic-byte validation, staged isolation, and deletion", async () => {
    const storageDir = makeTempDir("evanthe-m1-files-");
    const handle = await createDatabaseHandle("pglite://memory");
    await applyMigrations(handle);
    const store = new PrivateFileStore(storageDir);

    try {
      // Path traversal must throw
      expect(() => resolveSafeStoragePath(storageDir, "../outside")).toThrow();
      expect(() => resolveSafeStoragePath(storageDir, "not-a-uuid")).toThrow();

      // Synthetic parent items: one allowed ('notes'), one disallowed ('focus_items')
      const noteId = crypto.randomUUID();
      const focusId = crypto.randomUUID();
      await handle.db.insert(items).values([
        { id: noteId, kind: "notes" },
        { id: focusId, kind: "focus_items" },
      ]);

      // Reject disallowed parent kind
      const badParent = await store.stageAndAttach(handle.db, {
        itemId: focusId,
        originalName: "note.txt",
        mediaType: "text/plain",
        bytes: Buffer.from("synthetic text"),
      });
      expect(badParent.ok).toBe(false);
      if (!badParent.ok) expect(badParent.status).toBe(404);

      // Reject fake PNG (HTML masquerading as PNG)
      const spoofed = await store.stageAndAttach(handle.db, {
        itemId: noteId,
        originalName: "evil.png",
        mediaType: "image/png",
        bytes: Buffer.from("<script>alert(1)</script>"),
      });
      expect(spoofed.ok).toBe(false);
      if (!spoofed.ok) expect(spoofed.status).toBe(415);

      // Valid PNG upload
      const uploaded = await store.stageAndAttach(handle.db, {
        itemId: noteId,
        originalName: "../../diagram.png",
        mediaType: "image/png",
        bytes: SYNTHETIC_PNG,
      });
      expect(uploaded.ok).toBe(true);
      if (!uploaded.ok) return;
      expect(uploaded.file.originalName).toBe("diagram.png");
      expect(uploaded.file.sha256).toBe(sha256Hex(SYNTHETIC_PNG));

      // Authorized read succeeds
      const read = await store.readReadyFile(handle.db, uploaded.file.id);
      expect(read).not.toBeNull();
      expect(read?.bytes.equals(SYNTHETIC_PNG)).toBe(true);

      // Half-written / staged record is NEVER readable
      const stagedId = crypto.randomUUID();
      await handle.db.insert(files).values({
        id: stagedId,
        storageKey: crypto.randomUUID(),
        originalName: "half.txt",
        mediaType: "text/plain",
        byteSize: 4,
        sha256: sha256Hex(Buffer.from("half")),
        state: "staged",
        itemId: null,
      });
      expect(await store.readReadyFile(handle.db, stagedId)).toBeNull();

      // Deletion removes physical bytes and revokes read
      const del = await store.deleteFile(handle.db, uploaded.file.id);
      expect(del).toEqual({ deleted: true, physicalRemoved: true });
      expect(await store.readReadyFile(handle.db, uploaded.file.id)).toBeNull();
      expect(fs.existsSync(path.join(storageDir, uploaded.file.storageKey))).toBe(false);
    } finally {
      await handle.close();
    }
  });

  it("creates verified encrypted portable exports and performs full isolated recovery while aborting on tampering or missing files", async () => {
    const srcStorage = makeTempDir("evanthe-m1-src-");
    const dstStorage = makeTempDir("evanthe-m1-dst-");
    const archiveDir = makeTempDir("evanthe-m1-arch-");

    const srcHandle = await createDatabaseHandle("pglite://memory");
    const dstHandle = await createDatabaseHandle("pglite://memory");
    await applyMigrations(srcHandle);

    const limiter = new LoginRateLimiter();

    try {
      await initOwner(srcHandle.db, "owner-secret-passphrase-2026", "Europe/Zurich");
      const login = await loginWithPassword(
        srcHandle.db,
        "owner-secret-passphrase-2026",
        "127.0.0.1",
        { limiter },
      );
      expect(login.ok).toBe(true);
      if (!login.ok) return;

      const paperId = crypto.randomUUID();
      await srcHandle.db.insert(items).values({ id: paperId, kind: "papers" });

      const srcStore = new PrivateFileStore(srcStorage);
      const docBytes = Buffer.from("# Synthetic Research Note\nAll values synthetic.\n", "utf8");
      const attached = await srcStore.stageAndAttach(srcHandle.db, {
        itemId: paperId,
        originalName: "synthetic-note.md",
        mediaType: "text/markdown",
        bytes: docBytes,
      });
      expect(attached.ok).toBe(true);
      if (!attached.ok) return;

      // 1. Portable encrypted export excludes credentials/sessions and verifies independently
      const exportPath = path.join(archiveDir, "portable.evsp");
      const exportRes = await createPortableExport(
        srcHandle.db,
        srcStorage,
        exportPath,
        "archive-key-2026",
      );
      expect(exportRes.itemCount).toBe(1);
      expect(exportRes.fileCount).toBe(1);

      const verifiedExport = readAndVerifyPortableExport(exportPath, "archive-key-2026");
      expect(verifiedExport.owner.timeZone).toBe("Europe/Zurich");
      expect("passwordHash" in verifiedExport.owner).toBe(false);
      expect(JSON.stringify(verifiedExport)).not.toContain("owner-secret-passphrase-2026");
      expect(verifiedExport.files[0].sha256).toBe(sha256Hex(docBytes));

      // Wrong passphrase fails decryption
      expect(() => readAndVerifyPortableExport(exportPath, "wrong-archive-key")).toThrow();

      // 2. Recovery backup + tampered archive rejection
      const backupPath = path.join(archiveDir, "recovery.evsp");
      const backupRes = await createRecoveryBackup(
        srcHandle.db,
        srcStorage,
        backupPath,
        "backup-key-2026",
      );
      expect(backupRes.fileCount).toBe(1);

      const tamperedPath = path.join(archiveDir, "tampered.evsp");
      const rawArchive = fs.readFileSync(backupPath);
      rawArchive[rawArchive.length - 1] ^= 0xff;
      fs.writeFileSync(tamperedPath, rawArchive);

      await expect(
        restoreRecoveryBackup(dstHandle, dstStorage, tamperedPath, "backup-key-2026"),
      ).rejects.toThrow();

      // 3. Valid isolated recovery into empty target DB + empty private storage
      const restored = await restoreRecoveryBackup(
        dstHandle,
        dstStorage,
        backupPath,
        "backup-key-2026",
      );
      expect(restored).toEqual({ itemCount: 1, fileCount: 1, sessionsCleared: true });

      // Old session MUST be invalidated after restore
      expect(await validateSessionToken(dstHandle.db, login.token)).toBeNull();

      // Owner can log in on restored DB and read restored attachment bytes
      const postLogin = await loginWithPassword(
        dstHandle.db,
        "owner-secret-passphrase-2026",
        "127.0.0.1",
        { limiter: new LoginRateLimiter() },
      );
      expect(postLogin.ok).toBe(true);
      if (postLogin.ok) expect(postLogin.timeZone).toBe("Europe/Zurich");

      const dstStore = new PrivateFileStore(dstStorage);
      const restoredFile = await dstStore.readReadyFile(dstHandle.db, attached.file.id);
      expect(restoredFile?.bytes.equals(docBytes)).toBe(true);

      // 4. Missing original file on source MUST abort backup cleanly
      fs.unlinkSync(path.join(srcStorage, attached.file.storageKey));
      await expect(
        createRecoveryBackup(
          srcHandle.db,
          srcStorage,
          path.join(archiveDir, "should-fail.evsp"),
          "backup-key-2026",
        ),
      ).rejects.toThrow(/缺失就绪原件/);

      // Ensure DB still intact on failed backup
      const remaining = await srcHandle.db
        .select()
        .from(files)
        .where(eq(files.id, attached.file.id));
      expect(remaining).toHaveLength(1);
    } finally {
      await srcHandle.close();
      await dstHandle.close();
    }
  });
});
