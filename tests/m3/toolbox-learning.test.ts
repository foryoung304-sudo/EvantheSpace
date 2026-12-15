import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createCapture } from "@/features/home/server/capture-service";
import { createFocusItem } from "@/features/home/server/focus-service";
import {
  createItemLink,
  deleteItemLink,
  listTimelineEvents,
} from "@/features/home/server/timeline-service";
import {
  createLearningLog,
  createLearningPath,
  createLearningStep,
  createNote,
  deleteLearningPath,
  deleteLearningStep,
  deleteNote,
  getLearningLog,
  getLearningPath,
  getNoteWithBacklinks,
  listLearningPaths,
  reorderLearningSteps,
  updateLearningStep,
  updateNote,
} from "@/features/learning/server/learning-service";
import {
  analyzeText,
  convertTimestampLocal,
  formatTextStatsSummary,
  inspectJsonLocal,
} from "@/features/toolbox/registry";
import { listToolFavorites, setToolFavorite } from "@/features/toolbox/server/favorites-service";
import { initOwner } from "@/server/auth/service";
import { createPortableExport, readAndVerifyPortableExport } from "@/server/backup/export";
import { createRecoveryBackup, restoreRecoveryBackup } from "@/server/backup/recovery";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { timelineEvents } from "@/server/db/schema";

async function freshDb() {
  const handle = await createDatabaseHandle("pglite://memory");
  await applyMigrations(handle);
  await initOwner(handle.db, "m3-synthetic-passphrase-01", "Asia/Shanghai");
  return handle;
}

describe("M3.1 — Toolbox pure local analyzers & persisted tool_favorites", () => {
  it("analyzes empty text, Chinese/CJK, Latin words, CRLF/LF linebreaks, and UTF-8 bytes accurately", () => {
    expect(analyzeText("")).toEqual({
      chars: 0,
      charsNoSpaces: 0,
      cjkChars: 0,
      latinWords: 0,
      lines: 0,
      nonEmptyLines: 0,
      paragraphs: 0,
      utf8Bytes: 0,
    });

    const sample = "你好世界 Hello world!\r\n\r\n第二段 Neural-Net 2026\n   ";
    const stats = analyzeText(sample);
    expect(stats.cjkChars).toBe(7);
    expect(stats.latinWords).toBe(4); // Hello, world, Neural-Net, 2026
    expect(stats.lines).toBe(4);
    expect(stats.nonEmptyLines).toBe(2);
    expect(stats.paragraphs).toBe(2);
    expect(stats.utf8Bytes).toBe(Buffer.byteLength(sample, "utf8"));

    const summary = formatTextStatsSummary(stats);
    expect(summary).toContain("【文本统计摘要】");
    expect(summary).toContain("汉字：7");

    const j = inspectJsonLocal('{"a": 1, "b": {"c": [true, false]}}');
    expect(j.ok).toBe(true);
    if (j.ok) {
      expect(j.keyCount).toBe(3);
      expect(j.maxDepth).toBe(4);
    }

    const t = convertTimestampLocal("1797330000", "Asia/Shanghai");
    expect(t.ok).toBe(true);
    if (t.ok) {
      expect(t.unixSeconds).toBe(1797330000);
      expect(t.utcIso).toMatch(/^2026-12-15T/);
    }
  });

  it("persists tool favorites, rejects unknown tool keys, and writes zero timeline events", async () => {
    const handle = await freshDb();
    try {
      const bad = await setToolFavorite(handle.db, "unknown-tool", true);
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.status).toBe(400);

      const fav1 = await setToolFavorite(handle.db, "text-stats", true);
      expect(fav1.ok).toBe(true);
      expect(await listToolFavorites(handle.db)).toEqual(["text-stats"]);

      const fav2 = await setToolFavorite(handle.db, "text-stats", false);
      expect(fav2.ok).toBe(true);
      expect(await listToolFavorites(handle.db)).toEqual([]);

      // Per docs/DATABASE.md: tool favorites must NEVER emit timeline events
      const events = await handle.db.select().from(timelineEvents);
      expect(events).toHaveLength(0);
    } finally {
      await handle.close();
    }
  });
});

