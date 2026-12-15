import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createFocusItem } from "@/features/home/server/focus-service";
import {
  createItemLink,
  deleteItemLink,
  listTimelineEvents,
  searchHomeItems,
} from "@/features/home/server/timeline-service";
import { createNote } from "@/features/learning/server/learning-service";
import {
  createArchitectureRecord,
  createDevelopmentLog,
  createMilestone,
  createProject,
  deleteArchitectureRecord,
  deleteDevelopmentLog,
  deleteMilestone,
  deleteProject,
  getProject,
  updateMilestone,
  updateProject,
} from "@/features/projects/server/projects-service";
import {
  createDataset,
  createDatasetVersion,
  createExperiment,
  createModel,
  createModelVersion,
  createPaper,
  createResearchQuestion,
  deleteDatasetVersion,
  deleteModelVersion,
  getExperiment,
  getPaper,
  getResearchOverview,
  listResearchQuestions,
  rerunExperiment,
  updateDatasetVersion,
  updateExperiment,
  updateModelVersion,
  updateResearchQuestion,
} from "@/features/research/server/research-service";
import { normalizeDoi } from "@/features/research/server/types";
import { initOwner } from "@/server/auth/service";
import { createPortableExport, readAndVerifyPortableExport } from "@/server/backup/export";
import { createRecoveryBackup, restoreRecoveryBackup } from "@/server/backup/recovery";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { timelineEvents } from "@/server/db/schema";

async function freshDb() {
  const handle = await createDatabaseHandle("pglite://memory");
  await applyMigrations(handle);
  await initOwner(handle.db, "m4-synthetic-passphrase-01", "Asia/Shanghai");
  return handle;
}

describe("M4.1 — Paper DOI deduplication, NULL DOI allowance, and cross-module links", () => {
  it("normalizes DOI prefixes/case for deduplication while allowing multiple NULL DOI papers", async () => {
    expect(normalizeDoi("  HTTPS://DOI.ORG/10.1000/ABC-123  ")).toEqual({
      doi: "10.1000/ABC-123",
      normalizedDoi: "10.1000/abc-123",
    });
    expect(normalizeDoi("doi:10.1000/Abc-123").normalizedDoi).toBe("10.1000/abc-123");
    expect(normalizeDoi("   ")).toEqual({ doi: null, normalizedDoi: null });

    const handle = await freshDb();
    try {
      const p1 = await createPaper(handle.db, {
        title: "Attention Is All You Need",
        authors: "Vaswani et al.",
        publishedYear: 2017,
        doi: "https://doi.org/10.48550/ARXIV.1706.03762",
      });
      expect(p1.ok).toBe(true);
      if (!p1.ok) return;

      // Same DOI with different casing/prefix -> 409 + existingPaper
      const dup = await createPaper(handle.db, {
        title: "Duplicate Entry",
        doi: "doi:10.48550/arxiv.1706.03762",
      });
      expect(dup.ok).toBe(false);
      if (!dup.ok) {
        expect(dup.status).toBe(409);
        expect(dup.existingPaper?.id).toBe(p1.paper.id);
      }

      // Multiple papers with NULL DOI are allowed
      const tech1 = await createPaper(handle.db, { title: "Internal Technical Report A", doi: null });
      const tech2 = await createPaper(handle.db, { title: "Internal Technical Report B", doi: "" });
      expect(tech1.ok && tech2.ok).toBe(true);

      // Link Note -> Paper, Question -> Paper, Focus -> Question; unlink preserves originals
      const noteRes = await createNote(handle.db, {
        title: "Transformer 笔记",
        body: "Scaled dot-product attention",
      });
      const qRes = await createResearchQuestion(handle.db, {
        title: "稀疏注意力能否在边缘端降低延迟？",
      });
      const fRes = await createFocusItem(handle.db, {
        title: "精读稀疏注意力实验",
        localDate: "2026-12-15",
      });
      expect(noteRes.ok && qRes.ok && fRes.ok).toBe(true);
      if (!noteRes.ok || !qRes.ok || !fRes.ok) return;

      const l1 = await createItemLink(handle.db, noteRes.note.id, p1.paper.id);
      const l2 = await createItemLink(handle.db, qRes.question.id, p1.paper.id);
      const l3 = await createItemLink(handle.db, fRes.item.id, qRes.question.id);
      expect(l1.ok && l2.ok && l3.ok).toBe(true);

      const paperHydrated = await getPaper(handle.db, p1.paper.id);
      expect(paperHydrated?.backlinks).toHaveLength(2);
      expect(paperHydrated?.backlinks.map((b) => b.kind).sort()).toEqual([
        "notes",
        "research_questions",
      ]);

      // Unlinking removes only the edge, leaving both Note and Paper intact
      const unlinked = await deleteItemLink(handle.db, noteRes.note.id, p1.paper.id);
      expect(unlinked).toBe(true);
      const afterUnlink = await getPaper(handle.db, p1.paper.id);
      expect(afterUnlink?.backlinks).toHaveLength(1);
      expect(afterUnlink?.id).toBe(p1.paper.id);
    } finally {
      await handle.close();
    }
  });
});

