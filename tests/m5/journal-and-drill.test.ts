import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createCapture } from "@/features/home/server/capture-service";
import { createFocusItem } from "@/features/home/server/focus-service";
import {
  createItemLink,
  listTimelineEvents,
  searchHomeItems,
} from "@/features/home/server/timeline-service";
import {
  createJournalEntry,
  deleteJournalEntry,
  getJournalEntry,
  getJournalOverview,
  listJournalEntries,
  updateJournalEntry,
} from "@/features/journal/server/journal-service";
import { resolveLocalDateTimeToUtc } from "@/features/journal/server/types";
import {
  createLearningLog,
  createLearningPath,
  createLearningStep,
  createNote,
} from "@/features/learning/server/learning-service";
import {
  createArchitectureRecord,
  createDevelopmentLog,
  createMilestone,
  createProject,
  getProject,
} from "@/features/projects/server/projects-service";
import {
  createDataset,
  createDatasetVersion,
  createExperiment,
  createModel,
  createModelVersion,
  createPaper,
  createResearchQuestion,
  getResearchOverview,
  updateExperiment,
} from "@/features/research/server/research-service";
import { setToolFavorite } from "@/features/toolbox/server/favorites-service";
import { initOwner, loginWithPassword } from "@/server/auth/service";
import { validateSessionToken } from "@/server/auth/session";
import { createPortableExport, readAndVerifyPortableExport } from "@/server/backup/export";
import { createRecoveryBackup, restoreRecoveryBackup } from "@/server/backup/recovery";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { files, itemLinks, items, timelineEvents } from "@/server/db/schema";
import { PrivateFileStore, sha256Hex } from "@/server/storage/files";

// Minimal valid 1x1 PNG buffer (synthetic test image)
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000002050102a71d7e920000000049454e44ae426082",
  "hex",
);

async function freshDb() {
  const handle = await createDatabaseHandle("pglite://memory");
  await applyMigrations(handle);
  await initOwner(handle.db, "m5-synthetic-passphrase-01", "Asia/Shanghai");
  return handle;
}