describe("M3.2 — Learning paths, empty progress, step reordering, and dependency-safe deletion", () => {
  it("reports null progress on empty path, preserves step IDs on reorder, and enforces delete guards", async () => {
    const handle = await freshDb();
    try {
      const pRes = await createLearningPath(handle.db, {
        title: "深度学习基础",
        goal: "掌握反向传播与注意力机制",
      });
      expect(pRes.ok).toBe(true);
      if (!pRes.ok) return;
      expect(pRes.path.totalSteps).toBe(0);
      expect(pRes.path.progressPercent).toBeNull();

      const s1 = await createLearningStep(handle.db, pRes.path.id, { title: "矩阵微积分" });
      const s2 = await createLearningStep(handle.db, pRes.path.id, { title: "反向传播" });
      expect(s1.ok && s2.ok).toBe(true);
      if (!s1.ok || !s2.ok) return;

      // Step creation MUST NOT emit a "created" timeline event per docs/DATABASE.md
      const stepEventsAfterCreate = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, s1.step.id));
      expect(stepEventsAfterCreate).toHaveLength(0);

      // Attach a log to s1 -> writing log MUST NOT complete s1
      const logRes = await createLearningLog(handle.db, {
        localDate: "2026-12-15",
        body: "推导了 Jacobians 与链式法则",
        stepId: s1.step.id,
      });
      expect(logRes.ok).toBe(true);
      if (!logRes.ok) return;

      const pathBeforeComplete = await getLearningPath(handle.db, pRes.path.id);
      expect(pathBeforeComplete?.completedSteps).toBe(0);
      expect(pathBeforeComplete?.progressPercent).toBe(0);

      // Reorder [s2, s1] in a single transaction -> IDs & attached log remain intact
      const reordered = await reorderLearningSteps(handle.db, pRes.path.id, [s2.step.id, s1.step.id]);
      expect(reordered.ok).toBe(true);
      if (!reordered.ok) return;
      expect(reordered.steps.map((s) => s.id)).toEqual([s2.step.id, s1.step.id]);
      expect(reordered.steps.map((s) => s.position)).toEqual([1, 2]);
      expect((await getLearningLog(handle.db, logRes.log.id))?.stepId).toBe(s1.step.id);

      // Complete s1 twice + reopen once -> idempotent events
      await updateLearningStep(handle.db, s1.step.id, { done: true });
      await updateLearningStep(handle.db, s1.step.id, { done: true });
      expect((await getLearningPath(handle.db, pRes.path.id))?.progressPercent).toBe(50);

      await updateLearningStep(handle.db, s1.step.id, { done: false });
      const stepEvents = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, s1.step.id));
      expect(stepEvents.map((e) => e.action).sort()).toEqual(["completed", "reopened"]);

      // Delete path while steps exist -> 409 blocked
      const delPathBlocked = await deleteLearningPath(handle.db, pRes.path.id);
      expect(delPathBlocked.ok).toBe(false);
      if (!delPathBlocked.ok) {
        expect(delPathBlocked.status).toBe(409);
        expect(delPathBlocked.stepCount).toBe(2);
      }

      // Delete s1 while log is attached -> 409 blocked; with detachDependencies -> log kept as standalone!
      const delStepBlocked = await deleteLearningStep(handle.db, s1.step.id);
      expect(delStepBlocked.ok).toBe(false);
      if (!delStepBlocked.ok) {
        expect(delStepBlocked.status).toBe(409);
        expect(delStepBlocked.logCount).toBe(1);
      }

      const delStepDetach = await deleteLearningStep(handle.db, s1.step.id, {
        detachDependencies: true,
      });
      expect(delStepDetach.ok).toBe(true);
      const detachedLog = await getLearningLog(handle.db, logRes.log.id);
      expect(detachedLog).not.toBeNull();
      expect(detachedLog?.stepId).toBeNull();
    } finally {
      await handle.close();
    }
  });
});

