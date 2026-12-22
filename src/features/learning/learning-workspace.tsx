"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Check,
  FileJson,
  FileText,
  House,
  Link2,
  Lock,
  LogOut,
  NotebookPen,
  Pencil,
  Plus,
  Route,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { dayLabel, formatInZone, type Space } from "@/features/home/preview";
import type {
  LearningLogDto,
  LearningOverviewDto,
  LearningPathDto,
  LearningStepDto,
  NoteDto,
} from "@/features/learning/server/types";
import { AiImportModal } from "@/features/learning/ai-import-modal";
import { AttachmentTray } from "@/shared/ui/attachment-tray";
import { DateField } from "@/shared/ui/date-field";
import { Modal } from "@/shared/ui/modal";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";
import { useSpaceTheme } from "@/shared/ui/theme-provider";

type LearningTab = "paths" | "logs" | "notes";

type LearningModal =
  | null
  | { kind: "newPath" }
  | { kind: "editPath"; path: LearningPathDto }
  | { kind: "editStep"; step: LearningStepDto }
  | { kind: "deleteStepDeps"; step: LearningStepDto; logCount: number; noteCount: number }
  | { kind: "newLog"; defaultStepId?: string | null }
  | { kind: "editLog"; log: LearningLogDto }
  | { kind: "newNote"; defaultStepId?: string | null }
  | { kind: "editNote"; note: NoteDto }
  | { kind: "aiImport" }
  | { kind: "space"; space: Space };

function pickDefaultPathId(paths: LearningPathDto[]): string | null {
  if (paths.length === 0) return null;
  const active = paths.find((p) => p.steps.length > 0);
  return active?.id ?? paths[0]?.id ?? null;
}