describe("M4.2 & M4.3 — Immutable Dataset/Model versions, Experiment state machine, and Rerun", () => {
  it("enforces version uniqueness, locks referenced versions, validates state transitions, and never auto-resolves question", async () => {
    const handle = await freshDb();
    try {
      const qRes = await createResearchQuestion(handle.db, {
        title: "V2X 跨车特征压缩率对 mAP 的影响",
        description: "比较 4x 与 8x 压缩下的 3D 检测精度",
      });
      const dsRes = await createDataset(handle.db, { name: "DAIR-V2X-C" });
      const mRes = await createModel(handle.db, { name: "BEVFusion-Lite" });
      expect(qRes.ok && dsRes.ok && mRes.ok).toBe(true);
      if (!qRes.ok || !dsRes.ok || !mRes.ok) return;

      const dv1 = await createDatasetVersion(handle.db, dsRes.dataset.id, {
        versionLabel: "v1.0",
        source: "sha256:aaa111",
      });
      const dvDup = await createDatasetVersion(handle.db, dsRes.dataset.id, {
        versionLabel: "v1.0",
      });
      const dv2 = await createDatasetVersion(handle.db, dsRes.dataset.id, {
        versionLabel: "v2.0",
        source: "sha256:bbb222",
      });
      expect(dv1.ok && dv2.ok).toBe(true);
      expect(dvDup.ok).toBe(false);
      if (!dvDup.ok) expect(dvDup.status).toBe(409);

      const mv1 = await createModelVersion(handle.db, mRes.model.id, {
        versionLabel: "v1.0",
        source: "git:abc1234",
      });
      const mv2 = await createModelVersion(handle.db, mRes.model.id, {
        versionLabel: "v2.0",
        source: "git:def5678",
      });
      expect(mv1.ok && mv2.ok).toBe(true);
      if (!dv1.ok || !dv2.ok || !mv1.ok || !mv2.ok) return;

      // Unused version CAN be updated
      const updUnused = await updateDatasetVersion(handle.db, dv2.version.id, {
        description: "补充标注说明",
      });
      expect(updUnused.ok).toBe(true);

      // Create planned experiment bound to dv1 + mv1
      const expRes = await createExperiment(handle.db, {
        questionId: qRes.question.id,
        title: "4x 压缩基线实验",
        protocol: "固定随机种子 42，在验证集计算 mAP@0.5",
        parameters: { lr: 0.0003, compression: 4 },
        datasetVersionIds: [dv1.version.id],
        modelVersionIds: [mv1.version.id],
      });
      expect(expRes.ok).toBe(true);
      if (!expRes.ok) return;
      expect(expRes.experiment.state).toBe("planned");

      // Referenced versions CANNOT be edited or deleted (409)
      const editLockedDs = await updateDatasetVersion(handle.db, dv1.version.id, {
        source: "tampered",
      });
      expect(editLockedDs.ok).toBe(false);
      if (!editLockedDs.ok) expect(editLockedDs.status).toBe(409);

      const delLockedDs = await deleteDatasetVersion(handle.db, dv1.version.id);
      expect(delLockedDs.ok).toBe(false);
      if (!delLockedDs.ok) expect(delLockedDs.status).toBe(409);

      const editLockedModel = await updateModelVersion(handle.db, mv1.version.id, {
        source: "tampered",
      });
      expect(editLockedModel.ok).toBe(false);
      if (!editLockedModel.ok) expect(editLockedModel.status).toBe(409);

      const delLockedModel = await deleteModelVersion(handle.db, mv1.version.id);
      expect(delLockedModel.ok).toBe(false);
      if (!delLockedModel.ok) expect(delLockedModel.status).toBe(409);

      // Illegal state transition: planned -> succeeded (must go through running)
      const skipRun = await updateExperiment(handle.db, expRes.experiment.id, {
        state: "succeeded",
      });
      expect(skipRun.ok).toBe(false);
      if (!skipRun.ok) expect(skipRun.status).toBe(400);

      // Legal transition: planned -> running
      const started = await updateExperiment(handle.db, expRes.experiment.id, {
        state: "running",
      });
      expect(started.ok).toBe(true);
      if (!started.ok) return;
      expect(started.experiment.state).toBe("running");

      // Protocol / parameters / versions LOCKED once state !== 'planned' (409)
      const tamperProtocol = await updateExperiment(handle.db, expRes.experiment.id, {
        protocol: "事后篡改方案",
      });
      expect(tamperProtocol.ok).toBe(false);
      if (!tamperProtocol.ok) expect(tamperProtocol.status).toBe(409);

      const tamperVersions = await updateExperiment(handle.db, expRes.experiment.id, {
        datasetVersionIds: [dv2.version.id],
      });
      expect(tamperVersions.ok).toBe(false);
      if (!tamperVersions.ok) expect(tamperVersions.status).toBe(409);

      // Legal transition: running -> succeeded
      const finished = await updateExperiment(handle.db, expRes.experiment.id, {
        state: "succeeded",
        result: "mAP@0.5 = 74.2%, 带宽降低 75%",
      });
      expect(finished.ok).toBe(true);
      if (!finished.ok) return;
      expect(finished.experiment.state).toBe("succeeded");

      // Terminal state CANNOT transition back to running (400)
      const illegalRevert = await updateExperiment(handle.db, expRes.experiment.id, {
        state: "running",
      });
      expect(illegalRevert.ok).toBe(false);
      if (!illegalRevert.ok) expect(illegalRevert.status).toBe(400);

      // Succeeding experiment MUST NOT auto-resolve its research question
      const qList = await listResearchQuestions(handle.db);
      expect(qList[0]?.state).toBe("open");

      // Rerun creates a brand-new planned experiment copying protocol/parameters/versions
      const rerun = await rerunExperiment(handle.db, expRes.experiment.id);
      expect(rerun.ok).toBe(true);
      if (!rerun.ok) return;
      expect(rerun.experiment.id).not.toBe(expRes.experiment.id);
      expect(rerun.experiment.state).toBe("planned");
      expect(rerun.experiment.protocol).toBe(expRes.experiment.protocol);
      expect(rerun.experiment.datasetVersions.map((d) => d.id)).toEqual([dv1.version.id]);
      expect(rerun.experiment.modelVersions.map((m) => m.id)).toEqual([mv1.version.id]);

      // Original succeeded experiment remains completely intact
      const orig = await getExperiment(handle.db, expRes.experiment.id);
      expect(orig?.state).toBe("succeeded");
      expect(orig?.result).toContain("74.2%");

      // Explicit manual resolve of question works
      const resolved = await updateResearchQuestion(handle.db, qRes.question.id, {
        state: "resolved",
        conclusion: "4x 压缩在验证集上达到精度与带宽平衡。",
      });
      expect(resolved.ok).toBe(true);
      if (resolved.ok) expect(resolved.question.state).toBe("resolved");
    } finally {
      await handle.close();
    }
  });
});

