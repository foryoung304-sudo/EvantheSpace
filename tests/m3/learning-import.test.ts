import { describe, expect, it } from "vitest";
import { createFocusItem, listFocusByRange } from "@/features/home/server/focus-service";
import { listTimelineEvents } from "@/features/home/server/timeline-service";
import { createJournalEntry } from "@/features/journal/server/journal-service";
import { parseLearningImportInput } from "@/features/learning/server/import-schema";
import {
  commitLearningImport,
  getLearningImportContext,
  previewLearningImport,
} from "@/features/learning/server/import-service";
import {
  createLearningLog,
  createLearningPath,
  createLearningStep,
  createNote,
  listLearningLogs,
  listLearningPaths,
  listNotes,
} from "@/features/learning/server/learning-service";
import { initOwner } from "@/server/auth/service";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { journalEntries } from "@/server/db/schema";

async function freshDb() {
  const handle = await createDatabaseHandle("pglite://memory");
  await applyMigrations(handle);
  await initOwner(handle.db, "ai-import-synthetic-pass-01", "Asia/Shanghai");
  return handle;
}

describe("AI Structured Learning Import — Schema & Security Boundary", () => {
  it("extracts fenced ```json blocks and normalizes valid payload", () => {
    const raw = [
      "这是今天整理好的结构化同步记录：",
      "```json",
      JSON.stringify({
        schemaVersion: "evanthe.learning.sync.v1",
        date: "2026-12-22",
        summary: "梳理完 InfoNCE 与实验计划",
        paths: [
          {
            title: "毕设 · 多模态检索",
            goal: "跑通 baseline",
            steps: [{ title: "推导 InfoNCE 损失", suggestedDone: true }],
          },
        ],
        logs: [
          {
            pathTitle: "毕设 · 多模态检索",
            stepTitle: "推导 InfoNCE 损失",
            body: "完成了对称交叉熵推导。",
          },
        ],
        dailyFocus: [{ date: "2026-12-23", title: "搭建最小训练脚本" }],
      }),
      "```",
    ].join("\n");

    const parsed = parseLearningImportInput(raw, "2026-12-22");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.paths).toHaveLength(1);
      expect(parsed.payload.paths[0].steps[0].suggestedDone).toBe(true);
      expect(parsed.payload.logs[0].localDate).toBe("2026-12-22");
      expect(parsed.payload.dailyFocus[0].localDate).toBe("2026-12-23");
    }
  });

  it("hard-rejects any payload touching Journal, diary, letter, or auth keys", () => {
    const withJournal = parseLearningImportInput(
      JSON.stringify({
        schemaVersion: "evanthe.learning.sync.v1",
        journal: [{ body: "should never enter" }],
      }),
      "2026-12-22",
    );
    expect(withJournal.ok).toBe(false);
    if (!withJournal.ok) {
      expect(withJournal.error).toContain("安全边界拒绝");
      expect(withJournal.error).toContain("Journal");
    }

    const nestedDiary = parseLearningImportInput(
      JSON.stringify({
        schemaVersion: "evanthe.learning.sync.v1",
        logs: [{ body: "ok", diaryNote: "nope" }],
        diary: "nope",
      }),
      "2026-12-22",
    );
    expect(nestedDiary.ok).toBe(false);
  });

  it("rejects unknown fields and stepTitle without pathTitle", () => {
    const missingPath = parseLearningImportInput(
      JSON.stringify({
        schemaVersion: "evanthe.learning.sync.v1",
        logs: [{ stepTitle: "孤立节点", body: "缺少路线名" }],
      }),
      "2026-12-22",
    );
    expect(missingPath.ok).toBe(false);
    if (!missingPath.ok) {
      expect(missingPath.error).toContain("pathTitle");
    }

    const wrongVersion = parseLearningImportInput(
      JSON.stringify({
        schemaVersion: "unknown.v99",
        logs: [{ body: "test" }],
      }),
      "2026-12-22",
    );
    expect(wrongVersion.ok).toBe(false);
  });
});