export function LearningWorkspace({
  initialOverview,
  timeZone,
  today,
  initialTab,
  initialPathId,
  initialNoteId,
}: {
  initialOverview: LearningOverviewDto;
  timeZone: string;
  today: string;
  initialTab: LearningTab;
  initialPathId: string | null;
  initialNoteId: string | null;
}) {
  const router = useRouter();
  const { dark, toggleDark } = useSpaceTheme();
  const [tab, setTab] = useState<LearningTab>(initialTab);
  const [paths, setPaths] = useState<LearningPathDto[]>(initialOverview.paths);
  const [logs, setLogs] = useState<LearningLogDto[]>(initialOverview.logs);
  const [notes, setNotes] = useState<NoteDto[]>(initialOverview.notes);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(
    initialPathId ?? pickDefaultPathId(initialOverview.paths),
  );
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(
    initialNoteId ?? initialOverview.notes[0]?.id ?? null,
  );
  const [stepFilter, setStepFilter] = useState<string>("");
  const [newStepTitle, setNewStepTitle] = useState("");
  const [addingStep, setAddingStep] = useState(false);
  const [busyStepIds, setBusyStepIds] = useState<ReadonlySet<string>>(new Set());
  const [modal, setModal] = useState<LearningModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(id);
  }, [notice]);

  const handleUnauthorized = useCallback(() => {
    router.replace("/login");
    router.refresh();
  }, [router]);

  const refreshOverview = useCallback(async () => {
    setErrorBanner(null);
    try {
      const res = await fetch("/api/learning/overview");
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Partial<LearningOverviewDto> & {
        error?: string;
      };
      if (!res.ok || !data.paths || !data.logs || !data.notes) {
        setErrorBanner(data.error || "学习空间数据刷新失败");
        return;
      }
      setPaths(data.paths);
      setLogs(data.logs);
      setNotes(data.notes);
      setSelectedPathId((prev) =>
        prev && data.paths?.some((p) => p.id === prev) ? prev : pickDefaultPathId(data.paths ?? []),
      );
      setSelectedNoteId((prev) =>
        prev && data.notes?.some((n) => n.id === prev) ? prev : (data.notes?.[0]?.id ?? null),
      );
    } catch {
      setErrorBanner("网络异常，未能刷新学习空间");
    }
  }, [handleUnauthorized]);

  const activePath = paths.find((p) => p.id === selectedPathId) ?? paths[0] ?? null;
  const activeNote = notes.find((n) => n.id === selectedNoteId) ?? notes[0] ?? null;
  const allSteps = paths.flatMap((p) =>
    p.steps.map((s) => ({ ...s, pathTitle: p.title })),
  );

  const filteredLogs = stepFilter
    ? stepFilter === "__standalone__"
      ? logs.filter((l) => l.stepId === null)
      : stepFilter === "__linked__"
        ? logs.filter((l) => l.stepId !== null)
        : logs.filter((l) => l.stepId === stepFilter)
    : logs;

  const filteredNotes = stepFilter
    ? stepFilter === "__standalone__"
      ? notes.filter((n) => n.stepId === null)
      : stepFilter === "__linked__"
        ? notes.filter((n) => n.stepId !== null)
        : notes.filter((n) => n.stepId === stepFilter)
    : notes;

  async function handleAddStep(e: FormEvent) {
    e.preventDefault();
    if (!activePath || !newStepTitle.trim() || addingStep) return;
    setAddingStep(true);
    try {
      const res = await fetch(`/api/learning/paths/${encodeURIComponent(activePath.id)}/steps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newStepTitle.trim() }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice(data.error || "添加节点失败");
        return;
      }
      setNewStepTitle("");
      await refreshOverview();
      setNotice("已添加学习节点");
    } finally {
      setAddingStep(false);
    }
  }

  async function handleToggleStep(step: LearningStepDto) {
    if (busyStepIds.has(step.id)) return;
    const targetDone = !step.completedAt;
    const optimisticAt = targetDone ? new Date().toISOString() : null;
    const prevAt = step.completedAt;

    // Optimistic flip for instant tactile & Playwright feedback, rolled back on failure
    setPaths((prev) =>
      prev.map((p) => {
        if (p.id !== step.pathId) return p;
        const nextSteps = p.steps.map((s) =>
          s.id === step.id ? { ...s, completedAt: optimisticAt } : s,
        );
        const completedSteps = nextSteps.filter((s) => s.completedAt !== null).length;
        return {
          ...p,
          steps: nextSteps,
          completedSteps,
          progressPercent:
            nextSteps.length === 0 ? null : Math.round((completedSteps / nextSteps.length) * 100),
        };
      }),
    );

    setBusyStepIds((prev) => new Set(prev).add(step.id));
    try {
      const res = await fetch(`/api/learning/steps/${encodeURIComponent(step.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: targetDone }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        setPaths((prev) =>
          prev.map((p) => {
            if (p.id !== step.pathId) return p;
            const nextSteps = p.steps.map((s) =>
              s.id === step.id ? { ...s, completedAt: prevAt } : s,
            );
            const completedSteps = nextSteps.filter((s) => s.completedAt !== null).length;
            return {
              ...p,
              steps: nextSteps,
              completedSteps,
              progressPercent:
                nextSteps.length === 0
                  ? null
                  : Math.round((completedSteps / nextSteps.length) * 100),
            };
          }),
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(data.error || "更新节点状态失败");
        return;
      }
      await refreshOverview();
    } finally {
      setBusyStepIds((prev) => {
        const next = new Set(prev);
        next.delete(step.id);
        return next;
      });
    }
  }

  async function handleMoveStep(path: LearningPathDto, index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= path.steps.length) return;
    const ordered = [...path.steps];
    const [moved] = ordered.splice(index, 1);
    ordered.splice(targetIdx, 0, moved);

    const res = await fetch(`/api/learning/paths/${encodeURIComponent(path.id)}/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedStepIds: ordered.map((s) => s.id) }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(data.error || "重排节点失败");
      return;
    }
    await refreshOverview();
    setNotice("已更新节点顺序");
  }

  async function handleRequestDeleteStep(step: LearningStepDto, detach = false) {
    const url = `/api/learning/steps/${encodeURIComponent(step.id)}${detach ? "?detach=1" : ""}`;
    const res = await fetch(url, { method: "DELETE" });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      logCount?: number;
      noteCount?: number;
    };
    if (res.status === 409 && !detach) {
      setModal({
        kind: "deleteStepDeps",
        step,
        logCount: data.logCount ?? 0,
        noteCount: data.noteCount ?? 0,
      });
      return;
    }
    if (!res.ok) {
      setNotice(data.error || "删除节点失败");
      return;
    }
    setModal(null);
    await refreshOverview();
    setNotice(detach ? "已解除关联并删除节点" : "已删除节点");
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    handleUnauthorized();
  }

  const formatted = now !== null ? formatInZone(now, timeZone) : null;

  return (
    <div id="home" className="space-shell" data-theme={dark ? "night" : "day"}>
      <SpaceRail
        active="learning"
        dark={dark}
        timeZone={timeZone}
        onToggleDark={toggleDark}
        onOpenSpace={(space) => setModal({ kind: "space", space })}
      />

      <main>
        <header className="mast">
          <div className="mast-brand">
            <span className="mast-logo" aria-hidden="true">
              <BrandMark size={22} />
            </span>
            <div className="brand">
              <em>Evanthe</em> SPACE
            </div>
          </div>

          <span className="badge" style={{ borderColor: "var(--learning)", color: "var(--learning)" }}>
            <BookOpen size={12} aria-hidden="true" />
            <span>LEARNING · 知识成长系统</span>
          </span>

          <Link href="/" className="search-btn back-home-btn" aria-label="返回首页" title="返回首页">
            <House size={14} aria-hidden="true" />
            <span>返回首页</span>
          </Link>

          <button
            type="button"
            className="search-btn"
            aria-label="退出登录"
            title="退出登录"
            onClick={() => void handleLogout()}
          >
            <LogOut size={14} />
            <span>退出登录</span>
          </button>

          <div className="sp" />

          <div className="mast-clock">
            {formatted && (
              <span>
                {dayLabel(formatted.isoDay)} · {formatted.weekName}
              </span>
            )}
            <time dateTime={formatted?.time ?? ""}>{formatted?.time ?? "--:--"}</time>
            <span className="lock">
              <Lock size={12} aria-hidden="true" />
              手动进度
            </span>
          </div>
        </header>

        <section className="room-hero room-learning">
          <div className="kicker" style={{ color: "var(--learning)" }}>
            03 · LEARNING · 路线图 · 日志 · 知识笔记
          </div>
          <h1>
            <span className="greet">Learning</span>
            <span className="thin">
              记录从不懂到懂的<span style={{ color: "var(--learning)" }}>每一程</span>。
            </span>
          </h1>
          <p className="room-lead">
            路线进度仅由你手动勾选节点计算；写日志不会自动完成节点，笔记支持独立沉淀并与首页关注、速记双向追溯。
          </p>

          <div className="room-bar">
            <div className="seg-tabs" role="tablist" aria-label="学习空间视图">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "paths"}
                onClick={() => setTab("paths")}
              >
                学习路线 ({paths.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "logs"}
                onClick={() => setTab("logs")}
              >
                学习日志 ({logs.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "notes"}
                onClick={() => setTab("notes")}
              >
                知识笔记 ({notes.length})
              </button>
            </div>

            <div className="room-bar-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setModal({ kind: "aiImport" })}
              >
                <FileJson size={14} />
                AI 结构化导入
              </button>
              {tab === "paths" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newPath" })}
                >
                  <Plus size={14} />
                  新建路线
                </button>
              )}
              {tab === "logs" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newLog" })}
                >
                  <Plus size={14} />
                  写学习日志
                </button>
              )}
              {tab === "notes" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newNote" })}
                >
                  <Plus size={14} />
                  新建笔记
                </button>
              )}
            </div>
          </div>
        </section>

        {errorBanner && (
          <div role="alert" className="state-banner mt-4">
            <span>{errorBanner}</span>
            <button type="button" className="link-btn" onClick={() => void refreshOverview()}>
              重试
            </button>
          </div>
        )}

        {/* TAB 1: LEARNING PATHS & STEPS */}
        {tab === "paths" && (
          <section className="learning-split" aria-label="学习路线与节点">
            <div className="learning-list">
              {paths.length === 0 ? (
                <div className="panel-card empty-card">
                  <Route size={20} aria-hidden="true" />
                  <p>还没有学习路线。点击上方「新建路线」创建第一条路线，再把知识点拆成可推进的节点。</p>
                </div>
              ) : (
                paths.map((p) => {
                  const active = activePath?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`learn-item-card${active ? " active" : ""}`}
                      onClick={() => setSelectedPathId(p.id)}
                    >
                      <div className="learn-item-top">
                        <strong>{p.title}</strong>
                        <span className="mono progress-pill">
                          {p.progressPercent === null ? "未开始" : `${p.progressPercent}%`}
                        </span>
                      </div>
                      {p.goal && <p className="learn-item-sub">{p.goal}</p>}
                      <div className="progress mt-2" aria-hidden="true">
                        <i style={{ width: `${p.progressPercent ?? 0}%` }} />
                      </div>
                      <span className="learn-item-meta">
                        {p.totalSteps === 0
                          ? "未添加节点"
                          : `${p.completedSteps} / ${p.totalSteps} 节点已完成`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {activePath && (
              <section className="panel-card learning-detail" aria-label="路线详情">
                <div className="detail-head">
                  <div>
                    <div className="kicker" style={{ color: "var(--learning)" }}>
                      ROADMAP DETAIL
                    </div>
                    <h2>{activePath.title}</h2>
                    {activePath.goal && <p className="detail-goal">{activePath.goal}</p>}
                  </div>
                  <button
                    type="button"
                    className="btn"
                    aria-label="编辑路线"
                    onClick={() => setModal({ kind: "editPath", path: activePath })}
                  >
                    <Pencil size={14} />
                    编辑路线
                  </button>
                </div>

                <div className="roadmap-progress">
                  <div className="progress" aria-hidden="true">
                    <i style={{ width: `${activePath.progressPercent ?? 0}%` }} />
                  </div>
                  <span className="mono" data-testid="path-progress">
                    {activePath.progressPercent === null
                      ? "未开始 · 请先添加节点"
                      : `${activePath.completedSteps} / ${activePath.totalSteps} (${activePath.progressPercent}%)`}
                  </span>
                </div>

                <div className="steps-list">
                  {activePath.steps.length === 0 ? (
                    <p className="muted py-4">这条路线还是空的，在下方添加第一个学习节点。</p>
                  ) : (
                    activePath.steps.map((step, idx) => {
                      const done = Boolean(step.completedAt);
                      return (
                        <div key={step.id} className={`step-row${done ? " done" : ""}`}>
                          <label className="tick">
                            <input
                              type="checkbox"
                              aria-label={step.title}
                              checked={done}
                              disabled={busyStepIds.has(step.id)}
                              onChange={() => void handleToggleStep(step)}
                            />
                            <Check size={13} />
                          </label>
                          <span className="step-pos">{String(step.position).padStart(2, "0")}</span>
                          <button
                            type="button"
                            className={`step-title${done ? " done" : ""}`}
                            onClick={() => setModal({ kind: "editStep", step })}
                          >
                            {step.title}
                          </button>
                          <div className="step-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`上移节点 ${step.title}`}
                              title="上移"
                              disabled={idx === 0}
                              onClick={() => void handleMoveStep(activePath, idx, -1)}
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`下移节点 ${step.title}`}
                              title="下移"
                              disabled={idx === activePath.steps.length - 1}
                              onClick={() => void handleMoveStep(activePath, idx, 1)}
                            >
                              <ArrowDown size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`为 ${step.title} 写日志`}
                              title="为该节点写学习日志"
                              onClick={() => setModal({ kind: "newLog", defaultStepId: step.id })}
                            >
                              <NotebookPen size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`为 ${step.title} 记笔记`}
                              title="为该节点新建笔记"
                              onClick={() => setModal({ kind: "newNote", defaultStepId: step.id })}
                            >
                              <FileText size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`删除节点 ${step.title}`}
                              title="删除节点"
                              onClick={() => void handleRequestDeleteStep(step)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form className="inline-add-form" onSubmit={handleAddStep}>
                  <input
                    type="text"
                    aria-label="新学习节点名称"
                    placeholder="添加下一个学习节点…"
                    maxLength={120}
                    value={newStepTitle}
                    onChange={(e) => setNewStepTitle(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={addingStep || !newStepTitle.trim()}
                  >
                    <Plus size={14} />
                    添加节点
                  </button>
                </form>
              </section>
            )}
          </section>
        )}

        {/* TAB 2: LEARNING LOGS */}
        {tab === "logs" && (
          <section className="panel-card" aria-label="学习日志列表">
            <div className="detail-head">
              <div>
                <div className="kicker" style={{ color: "var(--learning)" }}>
                  DAILY LEARNING LOGS
                </div>
                <h2>学习日志</h2>
                <p className="hint mt-1">
                  可独立记录或挂载到某个学习节点；写日志不会自动勾选完成节点。
                </p>
              </div>
              <label className="step-filter-select">
                <span>按节点筛选</span>
                <select value={stepFilter} onChange={(e) => setStepFilter(e.target.value)}>
                  <option value="">全部日志</option>
                  <option value="__linked__">仅关联节点</option>
                  <option value="__standalone__">仅独立日志</option>
                  {allSteps.length === 0 ? (
                    <option value="__no_steps__" disabled>
                      ── 暂无学习节点（请先在路线中添加） ──
                    </option>
                  ) : (
                    allSteps.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.pathTitle} / {s.title}
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="empty-card py-6">
                <p>当前筛选下还没有学习日志。点击上方「写学习日志」即可开始记录。</p>
              </div>
            ) : (
              <div className="log-list">
                {filteredLogs.map((log) => (
                  <button
                    key={log.id}
                    type="button"
                    className="log-card"
                    onClick={() => setModal({ kind: "editLog", log })}
                  >
                    <div className="log-card-top">
                      <span className="mono">{log.localDate}</span>
                      {log.stepTitle ? (
                        <span className="step-badge">
                          {log.pathTitle} · {log.stepTitle}
                        </span>
                      ) : (
                        <span className="step-badge standalone">独立日志</span>
                      )}
                    </div>
                    <p>{log.body}</p>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: KNOWLEDGE NOTES & BACKLINKS */}
        {tab === "notes" && (
          <section className="learning-split" aria-label="知识笔记">
            <div className="learning-list">
              <div className="panel-card mb-3">
                <label className="step-filter-select full">
                  <span>按节点筛选笔记</span>
                  <select value={stepFilter} onChange={(e) => setStepFilter(e.target.value)}>
                    <option value="">全部笔记</option>
                    <option value="__linked__">仅关联节点</option>
                    <option value="__standalone__">仅独立笔记</option>
                    {allSteps.length === 0 ? (
                      <option value="__no_steps__" disabled>
                        ── 暂无学习节点（请先在路线中添加） ──
                      </option>
                    ) : (
                      allSteps.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.pathTitle} / {s.title}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>

              {filteredNotes.length === 0 ? (
                <div className="panel-card empty-card">
                  <FileText size={20} aria-hidden="true" />
                  <p>还没有知识笔记。点击上方「新建笔记」，把可反复回看的理解沉淀下来并在首页双向关联。</p>
                </div>
              ) : (
                filteredNotes.map((n) => {
                  const active = activeNote?.id === n.id;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      className={`learn-item-card${active ? " active" : ""}`}
                      onClick={() => setSelectedNoteId(n.id)}
                    >
                      <div className="learn-item-top">
                        <strong>{n.title}</strong>
                        {(n.backlinks?.length ?? 0) > 0 && (
                          <span className="mono progress-pill">
                            {n.backlinks?.length} 处关联
                          </span>
                        )}
                      </div>
                      <p className="learn-item-sub">{n.body}</p>
                      <span className="learn-item-meta">
                        {n.stepTitle ? `${n.pathTitle} · ${n.stepTitle}` : "独立知识笔记"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {activeNote && (
              <section className="panel-card learning-detail" aria-label="笔记详情">
                <div className="detail-head">
                  <div>
                    <div className="kicker" style={{ color: "var(--learning)" }}>
                      {activeNote.stepTitle
                        ? `${activeNote.pathTitle} · ${activeNote.stepTitle}`
                        : "STANDALONE NOTE"}
                    </div>
                    <h2>{activeNote.title}</h2>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModal({ kind: "editNote", note: activeNote })}
                  >
                    <Pencil size={14} />
                    编辑笔记
                  </button>
                </div>

                <div className="note-body-view">{activeNote.body}</div>

                <AttachmentTray
                  key={activeNote.id}
                  itemId={activeNote.id}
                  title="笔记附件（课件 PDF / 图片 / 文档）"
                  emptyHint="可上传课程讲义 PDF、手写板图片、Markdown 或参考资料（支持在线阅读，单文件 ≤ 50 MiB）。"
                  onUnauthorized={handleUnauthorized}
                  onNotice={setNotice}
                />

                <NotePaperLinksSection
                  noteId={activeNote.id}
                  onUnauthorized={handleUnauthorized}
                />

                <section className="backlinks-box" aria-label="来自首页的关联">
                  <div className="kicker">
                    <Link2 size={12} aria-hidden="true" /> 来自首页的反向关联（
                    {activeNote.backlinks?.length ?? 0}）
                  </div>
                  {!activeNote.backlinks?.length ? (
                    <p className="hint mt-2">
                      暂无关联。在首页编辑任意「今日关注」或「快速记录」时可关联这篇笔记。
                    </p>
                  ) : (
                    <ul className="backlinks-list">
                      {activeNote.backlinks.map((bl) => (
                        <li key={`${bl.kind}-${bl.id}`}>
                          <Link href="/" className="backlink-item">
                            <span className="step-badge">
                              {bl.kind === "focus_items" ? "今日关注" : "快速记录"}
                            </span>
                            <span className="excerpt">{bl.summary}</span>
                            {bl.localDate && <span className="mono">{bl.localDate}</span>}
                            <ArrowUpRight size={14} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </section>
            )}
          </section>
        )}

        <footer className="site-footer">
          <span>EVANTHE SPACE · LEARNING</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>学习路线 · 日志 · 笔记</span>
        </footer>
      </main>

      <div role="status" className="message">
        {notice && <div>{notice}</div>}
      </div>

      {modal?.kind === "space" && (
        <Modal title={modal.space.name} close={() => setModal(null)}>
          <div className="scope" data-space={modal.space.key}>
            <div className="scope-head">
              <strong>{modal.space.title}</strong>
              <span className="phase-pill">{modal.space.phase}</span>
            </div>
            <p>{modal.space.scope}</p>
          </div>
          <p className="hint mt-5">{modal.space.phase} 规划中，此入口展示设计范围与数据边界。</p>
        </Modal>
      )}

      {modal?.kind === "deleteStepDeps" && (
        <Modal title="节点仍有关联记录" close={() => setModal(null)}>
          <p>
            节点「{modal.step.title}」下仍有 <strong>{modal.logCount}</strong> 条学习日志与{" "}
            <strong>{modal.noteCount}</strong> 篇知识笔记。
          </p>
          <p className="hint mt-3">
            解除关联后，这些日志与笔记会保留为独立记录，不会丢失正文，随后即可安全删除该节点。
          </p>
          <div className="mt-5 flex items-center justify-end gap-3">
            <button type="button" className="link-btn" onClick={() => setModal(null)}>
              取消
            </button>
            <button
              type="button"
              className="delete"
              onClick={() => void handleRequestDeleteStep(modal.step, true)}
            >
              解除关联并删除节点
            </button>
          </div>
        </Modal>
      )}

      {(modal?.kind === "newPath" || modal?.kind === "editPath") && (
        <PathEditorModal
          path={modal.kind === "editPath" ? modal.path : null}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSaved={async (savedPath, msg) => {
            await refreshOverview();
            if (savedPath) setSelectedPathId(savedPath.id);
            setNotice(msg);
          }}
        />
      )}

      {modal?.kind === "editStep" && (
        <StepEditorModal
          step={modal.step}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSaved={async () => {
            await refreshOverview();
            setNotice("已保存节点名称");
          }}
        />
      )}

      {(modal?.kind === "newLog" || modal?.kind === "editLog") && (
        <LogEditorModal
          log={modal.kind === "editLog" ? modal.log : null}
          defaultDate={today}
          defaultStepId={modal.kind === "newLog" ? (modal.defaultStepId ?? null) : null}
          allSteps={allSteps}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSaved={async (msg) => {
            await refreshOverview();
            setNotice(msg);
          }}
        />
      )}

      {(modal?.kind === "newNote" || modal?.kind === "editNote") && (
        <NoteEditorModal
          note={modal.kind === "editNote" ? modal.note : null}
          defaultStepId={modal.kind === "newNote" ? (modal.defaultStepId ?? null) : null}
          allSteps={allSteps}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSaved={async (savedNote, msg) => {
            await refreshOverview();
            if (savedNote) {
              setSelectedNoteId(savedNote.id);
              setTab("notes");
            }
            setNotice(msg);
          }}
        />
      )}

      {modal?.kind === "aiImport" && (
        <AiImportModal
          today={today}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onCommitted={async (result) => {
            await refreshOverview();
            const parts: string[] = [];
            if (result.createdPaths > 0) parts.push(`${result.createdPaths} 条路线`);
            if (result.createdSteps > 0) parts.push(`${result.createdSteps} 个节点`);
            if (result.completedSteps > 0) parts.push(`确认完成 ${result.completedSteps} 个节点`);
            if (result.createdLogs > 0) parts.push(`${result.createdLogs} 条日志`);
            if (result.createdNotes > 0) parts.push(`${result.createdNotes} 篇笔记`);
            if (result.createdFocus > 0) parts.push(`${result.createdFocus} 项首页关注`);
            setNotice(
              parts.length > 0
                ? `已确认导入：${parts.join("、")}`
                : "导入完成，无新增变更",
            );
          }}
        />
      )}
    </div>
  );
}

function NotePaperLinksSection({
  noteId,
  onUnauthorized,
}: {
  noteId: string;
  onUnauthorized: () => void;
}) {
  const [linked, setLinked] = useState<Array<{ id: string; summary: string }>>([]);
  const [papers, setPapers] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedPaperId, setSelectedPaperId] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const [linksRes, papersRes] = await Promise.all([
        fetch(`/api/links?itemId=${encodeURIComponent(noteId)}`),
        fetch("/api/research/papers"),
      ]);
      if (linksRes.status === 401 || papersRes.status === 401) {
        onUnauthorized();
        return;
      }
      if (!active) return;
      const linksData = (await linksRes.json().catch(() => ({}))) as {
        outgoing?: Array<{ id: string; kind: string; summary: string }>;
      };
      const papersData = (await papersRes.json().catch(() => ({}))) as {
        papers?: Array<{ id: string; title: string }>;
      };
      setLinked((linksData.outgoing ?? []).filter((l) => l.kind === "papers"));
      setPapers(papersData.papers ?? []);
    }
    void load();
    return () => {
      active = false;
    };
  }, [noteId, onUnauthorized]);

  if (papers.length === 0 && linked.length === 0) return null;

  const linkable = papers.filter((p) => !linked.some((l) => l.id === p.id));

  async function addPaperLink() {
    if (!selectedPaperId || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: noteId, targetId: selectedPaperId }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const d = (await res.json().catch(() => ({}))) as {
        outgoing?: Array<{ id: string; kind: string; summary: string }>;
      };
      if (res.ok && d.outgoing) {
        setLinked(d.outgoing.filter((l) => l.kind === "papers"));
        setSelectedPaperId("");
      }
    } finally {
      setBusy(false);
    }
  }

  async function removePaperLink(paperId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/links?sourceId=${encodeURIComponent(noteId)}&targetId=${encodeURIComponent(paperId)}`,
        { method: "DELETE" },
      );
      const d = (await res.json().catch(() => ({}))) as {
        outgoing?: Array<{ id: string; kind: string; summary: string }>;
      };
      if (res.ok && d.outgoing) {
        setLinked(d.outgoing.filter((l) => l.kind === "papers"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="link-picker-box">
      <div className="kicker">
        <BookMarked size={12} aria-hidden="true" /> 引用论文（{linked.length}）
      </div>
      {linked.length > 0 && (
        <div className="linked-chips">
          {linked.map((p) => (
            <span key={p.id} className="linked-chip research-chip">
              <Link href={`/research?tab=papers&paperId=${encodeURIComponent(p.id)}`}>
                {p.summary}
                <ArrowUpRight size={12} />
              </Link>
              <button
                type="button"
                aria-label={`解除引用论文 ${p.summary}`}
                disabled={busy}
                onClick={() => void removePaperLink(p.id)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {linkable.length > 0 && (
        <div className="link-picker-row">
          <select
            aria-label="选择要引用的论文"
            value={selectedPaperId}
            onChange={(e) => setSelectedPaperId(e.target.value)}
          >
            <option value="">选择论文引用到此笔记…</option>
            {linkable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={!selectedPaperId || busy}
            onClick={() => void addPaperLink()}
          >
            引用论文
          </button>
        </div>
      )}
    </div>
  );
}

function PathEditorModal({
  path,
  close,
  onUnauthorized,
  onSaved,
}: {
  path: LearningPathDto | null;
  close: () => void;
  onUnauthorized: () => void;
  onSaved: (saved: LearningPathDto | null, msg: string) => Promise<void>;
}) {
  const [base, setBase] = useState(path);
  const [title, setTitle] = useState(path?.title ?? "");
  const [goal, setGoal] = useState(path?.goal ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictLatest, setConflictLatest] = useState<LearningPathDto | null>(null);

  async function save(expectedUpdatedAt?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        base ? `/api/learning/paths/${encodeURIComponent(base.id)}` : "/api/learning/paths",
        {
          method: base ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            goal: goal.trim() || null,
            ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
          }),
        },
      );
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        path?: LearningPathDto;
        latest?: LearningPathDto;
        error?: string;
      };
      if (!res.ok || !data.path) {
        setError(data.error || "保存路线失败");
        if (data.latest) setConflictLatest(data.latest);
        return;
      }
      await onSaved(data.path, base ? "已更新学习路线" : "已创建学习路线");
      close();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!base) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/learning/paths/${encodeURIComponent(base.id)}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "删除路线失败");
        setConfirmDelete(false);
        return;
      }
      await onSaved(null, "已删除学习路线");
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={base ? "编辑学习路线" : "新建学习路线"} close={close} dirty={title !== (base?.title ?? "")}>
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmDelete) void handleDelete();
          else if (title.trim()) void save(base?.updatedAt);
        }}
      >
        {confirmDelete ? (
          <p>确认删除路线「{base?.title}」？路线下若仍有节点，服务端会拒绝删除。</p>
        ) : (
          <>
            <label className="settings-field">
              <span>路线名称</span>
              <input
                type="text"
                aria-label="路线名称"
                maxLength={120}
                value={title}
                placeholder="例如：Machine Learning 基础路线"
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            <label className="settings-field">
              <span>路线目标（可选）</span>
              <textarea
                aria-label="路线目标"
                rows={3}
                maxLength={500}
                value={goal}
                placeholder="这段学习想弄明白的核心问题或阶段目标…"
                onChange={(e) => setGoal(e.target.value)}
              />
            </label>
          </>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        {conflictLatest && !confirmDelete && (
          <div role="alert" className="conflict-box">
            <div className="kicker">检测到并发修改 · 你的草稿已保留</div>
            <p className="conflict-latest">服务器最新标题：{conflictLatest.title}</p>
            <div className="conflict-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setBase(conflictLatest);
                  setTitle(conflictLatest.title);
                  setGoal(conflictLatest.goal ?? "");
                  setConflictLatest(null);
                  setError(null);
                }}
              >
                载入最新版本
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || !title.trim()}
                onClick={() => {
                  const updatedAt = conflictLatest.updatedAt;
                  setBase(conflictLatest);
                  setConflictLatest(null);
                  void save(updatedAt);
                }}
              >
                覆盖保存
              </button>
            </div>
          </div>
        )}

        <div className="settings-actions">
          {base && !confirmDelete && (
            <button type="button" className="delete" onClick={() => setConfirmDelete(true)}>
              删除路线
            </button>
          )}
          <button
            type="button"
            className="link-btn"
            onClick={() => (confirmDelete ? setConfirmDelete(false) : close())}
          >
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || (!confirmDelete && !title.trim())}>
            {confirmDelete ? "确认删除" : busy ? "保存中…" : base ? "保存" : "创建路线"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StepEditorModal({
  step,
  close,
  onUnauthorized,
  onSaved,
}: {
  step: LearningStepDto;
  close: () => void;
  onUnauthorized: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(step.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/learning/steps/${encodeURIComponent(step.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), expectedUpdatedAt: step.updatedAt }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "更新节点失败");
        return;
      }
      await onSaved();
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="编辑学习节点" close={close} dirty={title !== step.title}>
      <form className="settings-form" onSubmit={handleSubmit}>
        <label className="settings-field">
          <span>节点名称</span>
          <input
            type="text"
            aria-label="节点名称"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="settings-actions">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !title.trim()}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LogEditorModal({
  log,
  defaultDate,
  defaultStepId,
  allSteps,
  close,
  onUnauthorized,
  onSaved,
}: {
  log: LearningLogDto | null;
  defaultDate: string;
  defaultStepId: string | null;
  allSteps: Array<LearningStepDto & { pathTitle: string }>;
  close: () => void;
  onUnauthorized: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [base, setBase] = useState(log);
  const [localDate, setLocalDate] = useState(log?.localDate ?? defaultDate);
  const [stepId, setStepId] = useState<string>(log?.stepId ?? defaultStepId ?? "");
  const [body, setBody] = useState(log?.body ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictLatest, setConflictLatest] = useState<LearningLogDto | null>(null);

  async function save(expectedUpdatedAt?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        base ? `/api/learning/logs/${encodeURIComponent(base.id)}` : "/api/learning/logs",
        {
          method: base ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            localDate,
            stepId: stepId || null,
            body: body.trim(),
            ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
          }),
        },
      );
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        log?: LearningLogDto;
        latest?: LearningLogDto;
        error?: string;
      };
      if (!res.ok || !data.log) {
        setError(data.error || "保存日志失败");
        if (data.latest) setConflictLatest(data.latest);
        return;
      }
      await onSaved(base ? "已保存学习日志" : "已记录学习日志");
      close();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!base) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/learning/logs/${encodeURIComponent(base.id)}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        setError("删除日志失败");
        return;
      }
      await onSaved("已删除学习日志");
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={base ? "编辑学习日志" : "写学习日志"} close={close} dirty={body !== (base?.body ?? "")}>
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmDelete) void handleDelete();
          else if (body.trim()) void save(base?.updatedAt);
        }}
      >
        {confirmDelete ? (
          <p>删除后关联的时间线动态也会一并移除，此操作无法撤销。</p>
        ) : (
          <>
            <div className="settings-field">
              <span>学习日期</span>
              <DateField
                ariaLabel="学习日期"
                value={localDate}
                onChange={setLocalDate}
                required
              />
            </div>
            <label className="settings-field">
              <span>关联学习节点（可选）</span>
              <select aria-label="关联学习节点" value={stepId} onChange={(e) => setStepId(e.target.value)}>
                <option value="">不挂节点（独立日志）</option>
                {allSteps.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.pathTitle} / {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="settings-field">
              <span>学习过程记录</span>
              <textarea
                aria-label="日志内容"
                rows={6}
                maxLength={20000}
                value={body}
                placeholder="记录今天弄懂了什么、卡在哪里、下次从哪继续…"
                onChange={(e) => setBody(e.target.value)}
                required
              />
            </label>
          </>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        {conflictLatest && !confirmDelete && (
          <div role="alert" className="conflict-box">
            <div className="kicker">检测到并发修改 · 你的草稿已保留</div>
            <p className="conflict-latest">{conflictLatest.body}</p>
            <div className="conflict-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setBase(conflictLatest);
                  setBody(conflictLatest.body);
                  setLocalDate(conflictLatest.localDate);
                  setStepId(conflictLatest.stepId ?? "");
                  setConflictLatest(null);
                  setError(null);
                }}
              >
                载入最新版本
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const u = conflictLatest.updatedAt;
                  setBase(conflictLatest);
                  setConflictLatest(null);
                  void save(u);
                }}
              >
                覆盖保存
              </button>
            </div>
          </div>
        )}

        <div className="settings-actions">
          {base && !confirmDelete && (
            <button type="button" className="delete" onClick={() => setConfirmDelete(true)}>
              删除
            </button>
          )}
          <button
            type="button"
            className="link-btn"
            onClick={() => (confirmDelete ? setConfirmDelete(false) : close())}
          >
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || (!confirmDelete && !body.trim())}>
            {confirmDelete ? "确认删除" : busy ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function NoteEditorModal({
  note,
  defaultStepId,
  allSteps,
  close,
  onUnauthorized,
  onSaved,
}: {
  note: NoteDto | null;
  defaultStepId: string | null;
  allSteps: Array<LearningStepDto & { pathTitle: string }>;
  close: () => void;
  onUnauthorized: () => void;
  onSaved: (saved: NoteDto | null, msg: string) => Promise<void>;
}) {
  const [base, setBase] = useState(note);
  const [title, setTitle] = useState(note?.title ?? "");
  const [stepId, setStepId] = useState<string>(note?.stepId ?? defaultStepId ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictLatest, setConflictLatest] = useState<NoteDto | null>(null);

  async function save(expectedUpdatedAt?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        base ? `/api/learning/notes/${encodeURIComponent(base.id)}` : "/api/learning/notes",
        {
          method: base ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            stepId: stepId || null,
            body: body.trim(),
            ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
          }),
        },
      );
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        note?: NoteDto;
        latest?: NoteDto;
        error?: string;
      };
      if (!res.ok || !data.note) {
        setError(data.error || "保存笔记失败");
        if (data.latest) setConflictLatest(data.latest);
        return;
      }
      await onSaved(data.note, base ? "已更新知识笔记" : "已创建知识笔记");
      close();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!base) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/learning/notes/${encodeURIComponent(base.id)}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        setError("删除笔记失败");
        return;
      }
      await onSaved(null, "已删除知识笔记");
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={base ? "编辑知识笔记" : "新建知识笔记"} close={close} dirty={body !== (base?.body ?? "")}>
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmDelete) void handleDelete();
          else if (title.trim() && body.trim()) void save(base?.updatedAt);
        }}
      >
        {confirmDelete ? (
          <p>删除后，指向该笔记的首页关联与时间线动态也会一并移除，此操作无法撤销。</p>
        ) : (
          <>
            <label className="settings-field">
              <span>笔记标题</span>
              <input
                type="text"
                aria-label="笔记标题"
                maxLength={160}
                value={title}
                placeholder="例如：Scaled Dot-Product Attention 推导要点"
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            <label className="settings-field">
              <span>归属学习节点（可选）</span>
              <select aria-label="归属学习节点" value={stepId} onChange={(e) => setStepId(e.target.value)}>
                <option value="">独立知识笔记</option>
                {allSteps.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.pathTitle} / {s.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="settings-field">
              <span>笔记正文</span>
              <textarea
                aria-label="笔记正文"
                rows={8}
                maxLength={20000}
                value={body}
                placeholder="整理可长期复用的概念解释、直觉、公式或反例…"
                onChange={(e) => setBody(e.target.value)}
                required
              />
            </label>
          </>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        {conflictLatest && !confirmDelete && (
          <div role="alert" className="conflict-box">
            <div className="kicker">检测到并发修改 · 你的草稿已保留</div>
            <p className="conflict-latest">服务器最新标题：{conflictLatest.title}</p>
            <div className="conflict-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setBase(conflictLatest);
                  setTitle(conflictLatest.title);
                  setBody(conflictLatest.body);
                  setStepId(conflictLatest.stepId ?? "");
                  setConflictLatest(null);
                  setError(null);
                }}
              >
                载入最新版本
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const u = conflictLatest.updatedAt;
                  setBase(conflictLatest);
                  setConflictLatest(null);
                  void save(u);
                }}
              >
                覆盖保存
              </button>
            </div>
          </div>
        )}

        <div className="settings-actions">
          {base && !confirmDelete && (
            <button type="button" className="delete" onClick={() => setConfirmDelete(true)}>
              删除
            </button>
          )}
          <button
            type="button"
            className="link-btn"
            onClick={() => (confirmDelete ? setConfirmDelete(false) : close())}
          >
            取消
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || (!confirmDelete && (!title.trim() || !body.trim()))}
          >
            {confirmDelete ? "确认删除" : busy ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