describe("M4.4 — Projects pause/restart, milestones no auto-close, bidirectional links, and Backup v4 recovery", () => {
  it("preserves sub-records across pause/restart, avoids auto-closing project, and round-trips v4 backup", async () => {
    const handle = await freshDb();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-m4-backup-"));
    try {
      const qRes = await createResearchQuestion(handle.db, { title: "端侧量化推理稳定性" });
      expect(qRes.ok).toBe(true);
      if (!qRes.ok) return;
      const expRes = await createExperiment(handle.db, {
        questionId: qRes.question.id,
        title: "INT8 校准实验",
        protocol: "校准 500 帧验证集",
      });
      expect(expRes.ok).toBe(true);
      if (!expRes.ok) return;

      const projRes = await createProject(handle.db, {
        title: "V2X 协同感知车端部署",
        summary: "将协同检测模型部署至车端计算单元",
        state: "active",
      });
      expect(projRes.ok).toBe(true);
      if (!projRes.ok) return;

      const adrRes = await createArchitectureRecord(handle.db, projRes.project.id, {
        title: "ADR-01: 选用 TensorRT 而非 ONNX Runtime",
        body: "车载 Orin 平台上 TensorRT FP16/INT8 延迟更可控。",
      });
      const logRes = await createDevelopmentLog(handle.db, projRes.project.id, {
        localDate: "2026-12-15",
        body: "打通点云预处理算子并完成首帧推理。",
      });
      const msRes = await createMilestone(handle.db, projRes.project.id, {
        title: "车端 20 FPS 稳定推理",
        dueDate: "2027-01-15",
      });
      expect(adrRes.ok && logRes.ok && msRes.ok).toBe(true);
      if (!adrRes.ok || !logRes.ok || !msRes.ok) return;

      // Bidirectional links: Project -> Experiment, Focus -> Project
      const focusRes = await createFocusItem(handle.db, {
        title: "核对车端算子精度",
        localDate: "2026-12-15",
      });
      expect(focusRes.ok).toBe(true);
      if (!focusRes.ok) return;

      const peLink = await createItemLink(handle.db, projRes.project.id, expRes.experiment.id);
      const fpLink = await createItemLink(handle.db, focusRes.item.id, projRes.project.id);
      expect(peLink.ok && fpLink.ok).toBe(true);

      // Pause then restart -> all ADRs, dev logs, milestones, links retained
      const paused = await updateProject(handle.db, projRes.project.id, { state: "paused" });
      expect(paused.ok).toBe(true);
      if (!paused.ok) return;
      expect(paused.project.state).toBe("paused");
      expect(paused.project.architectureRecords).toHaveLength(1);
      expect(paused.project.developmentLogs).toHaveLength(1);
      expect(paused.project.milestones).toHaveLength(1);
      expect(paused.project.linkedExperiments).toHaveLength(1);

      const restarted = await updateProject(handle.db, projRes.project.id, { state: "active" });
      expect(restarted.ok).toBe(true);
      if (!restarted.ok) return;
      expect(restarted.project.state).toBe("active");

      // Completing the ONLY milestone emits 1 event & MUST NOT auto-close project
      const msDone1 = await updateMilestone(handle.db, msRes.milestone.id, { done: true });
      const msDone2 = await updateMilestone(handle.db, msRes.milestone.id, { done: true }); // idempotent
      expect(msDone1.ok && msDone2.ok).toBe(true);

      const msEvents = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, msRes.milestone.id));
      expect(msEvents.filter((e) => e.action === "completed")).toHaveLength(1);

      const projAfterMs = await getProject(handle.db, projRes.project.id);
      expect(projAfterMs?.state).toBe("active"); // NOT auto-completed!
      expect(projAfterMs?.homeBacklinks).toHaveLength(1);

      // Delete project blocked while sub-records exist (409)
      const blockedDel = await deleteProject(handle.db, projRes.project.id);
      expect(blockedDel.ok).toBe(false);
      if (!blockedDel.ok) expect(blockedDel.status).toBe(409);

      // Timeline filters for research and projects return their respective events
      const researchTl = await listTimelineEvents(handle.db, {
        kinds: ["papers", "research_questions", "datasets", "dataset_versions", "models", "model_versions", "experiments"],
        timeZone: "Asia/Shanghai",
      });
      const projectsTl = await listTimelineEvents(handle.db, {
        kinds: ["projects", "architecture_records", "development_logs", "milestones"],
        timeZone: "Asia/Shanghai",
      });
      expect(researchTl.events.length).toBeGreaterThanOrEqual(2);
      expect(projectsTl.events.length).toBeGreaterThanOrEqual(4);

      // Search finds M4 entities
      const hits = await searchHomeItems(handle.db, "车端部署", "Asia/Shanghai");
      expect(hits.some((h) => h.kind === "projects")).toBe(true);

      // Backup v4 portable export + isolated disaster recovery
      const storageRoot = path.join(tmpDir, "storage");
      const portableFile = path.join(tmpDir, "m4-portable.evanthe-export");
      const backupFile = path.join(tmpDir, "m4-recovery.evanthe-backup");
      await fs.mkdir(storageRoot, { recursive: true });
      await createPortableExport(
        handle.db,
        storageRoot,
        portableFile,
        "backup-passphrase-m4",
      );
      const verified = readAndVerifyPortableExport(portableFile, "backup-passphrase-m4");
      expect(verified.formatVersion).toBe(5);
      expect(verified.counts.projects).toBe(1);
      expect(verified.counts.experiments).toBe(1);
      expect(verified.counts.milestones).toBe(1);
      expect(verified.counts.architectureRecords).toBe(1);
      expect(verified.counts.developmentLogs).toBe(1);

      await createRecoveryBackup(handle.db, storageRoot, backupFile, "backup-passphrase-m4");

      const restoredHandle = await createDatabaseHandle("pglite://memory");
      const restoredStorage = path.join(tmpDir, "restored-storage");
      try {
        await applyMigrations(restoredHandle);
        const restored = await restoreRecoveryBackup(
          restoredHandle,
          restoredStorage,
          backupFile,
          "backup-passphrase-m4",
        );
        expect(restored.sessionsCleared).toBe(true);
        const restoredProj = await getProject(restoredHandle.db, projRes.project.id);
        expect(restoredProj?.title).toBe("V2X 协同感知车端部署");
        expect(restoredProj?.architectureRecords).toHaveLength(1);
        expect(restoredProj?.developmentLogs).toHaveLength(1);
        expect(restoredProj?.milestones[0]?.completedAt).toBeTruthy();
        expect(restoredProj?.linkedExperiments).toHaveLength(1);

        const restoredOverview = await getResearchOverview(restoredHandle.db);
        expect(restoredOverview.questions).toHaveLength(1);
        expect(restoredOverview.experiments).toHaveLength(1);
        expect(restoredOverview.experiments[0]?.linkedProjects).toHaveLength(1);
      } finally {
        await restoredHandle.close();
      }

      // Clean up sub-records -> project deletion now succeeds
      expect(await deleteArchitectureRecord(handle.db, adrRes.record.id)).toBe(true);
      expect(await deleteDevelopmentLog(handle.db, logRes.log.id)).toBe(true);
      expect(await deleteMilestone(handle.db, msRes.milestone.id)).toBe(true);
      const delOk = await deleteProject(handle.db, projRes.project.id);
      expect(delOk.ok).toBe(true);
    } finally {
      await handle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