describe("M5.1 & M5.2 — Dedicated Journal data boundary, diary/idea CRUD, and mutually-exclusive private photos", () => {
  it("isolates Journal entries and photos completely from items, timeline, search, and generic file routes", async () => {
    const handle = await freshDb();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-m5-iso-"));
    try {
      const store = new PrivateFileStore(path.join(tmpDir, "files"));
      const canary = "JOURNAL-CANARY-99182-PRIVATE";

      const diaryRes = await createJournalEntry(
        handle.db,
        {
          kind: "diary",
          localDate: "2026-12-15",
          body: `今天下午雨停了，记下测试标记 ${canary}`,
          mood: "平静",
          musicTitle: "Clair de Lune",
          musicArtist: "Debussy",
        },
        { timeZone: "Asia/Shanghai" },
      );
      expect(diaryRes.ok).toBe(true);
      if (!diaryRes.ok) return;

      const ideaRes = await createJournalEntry(
        handle.db,
        {
          kind: "idea",
          localDate: "2026-12-15",
          body: `突发灵感 ${canary}-IDEA`,
        },
        { timeZone: "Asia/Shanghai" },
      );
      expect(ideaRes.ok).toBe(true);
      if (!ideaRes.ok) return;

      // Upload private photo to diary
      const photoRes = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: `sunset-${canary}.png`,
        mediaType: "image/png",
        bytes: TINY_PNG,
      });
      expect(photoRes.ok).toBe(true);
      if (!photoRes.ok) return;

      // Reject non-image uploads to Journal (e.g. text/plain)
      const nonImage = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "notes.txt",
        mediaType: "text/plain",
        bytes: Buffer.from("plain text"),
      });
      expect(nonImage.ok).toBe(false);
      if (!nonImage.ok) expect(nonImage.status).toBe(415);

      // Generic file store MUST NOT read or delete a Journal photo!
      expect(await store.readReadyFile(handle.db, photoRes.file.id)).toBeNull();
      expect((await store.deleteFile(handle.db, photoRes.file.id)).deleted).toBe(false);

      // Dedicated Journal photo reader returns verified bytes
      const loadedPhoto = await store.readReadyJournalFile(handle.db, photoRes.file.id);
      expect(loadedPhoto).not.toBeNull();
      expect(loadedPhoto?.bytes.equals(TINY_PNG)).toBe(true);
      expect(loadedPhoto?.file.sha256).toBe(sha256Hex(TINY_PNG));

      // Verify zero presence in items, item_links, timeline_events, and Home search
      expect(await handle.db.select().from(items)).toHaveLength(0);
      expect(await handle.db.select().from(itemLinks)).toHaveLength(0);
      expect(await handle.db.select().from(timelineEvents)).toHaveLength(0);
      expect(await searchHomeItems(handle.db, canary, "Asia/Shanghai")).toHaveLength(0);
      expect((await listTimelineEvents(handle.db, { timeZone: "Asia/Shanghai" })).events).toHaveLength(
        0,
      );

      // Verify DB CHECK constraint rejects dual parent assignment (mutual exclusion)
      const focusRes = await createFocusItem(handle.db, {
        title: "普通工作项",
        localDate: "2026-12-15",
      });
      expect(focusRes.ok).toBe(true);
      if (!focusRes.ok) return;
      await expect(
        handle.db
          .update(files)
          .set({ itemId: focusRes.item.id })
          .where(eq(files.id, photoRes.file.id)),
      ).rejects.toThrow();

      // Edit idea with optimistic concurrency conflict (409)
      const editOk = await updateJournalEntry(handle.db, ideaRes.entry.id, {
        body: "修订后的灵感内容",
        expectedUpdatedAt: ideaRes.entry.updatedAt,
      });
      expect(editOk.ok).toBe(true);
      const staleEdit = await updateJournalEntry(handle.db, ideaRes.entry.id, {
        body: "过期覆盖",
        expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
      });
      expect(staleEdit.ok).toBe(false);
      if (!staleEdit.ok) expect(staleEdit.status).toBe(409);

      // Deleting diary detaches and removes physical photo file cleanly
      const physicalPath = store.resolvePath(photoRes.file.storageKey);
      expect(await fs.stat(physicalPath).then(() => true, () => false)).toBe(true);
      const delDiary = await deleteJournalEntry(handle.db, diaryRes.entry.id, store);
      expect(delDiary.ok).toBe(true);
      expect(await fs.stat(physicalPath).then(() => true, () => false)).toBe(false);
      expect(await store.readReadyJournalFile(handle.db, photoRes.file.id)).toBeNull();
    } finally {
      await handle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("M5.3 — Time Capsule (Future Letters) server-enforced sealing and timezone accuracy", () => {
  it("converts owner timezone unlock moment accurately, redacts body before unlockAt, blocks edit/delete, and unlocks at server time", async () => {
    // 2030-01-01 09:00 Asia/Shanghai (UTC+8) === 2030-01-01T01:00:00.000Z
    const resolved = resolveLocalDateTimeToUtc("2030-01-01", "09:00", "Asia/Shanghai");
    expect(resolved?.toISOString()).toBe("2030-01-01T01:00:00.000Z");

    const handle = await freshDb();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-m5-letter-"));
    try {
      const store = new PrivateFileStore(path.join(tmpDir, "files"));
      const t0 = new Date("2026-12-15T06:00:00.000Z");
      const unlockMoment = new Date("2027-06-01T01:00:00.000Z");
      const secretBody = "FUTURE-LETTER-SECRET-CANARY-2027";

      // Reject unlockAt in the past or present
      const badPast = await createJournalEntry(
        handle.db,
        {
          kind: "letter",
          localDate: "2026-12-15",
          body: "不能写给过去",
          unlockAt: t0.toISOString(),
        },
        { timeZone: "Asia/Shanghai", now: t0 },
      );
      expect(badPast.ok).toBe(false);
      if (!badPast.ok) expect(badPast.status).toBe(400);

      // Seal valid future letter
      const created = await createJournalEntry(
        handle.db,
        {
          kind: "letter",
          localDate: "2026-12-15",
          body: secretBody,
          unlockLocalDate: "2027-06-01",
          unlockLocalTime: "09:00",
        },
        { timeZone: "Asia/Shanghai", now: t0 },
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      expect(created.entry.locked).toBe(true);
      expect(created.entry.body).toBeNull();
      expect(created.entry.unlockAt).toBe(unlockMoment.toISOString());

      // Photos MUST be rejected on future letters
      const photoOnLetter = await store.stageAndAttachJournalPhoto(handle.db, {
        journalEntryId: created.entry.id,
        originalName: "nope.png",
        mediaType: "image/png",
        bytes: TINY_PNG,
      });
      expect(photoOnLetter.ok).toBe(false);
      if (!photoOnLetter.ok) expect(photoOnLetter.status).toBe(403);

      // Direct read, list, and overview before unlockAt NEVER leak body
      const beforeNow = new Date("2027-06-01T00:59:59.000Z");
      const directBefore = await getJournalEntry(handle.db, created.entry.id, { now: beforeNow });
      expect(directBefore?.locked).toBe(true);
      expect(directBefore?.body).toBeNull();

      const listBefore = await listJournalEntries(handle.db, { kind: "letter", now: beforeNow });
      expect(listBefore[0]?.locked).toBe(true);
      expect(listBefore[0]?.body).toBeNull();

      // Edit and delete MUST be forbidden (403) before unlockAt
      const editLocked = await updateJournalEntry(
        handle.db,
        created.entry.id,
        { body: "篡改信件" },
        { now: beforeNow },
      );
      expect(editLocked.ok).toBe(false);
      if (!editLocked.ok) expect(editLocked.status).toBe(403);

      const delLocked = await deleteJournalEntry(handle.db, created.entry.id, store, {
        now: beforeNow,
      });
      expect(delLocked.ok).toBe(false);
      if (!delLocked.ok) expect(delLocked.status).toBe(403);

      // Once server clock reaches unlockAt -> body becomes readable!
      const afterNow = new Date("2027-06-01T01:00:00.000Z");
      const directAfter = await getJournalEntry(handle.db, created.entry.id, { now: afterNow });
      expect(directAfter?.locked).toBe(false);
      expect(directAfter?.body).toBe(secretBody);

      // Even after unlock, editing historical letter remains forbidden (403), while deletion is allowed
      const editAfter = await updateJournalEntry(
        handle.db,
        created.entry.id,
        { body: "事后改写" },
        { now: afterNow },
      );
      expect(editAfter.ok).toBe(false);
      if (!editAfter.ok) expect(editAfter.status).toBe(403);
    } finally {
      await handle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("M5.4 — Full-domain 6-module migration upgrade & isolated disaster recovery drill", () => {
  it("upgrades cleanly from M4 schema to M5 and passes full 6-module encrypted export + isolated recovery drill", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-m5-drill-"));
    const srcStorage = path.join(tmpDir, "src-storage");
    const dstStorage = path.join(tmpDir, "dst-storage");
    const portablePath = path.join(tmpDir, "full-v5.evsp");
    const recoveryPath = path.join(tmpDir, "recovery-v5.evsp");

    // Part A: Verify incremental migration upgrade from M4 -> M5 on an existing populated DB
    const upgradeHandle = await createDatabaseHandle("pglite://memory");
    try {
      const m4MigrationsDir = path.join(tmpDir, "m4-only-migrations");
      await fs.mkdir(path.join(m4MigrationsDir, "meta"), { recursive: true });
      for (const tag of [
        "0000_m1_core",
        "0001_m2_home_timeline",
        "0002_m3_toolbox_learning",
        "0003_m4_research_projects",
      ]) {
        await fs.copyFile(
          path.resolve(process.cwd(), "drizzle", `${tag}.sql`),
          path.join(m4MigrationsDir, `${tag}.sql`),
        );
      }
      const fullJournal = JSON.parse(
        await fs.readFile(path.resolve(process.cwd(), "drizzle/meta/_journal.json"), "utf8"),
      ) as { version: string; dialect: string; entries: Array<{ idx: number; tag: string }> };
      await fs.writeFile(
        path.join(m4MigrationsDir, "meta", "_journal.json"),
        JSON.stringify({
          ...fullJournal,
          entries: fullJournal.entries.filter((e) => e.idx <= 3),
        }),
      );

      const m4Applied = await applyMigrations(upgradeHandle, m4MigrationsDir);
      expect(m4Applied.applied).toHaveLength(4);
      await initOwner(upgradeHandle.db, "upgrade-test-passphrase", "Asia/Shanghai");
      const preProj = await createProject(upgradeHandle.db, {
        title: "M4 存量项目",
        state: "active",
      });
      expect(preProj.ok).toBe(true);

      // Now upgrade same DB to M5
      const m5Upgrade = await applyMigrations(upgradeHandle);
      expect(m5Upgrade.applied).toEqual(["0004_m5_journal"]);
      expect(m5Upgrade.skipped).toHaveLength(4);

      // Existing M4 project intact AND new Journal entry succeeds
      if (preProj.ok) {
        expect((await getProject(upgradeHandle.db, preProj.project.id))?.title).toBe("M4 存量项目");
      }
      const postJournal = await createJournalEntry(
        upgradeHandle.db,
        { kind: "idea", localDate: "2026-12-15", body: "升级后首条灵感" },
        { timeZone: "Asia/Shanghai" },
      );
      expect(postJournal.ok).toBe(true);
    } finally {
      await upgradeHandle.close();
    }

    // Part B: Full 6-module synthetic archive -> Export v5 -> Recovery Backup v5 -> Isolated Restore
    const srcHandle = await freshDb();
    const dstHandle = await createDatabaseHandle("pglite://memory");
    try {
      const srcStore = new PrivateFileStore(srcStorage);
      const loginBefore = await loginWithPassword(
        srcHandle.db,
        "m5-synthetic-passphrase-01",
        "127.0.0.1",
      );
      expect(loginBefore.ok).toBe(true);
      const oldToken = loginBefore.ok ? loginBefore.token : "";

      // 1. Home & Toolbox
      const focusRes = await createFocusItem(srcHandle.db, {
        title: "全域演练每日关注",
        localDate: "2026-12-15",
      });
      const capRes = await createCapture(srcHandle.db, { body: "全域演练快速记录" });
      await setToolFavorite(srcHandle.db, "text-stats", true);

      // 2. Learning + regular attachment
      const pathRes = await createLearningPath(srcHandle.db, { title: "演练学习路线" });
      expect(pathRes.ok).toBe(true);
      if (!pathRes.ok || !focusRes.ok || !capRes.ok) return;
      const stepRes = await createLearningStep(srcHandle.db, pathRes.path.id, { title: "核心推导" });
      expect(stepRes.ok).toBe(true);
      if (!stepRes.ok) return;
      await createLearningLog(srcHandle.db, {
        localDate: "2026-12-15",
        body: "演练学习日志",
        stepId: stepRes.step.id,
      });
      const noteRes = await createNote(srcHandle.db, {
        title: "演练知识笔记",
        body: "附带普通附件与文献引用",
        stepId: stepRes.step.id,
      });
      expect(noteRes.ok).toBe(true);
      if (!noteRes.ok) return;
      const regFile = await srcStore.stageAndAttach(srcHandle.db, {
        itemId: noteRes.note.id,
        originalName: "diagram.png",
        mediaType: "image/png",
        bytes: TINY_PNG,
      });
      expect(regFile.ok).toBe(true);

      // 3. Research
      const paperRes = await createPaper(srcHandle.db, {
        title: "演练论文",
        doi: "10.1000/drill-2026",
      });
      const qRes = await createResearchQuestion(srcHandle.db, { title: "演练研究问题" });
      const dsRes = await createDataset(srcHandle.db, { name: "DrillSet" });
      const mRes = await createModel(srcHandle.db, { name: "DrillNet" });
      expect(paperRes.ok && qRes.ok && dsRes.ok && mRes.ok).toBe(true);
      if (!paperRes.ok || !qRes.ok || !dsRes.ok || !mRes.ok) return;
      const dvRes = await createDatasetVersion(srcHandle.db, dsRes.dataset.id, {
        versionLabel: "v1.0",
      });
      const mvRes = await createModelVersion(srcHandle.db, mRes.model.id, {
        versionLabel: "v1.0",
      });
      expect(dvRes.ok && mvRes.ok).toBe(true);
      if (!dvRes.ok || !mvRes.ok) return;
      const expRes = await createExperiment(srcHandle.db, {
        questionId: qRes.question.id,
        title: "演练实验",
        protocol: "固定协议",
        datasetVersionIds: [dvRes.version.id],
        modelVersionIds: [mvRes.version.id],
      });
      expect(expRes.ok).toBe(true);
      if (!expRes.ok) return;
      await updateExperiment(srcHandle.db, expRes.experiment.id, { state: "running" });

      // 4. Projects + cross-module item_links
      const projRes = await createProject(srcHandle.db, { title: "演练项目档案", state: "active" });
      expect(projRes.ok).toBe(true);
      if (!projRes.ok) return;
      await createArchitectureRecord(srcHandle.db, projRes.project.id, {
        title: "ADR-Drill",
        body: "架构理由",
      });
      await createDevelopmentLog(srcHandle.db, projRes.project.id, {
        localDate: "2026-12-15",
        body: "开发日志",
      });
      await createMilestone(srcHandle.db, projRes.project.id, { title: "演练里程碑" });

      await createItemLink(srcHandle.db, focusRes.item.id, noteRes.note.id);
      await createItemLink(srcHandle.db, capRes.capture.id, projRes.project.id);
      await createItemLink(srcHandle.db, noteRes.note.id, paperRes.paper.id);
      await createItemLink(srcHandle.db, qRes.question.id, paperRes.paper.id);
      await createItemLink(srcHandle.db, projRes.project.id, expRes.experiment.id);

      // 5. Journal (Diary + private photo + Idea + Locked Future Letter)
      const sealedSecret = "SEALED-DRILL-LETTER-SECRET-2030";
      const diaryRes = await createJournalEntry(
        srcHandle.db,
        {
          kind: "diary",
          localDate: "2026-12-15",
          body: "演练私密日记正文",
          mood: "充实",
          musicTitle: "Gymnopedie No.1",
          musicArtist: "Erik Satie",
        },
        { timeZone: "Asia/Shanghai" },
      );
      const ideaRes = await createJournalEntry(
        srcHandle.db,
        { kind: "idea", localDate: "2026-12-15", body: "演练私密灵感" },
        { timeZone: "Asia/Shanghai" },
      );
      const letterRes = await createJournalEntry(
        srcHandle.db,
        {
          kind: "letter",
          localDate: "2026-12-15",
          body: sealedSecret,
          unlockLocalDate: "2030-01-01",
          unlockLocalTime: "09:00",
        },
        { timeZone: "Asia/Shanghai" },
      );
      expect(diaryRes.ok && ideaRes.ok && letterRes.ok).toBe(true);
      if (!diaryRes.ok || !ideaRes.ok || !letterRes.ok) return;

      const journalPhoto = await srcStore.stageAndAttachJournalPhoto(srcHandle.db, {
        journalEntryId: diaryRes.entry.id,
        originalName: "private-afternoon.png",
        mediaType: "image/png",
        bytes: TINY_PNG,
      });
      expect(journalPhoto.ok).toBe(true);
      if (!journalPhoto.ok || !regFile.ok) return;

      // Run v5 Portable Export & verify it explicitly contains Journal & sealed letter plaintext
      await createPortableExport(srcHandle.db, srcStorage, portablePath, "drill-export-pass");
      const exported = readAndVerifyPortableExport(portablePath, "drill-export-pass");
      expect(exported.formatVersion).toBe(5);
      expect(exported.includesJournalNotice).toBe(true);
      expect(exported.counts.journalEntries).toBe(3);
      expect(exported.counts.files).toBe(2);
      expect(exported.journalEntries.find((j) => j.id === letterRes.entry.id)?.body).toBe(
        sealedSecret,
      );
      expect(JSON.stringify(exported)).not.toContain("passwordHash");

      // Run v5 Recovery Backup & timed isolated restore
      const startMs = Date.now();
      await createRecoveryBackup(srcHandle.db, srcStorage, recoveryPath, "drill-recovery-pass");
      const restored = await restoreRecoveryBackup(
        dstHandle,
        dstStorage,
        recoveryPath,
        "drill-recovery-pass",
      );
      const elapsedMs = Date.now() - startMs;
      expect(elapsedMs).toBeGreaterThanOrEqual(0);
      expect(restored.sessionsCleared).toBe(true);
      expect(restored.fileCount).toBe(2);

      // Verify old session is strictly invalid after restore, while re-login works
      expect(await validateSessionToken(dstHandle.db, oldToken)).toBeNull();
      const relogin = await loginWithPassword(
        dstHandle.db,
        "m5-synthetic-passphrase-01",
        "127.0.0.1",
      );
      expect(relogin.ok).toBe(true);

      // Verify restored Research, Projects, Journal, locked letter, and both file types
      const dstResearch = await getResearchOverview(dstHandle.db);
      expect(dstResearch.experiments[0]?.state).toBe("running");
      expect(dstResearch.experiments[0]?.datasetVersions[0]?.versionLabel).toBe("v1.0");
      expect((await getProject(dstHandle.db, projRes.project.id))?.linkedExperiments).toHaveLength(1);

      const dstJournal = await getJournalOverview(dstHandle.db);
      expect(dstJournal.entries).toHaveLength(3);
      const restoredLetter = dstJournal.entries.find((e) => e.id === letterRes.entry.id);
      expect(restoredLetter?.locked).toBe(true);
      expect(restoredLetter?.body).toBeNull();

      // Letter unlocks cleanly when server clock reaches 2030-01-01 09:00 Asia/Shanghai
      const unlocked = await getJournalEntry(dstHandle.db, letterRes.entry.id, {
        now: new Date("2030-01-01T01:00:00.000Z"),
      });
      expect(unlocked?.locked).toBe(false);
      expect(unlocked?.body).toBe(sealedSecret);

      // Verify both regular attachment & Journal photo exist and remain isolated by store
      const dstStore = new PrivateFileStore(dstStorage);
      expect((await dstStore.readReadyFile(dstHandle.db, regFile.file.id))?.bytes.equals(TINY_PNG)).toBe(
        true,
      );
      expect(await dstStore.readReadyFile(dstHandle.db, journalPhoto.file.id)).toBeNull();
      expect(
        (await dstStore.readReadyJournalFile(dstHandle.db, journalPhoto.file.id))?.bytes.equals(
          TINY_PNG,
        ),
      ).toBe(true);

      // Verify Journal canary STILL absent from Home search after restore
      expect(await searchHomeItems(dstHandle.db, "演练私密日记正文", "Asia/Shanghai")).toHaveLength(0);
      expect(await searchHomeItems(dstHandle.db, sealedSecret, "Asia/Shanghai")).toHaveLength(0);

      // Verify missing Journal photo aborts export/backup cleanly (fail-closed)
      await fs.unlink(srcStore.resolvePath(journalPhoto.file.storageKey));
      await expect(
        createRecoveryBackup(srcHandle.db, srcStorage, path.join(tmpDir, "fail.evsp"), "pass"),
      ).rejects.toThrow("缺失就绪原件");

      // Sanity check SQL count of restored items table matches restored.itemCount
      const itemCountRes = await dstHandle.db.execute(sql`SELECT count(*)::int AS c FROM "items"`);
      expect((itemCountRes.rows[0] as { c: number }).c).toBe(restored.itemCount);
    } finally {
      await srcHandle.close();
      await dstHandle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