describe("AI Structured Learning Import — Diff Preview, Non-Overwrite & Atomic Commit", () => {
  it("protects existing path goals, blocks note overwrite, enforces 3-slot focus cap, and keeps suggestedDone unchecked by default", async () => {
    const handle = await freshDb();
    try {
      // Seed existing records
      const p = await createLearningPath(handle.db, {
        title: "毕设 · 多模态检索",
        goal: "原始手写目标",
      });
      if (!p.ok) throw new Error(p.error);

      const s = await createLearningStep(handle.db, p.path.id, {
        title: "精读 CLIP 论文",
      });
      if (!s.ok) throw new Error(s.error);

      await createLearningLog(handle.db, {
        localDate: "2026-12-22",
        stepId: s.step.id,
        body: "已记录过的重复日志",
      });

      await createNote(handle.db, {
        title: "已有手写笔记",
        body: "这段手写笔记绝不能被 AI 覆盖",
      });

      await createFocusItem(handle.db, { localDate: "2026-12-22", title: "已有关注1" });
      await createFocusItem(handle.db, { localDate: "2026-12-22", title: "已有关注2" });
      await createFocusItem(handle.db, { localDate: "2026-12-22", title: "已有关注3" });

      const payload = {
        schemaVersion: "evanthe.learning.sync.v1",
        date: "2026-12-22",
        paths: [
          {
            title: "毕设 · 多模态检索",
            goal: "AI 试图改写的新目标",
            steps: [
              { title: "精读 CLIP 论文", suggestedDone: true },
              { title: "复现最小训练脚本", suggestedDone: true },
            ],
          },
        ],
        logs: [
          {
            date: "2026-12-22",
            pathTitle: "毕设 · 多模态检索",
            stepTitle: "精读 CLIP 论文",
            body: "已记录过的重复日志",
          },
          {
            date: "2026-12-22",
            pathTitle: "毕设 · 多模态检索",
            stepTitle: "复现最小训练脚本",
            body: "搭好了 DataLoader 骨架，明天跑第一步前向传播。",
          },
        ],
        notes: [
          {
            title: "已有手写笔记",
            body: "AI 试图覆盖的新正文",
          },
          {
            title: "CLIP 温度系数笔记",
            pathTitle: "毕设 · 多模态检索",
            stepTitle: "精读 CLIP 论文",
            body: "可学习 logit_scale 裁剪上限 ln(100)。",
          },
        ],
        dailyFocus: [
          { date: "2026-12-22", title: "满槽日被拦关注" },
          { date: "2026-12-23", title: "跑通 CLIP 前向传播" },
        ],
      };

      const previewRes = await previewLearningImport(handle.db, payload, "2026-12-22");
      expect(previewRes.ok).toBe(true);
      if (!previewRes.ok) return;

      const ops = previewRes.preview.operations;
      const reusePath = ops.find((o) => o.kind === "reuse_path");
      expect(reusePath?.selectable).toBe(false);
      expect(reusePath?.warnings.some((w) => w.includes("未覆盖"))).toBe(true);

      const completeExisting = ops.find(
        (o) => o.kind === "complete_step" && o.title === "精读 CLIP 论文",
      );
      expect(completeExisting?.selectable).toBe(true);
      expect(completeExisting?.defaultSelected).toBe(false);

      const completeNew = ops.find(
        (o) => o.kind === "complete_step" && o.title === "复现最小训练脚本",
      );
      expect(completeNew?.selectable).toBe(true);
      expect(completeNew?.defaultSelected).toBe(false);

      const dupLog = ops.find((o) => o.kind === "create_log" && o.status === "duplicate_skip");
      expect(dupLog?.selectable).toBe(false);

      const blockedNote = ops.find(
        (o) => o.kind === "create_note" && o.title === "已有手写笔记",
      );
      expect(blockedNote?.status).toBe("conflict_blocked");
      expect(blockedNote?.selectable).toBe(false);

      const blockedFocus = ops.find(
        (o) => o.kind === "create_focus" && o.title === "满槽日被拦关注",
      );
      expect(blockedFocus?.status).toBe("conflict_blocked");
      expect(blockedFocus?.selectable).toBe(false);

      // Commit ONLY defaultSelected items (keeping both complete_step unchecked!)
      const defaultSelectedIds = ops
        .filter((o) => o.selectable && o.defaultSelected)
        .map((o) => o.opId);

      const commitRes = await commitLearningImport(handle.db, {
        rawInput: payload,
        defaultDate: "2026-12-22",
        selectedOpIds: defaultSelectedIds,
        expectedPlanHash: previewRes.preview.planHash,
      });
      expect(commitRes.ok).toBe(true);
      if (!commitRes.ok) return;

      expect(commitRes.result).toEqual({
        createdPaths: 0,
        createdSteps: 1,
        completedSteps: 0,
        createdLogs: 1,
        createdNotes: 1,
        createdFocus: 1,
        totalApplied: 4,
      });

      // Verify original path goal and original note body are untouched
      const allPaths = await listLearningPaths(handle.db);
      expect(allPaths[0].goal).toBe("原始手写目标");
      expect(allPaths[0].steps).toHaveLength(2);
      // Both steps must still be incomplete because user did not check complete_step
      expect(allPaths[0].steps.every((st) => st.completedAt === null)).toBe(true);

      const allNotes = await listNotes(handle.db);
      const originalNote = allNotes.find((n) => n.title === "已有手写笔记");
      expect(originalNote?.body).toBe("这段手写笔记绝不能被 AI 覆盖");
      const newNote = allNotes.find((n) => n.title === "CLIP 温度系数笔记");
      expect(newNote?.stepId).toBe(s.step.id);

      const allLogs = await listLearningLogs(handle.db);
      const newLog = allLogs.find((l) => l.body.includes("DataLoader"));
      const newStep = allPaths[0].steps.find((st) => st.title === "复现最小训练脚本");
      expect(newLog?.stepId).toBe(newStep?.id);

      const focus23 = await listFocusByRange(handle.db, "2026-12-23", "2026-12-23");
      expect(focus23).toHaveLength(1);
      expect(focus23[0].title).toBe("跑通 CLIP 前向传播");

      // Re-previewing the exact same payload should now have zero creatable items
      const rePreview = await previewLearningImport(handle.db, payload, "2026-12-22");
      expect(rePreview.ok).toBe(true);
      if (rePreview.ok) {
        expect(rePreview.preview.counts.creatable).toBe(0);
      }

      // Journal table must remain untouched
      const jRows = await handle.db.select().from(journalEntries);
      expect(jRows).toHaveLength(0);
    } finally {
      await handle.close();
    }
  });

  it("rejects stale preview with 409 when DB changes between preview and commit, and records timeline on explicit completion", async () => {
    const handle = await freshDb();
    try {
      const payload = {
        schemaVersion: "evanthe.learning.sync.v1",
        date: "2026-12-22",
        paths: [
          {
            title: "编译原理复习",
            steps: [{ title: "词法分析与正则自动机", suggestedDone: true }],
          },
        ],
      };

      const preview1 = await previewLearningImport(handle.db, payload, "2026-12-22");
      expect(preview1.ok).toBe(true);
      if (!preview1.ok) return;

      // Simulate concurrent edit in another tab
      await createLearningPath(handle.db, { title: "并发新增的其他路线" });

      const staleCommit = await commitLearningImport(handle.db, {
        rawInput: payload,
        defaultDate: "2026-12-22",
        selectedOpIds: preview1.preview.operations.filter((o) => o.selectable).map((o) => o.opId),
        expectedPlanHash: preview1.preview.planHash,
      });
      expect(staleCommit.ok).toBe(false);
      if (!staleCommit.ok) {
        expect(staleCommit.status).toBe(409);
        expect(staleCommit.latestPreview).toBeDefined();
      }

      // Now commit with refreshed planHash AND explicitly check complete_step
      const preview2 = await previewLearningImport(handle.db, payload, "2026-12-22");
      expect(preview2.ok).toBe(true);
      if (!preview2.ok) return;

      const allSelectable = preview2.preview.operations
        .filter((o) => o.selectable)
        .map((o) => o.opId);
      const commit2 = await commitLearningImport(handle.db, {
        rawInput: payload,
        defaultDate: "2026-12-22",
        selectedOpIds: allSelectable,
        expectedPlanHash: preview2.preview.planHash,
      });
      expect(commit2.ok).toBe(true);
      if (!commit2.ok) return;
      expect(commit2.result.createdPaths).toBe(1);
      expect(commit2.result.createdSteps).toBe(1);
      expect(commit2.result.completedSteps).toBe(1);

      const timeline = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        limit: 20,
      });
      const stepEvents = timeline.events.filter((e) => e.kind === "learning_steps");
      expect(stepEvents).toHaveLength(1);
      expect(stepEvents[0].action).toBe("completed");
    } finally {
      await handle.close();
    }
  });

  it("exports ChatGPT context with zero Journal leakage", async () => {
    const handle = await freshDb();
    try {
      const canary = "PRIVATE_JOURNAL_CANARY_987654";
      await createJournalEntry(
        handle.db,
        {
          kind: "diary",
          localDate: "2026-12-22",
          body: canary,
          mood: "calm",
        },
        { timeZone: "Asia/Shanghai" },
      );
      await createLearningPath(handle.db, { title: "线性代数", goal: "矩阵分解" });
      await createNote(handle.db, {
        title: "敏感私密笔记正文测试",
        body: "NOTE_BODY_SHOULD_NOT_BE_IN_PROMPT_12345",
      });

      const ctx = await getLearningImportContext(handle.db, "2026-12-22", "Asia/Shanghai");
      expect(ctx.promptText).toContain("evanthe.learning.sync.v1");
      expect(ctx.promptText).toContain("线性代数");
      expect(ctx.promptText).not.toContain(canary);
      expect(ctx.promptText).not.toContain("NOTE_BODY_SHOULD_NOT_BE_IN_PROMPT_12345");
    } finally {
      await handle.close();
    }
  });
});