describe("M3.3 — Notes, Home↔Notes backlinks, filtered Timeline, and v3 Backup/Recovery", () => {
  it("supports bidirectional Home↔Note links, non-duplicated module timeline, and v3 backup recovery", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-m3-backup-"));
    const srcFilesDir = path.join(tmpDir, "src-files");
    const dstFilesDir = path.join(tmpDir, "dst-files");
    const portableFile = path.join(tmpDir, "m3-portable.enc");
    const recoveryFile = path.join(tmpDir, "m3-recovery.enc");

    const handle = await freshDb();
    const restoredHandle = await createDatabaseHandle("pglite://memory");
    try {
      await setToolFavorite(handle.db, "text-stats", true);
      const pathRes = await createLearningPath(handle.db, { title: "Transformer 专题" });
      expect(pathRes.ok).toBe(true);
      if (!pathRes.ok) return;

      const stepRes = await createLearningStep(handle.db, pathRes.path.id, {
        title: "Self-Attention 推导",
      });
      expect(stepRes.ok).toBe(true);
      if (!stepRes.ok) return;

      const noteRes = await createNote(handle.db, {
        title: "Scaled Dot-Product 缩放因子",
        body: "除以 sqrt(d_k) 以避免 softmax 梯度饱和。",
        stepId: stepRes.step.id,
      });
      const focusRes = await createFocusItem(handle.db, {
        localDate: "2026-12-15",
        title: "复盘 Attention 笔记",
      });
      const capRes = await createCapture(handle.db, { body: "记录一个关于方差缩放的灵感" });
      expect(noteRes.ok && focusRes.ok && capRes.ok).toBe(true);
      if (!noteRes.ok || !focusRes.ok || !capRes.ok) return;

      // Link both Focus and Capture -> Note
      expect((await createItemLink(handle.db, focusRes.item.id, noteRes.note.id)).ok).toBe(true);
      expect((await createItemLink(handle.db, capRes.capture.id, noteRes.note.id)).ok).toBe(true);

      const hydratedNote = await getNoteWithBacklinks(handle.db, noteRes.note.id);
      expect(hydratedNote?.backlinks).toHaveLength(2);
      expect(hydratedNote?.backlinks?.map((b) => b.kind).sort()).toEqual([
        "captures",
        "focus_items",
      ]);

      // Unlinking capture preserves both capture and note
      expect(await deleteItemLink(handle.db, capRes.capture.id, noteRes.note.id)).toBe(true);
      expect((await getNoteWithBacklinks(handle.db, noteRes.note.id))?.backlinks).toHaveLength(1);

      // Update note title -> Timeline displays latest title with zero duplicates
      const updatedNote = await updateNote(handle.db, noteRes.note.id, {
        title: "Scaled Dot-Product 缩放因子（修订）",
        expectedUpdatedAt: noteRes.note.updatedAt,
      });
      expect(updatedNote.ok).toBe(true);

      const learningTl = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        kinds: ["learning_paths", "learning_steps", "learning_logs", "notes"],
      });
      const tlIds = learningTl.events.map((e) => e.id);
      expect(new Set(tlIds).size).toBe(tlIds.length);
      expect(learningTl.events.some((e) => e.summary === "Scaled Dot-Product 缩放因子（修订）")).toBe(
        true,
      );

      // v3 Portable Export & Recovery Backup round-trip
      await createPortableExport(handle.db, srcFilesDir, portableFile, "m3-export-pass");
      const inspected = readAndVerifyPortableExport(portableFile, "m3-export-pass");
      expect(inspected.formatVersion).toBe(4);
      expect(inspected.counts.toolFavorites).toBe(1);
      expect(inspected.counts.learningPaths).toBe(1);
      expect(inspected.counts.learningSteps).toBe(1);
      expect(inspected.counts.notes).toBe(1);

      await createRecoveryBackup(handle.db, srcFilesDir, recoveryFile, "m3-recovery-pass");
      const rec = await restoreRecoveryBackup(
        restoredHandle,
        dstFilesDir,
        recoveryFile,
        "m3-recovery-pass",
      );
      expect(rec.sessionsCleared).toBe(true);
      expect(await listToolFavorites(restoredHandle.db)).toEqual(["text-stats"]);
      const restoredPaths = await listLearningPaths(restoredHandle.db);
      expect(restoredPaths).toHaveLength(1);
      expect(restoredPaths[0]?.steps).toHaveLength(1);
      const restoredNote = await getNoteWithBacklinks(restoredHandle.db, noteRes.note.id);
      expect(restoredNote?.title).toBe("Scaled Dot-Product 缩放因子（修订）");
      expect(restoredNote?.backlinks).toHaveLength(1);

      // Delete note cascades item_links and timeline_events cleanly
      expect(await deleteNote(handle.db, noteRes.note.id)).toBe(true);
      const remainingNoteEvents = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, noteRes.note.id));
      expect(remainingNoteEvents).toHaveLength(0);
    } finally {
      await handle.close();
      await restoredHandle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
