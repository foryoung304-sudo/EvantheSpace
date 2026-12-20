"use client";

import {
  ArrowUpRight,
  Check,
  FileCode2,
  FlaskConical,
  FolderClosed,
  House,
  Link2,
  Lock,
  LogOut,
  Milestone,
  NotebookPen,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { dayLabel, formatInZone, type Space } from "@/features/home/preview";
import type { MilestoneDto, ProjectDto } from "@/features/projects/server/types";
import type { ExperimentState, ProjectState } from "@/server/db/schema";
import { AttachmentTray } from "@/shared/ui/attachment-tray";
import { DateField } from "@/shared/ui/date-field";
import { Modal } from "@/shared/ui/modal";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";
import { useSpaceTheme } from "@/shared/ui/theme-provider";

const PROJECT_STATE_LABELS: Record<ProjectState, string> = {
  planned: "规划中",
  active: "进行中",
  paused: "已暂停",
  completed: "已完成",
};

type ProjectModal =
  | null
  | { kind: "newProject" }
  | { kind: "newAdr"; projectId: string }
  | { kind: "newDevLog"; projectId: string }
  | { kind: "space"; space: Space };

export function ProjectsWorkspace({
  initialProjects,
  availableExperiments,
  timeZone,
  today,
  initialProjectId,
}: {
  initialProjects: ProjectDto[];
  availableExperiments: Array<{ id: string; title: string; state: ExperimentState }>;
  timeZone: string;
  today: string;
  initialProjectId: string | null;
}) {
  const { dark, toggleDark } = useSpaceTheme();
  const [projects, setProjects] = useState(initialProjects);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialProjectId ?? initialProjects[0]?.id ?? null,
  );
  const [newMilestoneTitle, setNewMilestoneTitle] = useState("");
  const [newMilestoneDue, setNewMilestoneDue] = useState("");
  const [addingMilestone, setAddingMilestone] = useState(false);
  const [busyMsIds, setBusyMsIds] = useState<ReadonlySet<string>>(new Set());
  const [linkExpId, setLinkExpId] = useState("");
  const [modal, setModal] = useState<ProjectModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
    window.location.assign("/login");
  }, []);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/projects/overview");
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { projects?: ProjectDto[] };
    if (!res.ok || !data.projects) return;
    setProjects(data.projects);
    setSelectedId((prev) =>
      prev && data.projects?.some((p) => p.id === prev) ? prev : (data.projects?.[0]?.id ?? null),
    );
  }, [handleUnauthorized]);

  const active = projects.find((p) => p.id === selectedId) ?? projects[0] ?? null;

  async function handleStateChange(proj: ProjectDto, nextState: ProjectState) {
    if (proj.state === nextState) return;
    const res = await fetch(`/api/projects/${encodeURIComponent(proj.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: nextState, expectedUpdatedAt: proj.updatedAt }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(d.error || "更新项目状态失败");
      return;
    }
    await refresh();
    setNotice(`项目状态已切换为「${PROJECT_STATE_LABELS[nextState]}」`);
  }

  async function handleAddMilestone(e: FormEvent) {
    e.preventDefault();
    if (!active || !newMilestoneTitle.trim() || addingMilestone) return;
    setAddingMilestone(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(active.id)}/milestones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newMilestoneTitle.trim(),
          dueDate: newMilestoneDue.trim() || null,
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(d.error || "添加里程碑失败");
        return;
      }
      setNewMilestoneTitle("");
      setNewMilestoneDue("");
      await refresh();
      setNotice("已添加里程碑");
    } finally {
      setAddingMilestone(false);
    }
  }

  async function handleToggleMilestone(ms: MilestoneDto) {
    if (busyMsIds.has(ms.id)) return;
    const targetDone = !ms.completedAt;
    const optimisticAt = targetDone ? new Date().toISOString() : null;
    const prevAt = ms.completedAt;

    setProjects((prev) =>
      prev.map((p) =>
        p.id === ms.projectId
          ? {
              ...p,
              milestones: p.milestones.map((m) =>
                m.id === ms.id ? { ...m, completedAt: optimisticAt } : m,
              ),
            }
          : p,
      ),
    );
    setBusyMsIds((prev) => new Set(prev).add(ms.id));
    try {
      const res = await fetch(`/api/projects/milestones/${encodeURIComponent(ms.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: targetDone }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === ms.projectId
              ? {
                  ...p,
                  milestones: p.milestones.map((m) =>
                    m.id === ms.id ? { ...m, completedAt: prevAt } : m,
                  ),
                }
              : p,
          ),
        );
        return;
      }
      await refresh();
    } finally {
      setBusyMsIds((prev) => {
        const next = new Set(prev);
        next.delete(ms.id);
        return next;
      });
    }
  }

  async function handleLinkExperiment(projectId: string) {
    if (!linkExpId) return;
    const res = await fetch("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId: projectId, targetId: linkExpId }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (res.ok) {
      setLinkExpId("");
      await refresh();
      setNotice("已关联科研实验");
    }
  }

  async function handleUnlinkExperiment(projectId: string, expId: string) {
    const res = await fetch(
      `/api/links?sourceId=${encodeURIComponent(projectId)}&targetId=${encodeURIComponent(expId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      await refresh();
      setNotice("已解除实验关联（原实验与版本不变）");
    }
  }

  async function handleDelete(url: string, msg: string) {
    const res = await fetch(url, { method: "DELETE" });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice(d.error || "删除失败");
      return;
    }
    await refresh();
    setNotice(msg);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    handleUnauthorized();
  }

  const formatted = now !== null ? formatInZone(now, timeZone) : null;

  return (
    <div id="home" className="space-shell" data-theme={dark ? "night" : "day"}>
      <SpaceRail
        active="projects"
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

          <span className="badge" style={{ borderColor: "var(--projects)", color: "var(--projects)" }}>
            <FolderClosed size={12} aria-hidden="true" />
            <span>PROJECTS · 项目档案</span>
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
              决策可追溯
            </span>
          </div>
        </header>

        <section className="room-hero">
          <div className="kicker" style={{ color: "var(--projects)" }}>
            05 · PROJECTS · 架构决策 · 开发日志 · 里程碑
          </div>
          <h1>
            <span className="greet">PROJECTS</span>
            <span className="thin">
              保留做过的<span style={{ color: "var(--projects)" }}>每一个决定</span>。
            </span>
          </h1>
          <p className="room-lead">
            项目支持暂停与重启并保留全部历史；架构记录保存约束与取舍，里程碑由你独立控制完成态且不自动关闭项目。
          </p>

          <div className="room-bar">
            <span className="hint">共 {projects.length} 个项目档案</span>
            <button
              type="button"
              className="btn primary"
              onClick={() => setModal({ kind: "newProject" })}
            >
              <Plus size={14} />
              新建项目档案
            </button>
          </div>
        </section>

        <section className="learning-split" aria-label="项目档案列表">
          <div className="learning-list">
            {projects.length === 0 ? (
              <div className="panel-card empty-card">
                <FolderClosed size={20} aria-hidden="true" />
                <p>还没有项目档案。点击上方「新建项目档案」，开始记录硬件、算法或软件项目的架构与里程碑。</p>
              </div>
            ) : (
              projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`learn-item-card project-card${active?.id === p.id ? " active" : ""}`}
                  onClick={() => setSelectedId(p.id)}
                >
                  <div className="learn-item-top">
                    <strong>{p.title}</strong>
                    <span className={`state-chip state-${p.state}`}>
                      {PROJECT_STATE_LABELS[p.state]}
                    </span>
                  </div>
                  {p.summary && <p className="learn-item-sub">{p.summary}</p>}
                  <span className="learn-item-meta">
                    {p.milestones.filter((m) => m.completedAt).length}/{p.milestones.length} 里程碑 ·{" "}
                    {p.architectureRecords.length} ADR · {p.linkedExperiments.length} 实验
                  </span>
                </button>
              ))
            )}
          </div>

          {active && (
            <section className="panel-card learning-detail" aria-label="项目详情">
              <div className="detail-head">
                <div>
                  <div className="kicker" style={{ color: "var(--projects)" }}>
                    PROJECT DOSSIER · {PROJECT_STATE_LABELS[active.state]}
                  </div>
                  <h2>{active.title}</h2>
                  {active.summary && <p className="detail-goal">{active.summary}</p>}
                </div>
                <div className="room-bar-actions">
                  <select
                    aria-label="项目状态"
                    className="state-select"
                    value={active.state}
                    onChange={(e) => void handleStateChange(active, e.target.value as ProjectState)}
                  >
                    {(Object.entries(PROJECT_STATE_LABELS) as Array<[ProjectState, string]>).map(
                      ([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                  <button
                    type="button"
                    className="btn"
                    aria-label="删除项目"
                    onClick={() =>
                      void handleDelete(
                        `/api/projects/${encodeURIComponent(active.id)}`,
                        "已删除项目档案",
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {/* Milestones */}
              <div className="link-picker-box">
                <div className="kicker">
                  <Milestone size={12} aria-hidden="true" /> 里程碑（完成全部里程碑不会自动关闭项目）
                </div>
                <div className="steps-list">
                  {active.milestones.map((ms) => {
                    const done = Boolean(ms.completedAt);
                    return (
                      <div key={ms.id} className={`step-row${done ? " done" : ""}`}>
                        <label className="tick">
                          <input
                            type="checkbox"
                            aria-label={ms.title}
                            checked={done}
                            disabled={busyMsIds.has(ms.id)}
                            onChange={() => void handleToggleMilestone(ms)}
                          />
                          <Check size={13} />
                        </label>
                        <span className={`step-title${done ? " done" : ""}`}>{ms.title}</span>
                        {ms.dueDate && <span className="mono">{ms.dueDate}</span>}
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`删除里程碑 ${ms.title}`}
                          onClick={() =>
                            void handleDelete(
                              `/api/projects/milestones/${encodeURIComponent(ms.id)}`,
                              "已删除里程碑",
                            )
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <form className="inline-add-form" onSubmit={handleAddMilestone}>
                  <input
                    type="text"
                    aria-label="新里程碑标题"
                    placeholder="添加可检查的阶段里程碑…"
                    value={newMilestoneTitle}
                    onChange={(e) => setNewMilestoneTitle(e.target.value)}
                  />
                  <DateField
                    ariaLabel="里程碑目标日期"
                    className="compact-date-field"
                    value={newMilestoneDue}
                    onChange={setNewMilestoneDue}
                    timeZone={timeZone}
                    clearable
                  />
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={addingMilestone || !newMilestoneTitle.trim()}
                  >
                    <Plus size={14} />
                    添加里程碑
                  </button>
                </form>
              </div>

              {/* Architecture Records (ADR) */}
              <div className="link-picker-box">
                <div className="pane-bar">
                  <span className="kicker">
                    <FileCode2 size={12} aria-hidden="true" /> 架构决策记录（ADR ·{" "}
                    {active.architectureRecords.length}）
                  </span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModal({ kind: "newAdr", projectId: active.id })}
                  >
                    <Plus size={13} />
                    写架构决策
                  </button>
                </div>
                {active.architectureRecords.map((adr) => (
                  <div key={adr.id} className="sub-record-card">
                    <div className="log-card-top">
                      <strong>{adr.title}</strong>
                      <button
                        type="button"
                        className="icon-btn ml-auto"
                        aria-label={`删除架构记录 ${adr.title}`}
                        onClick={() =>
                          void handleDelete(
                            `/api/projects/architecture/${encodeURIComponent(adr.id)}`,
                            "已删除架构记录",
                          )
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <p>{adr.body}</p>
                  </div>
                ))}
              </div>

              <AttachmentTray
                key={active.id}
                itemId={active.id}
                title="项目附件（设计稿 / PDF / 截图 / 文档）"
                emptyHint="可上传架构图、PDF 规格书、界面截图、Markdown 或配置 JSON（单文件 ≤ 50 MiB）。"
                onUnauthorized={handleUnauthorized}
                onNotice={setNotice}
              />

              {/* Development Logs */}
              <div className="link-picker-box">
                <div className="pane-bar">
                  <span className="kicker">
                    <NotebookPen size={12} aria-hidden="true" /> 开发过程日志（
                    {active.developmentLogs.length}）
                  </span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModal({ kind: "newDevLog", projectId: active.id })}
                  >
                    <Plus size={13} />
                    记开发日志
                  </button>
                </div>
                {active.developmentLogs.map((dl) => (
                  <div key={dl.id} className="sub-record-card">
                    <div className="log-card-top">
                      <span className="mono">{dl.localDate}</span>
                      <button
                        type="button"
                        className="icon-btn ml-auto"
                        aria-label={`删除开发日志 ${dl.localDate}`}
                        onClick={() =>
                          void handleDelete(
                            `/api/projects/logs/${encodeURIComponent(dl.id)}`,
                            "已删除开发日志",
                          )
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <p>{dl.body}</p>
                  </div>
                ))}
              </div>

              {/* Linked Experiments */}
              <div className="link-picker-box">
                <div className="kicker">
                  <FlaskConical size={12} aria-hidden="true" /> 关联科研实验（
                  {active.linkedExperiments.length}）
                </div>
                {active.linkedExperiments.length > 0 && (
                  <div className="linked-chips">
                    {active.linkedExperiments.map((le) => (
                      <span key={le.id} className="linked-chip research-chip">
                        <Link href={`/research?tab=experiments&experimentId=${encodeURIComponent(le.id)}`}>
                          {le.title}
                          <ArrowUpRight size={12} />
                        </Link>
                        <button
                          type="button"
                          aria-label={`解除关联实验 ${le.title}`}
                          onClick={() => void handleUnlinkExperiment(active.id, le.id)}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {availableExperiments.length > 0 && (
                  <div className="link-picker-row">
                    <select
                      aria-label="选择要关联的科研实验"
                      value={linkExpId}
                      onChange={(e) => setLinkExpId(e.target.value)}
                    >
                      <option value="">选择实验关联到此项目…</option>
                      {availableExperiments
                        .filter((e) => !active.linkedExperiments.some((le) => le.id === e.id))
                        .map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.title}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      className="btn"
                      disabled={!linkExpId}
                      onClick={() => void handleLinkExperiment(active.id)}
                    >
                      关联实验
                    </button>
                  </div>
                )}
              </div>

              {/* Home Backlinks */}
              {active.homeBacklinks.length > 0 && (
                <section className="backlinks-box" aria-label="来自首页的关联">
                  <div className="kicker">
                    <Link2 size={12} aria-hidden="true" /> 来自首页的反向关联（
                    {active.homeBacklinks.length}）
                  </div>
                  <ul className="backlinks-list">
                    {active.homeBacklinks.map((bl) => (
                      <li key={`${bl.kind}-${bl.id}`}>
                        <Link href="/" className="backlink-item">
                          <span className="step-badge">
                            {bl.kind === "focus_items" ? "今日关注" : "快速记录"}
                          </span>
                          <span className="excerpt">{bl.summary}</span>
                          <ArrowUpRight size={14} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </section>
          )}
        </section>

        <footer className="site-footer">
          <span>EVANTHE SPACE · PROJECTS</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>项目档案 · ADR · 里程碑</span>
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

      {modal?.kind === "newProject" && (
        <ProjectCreateModal
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onCreated={async (proj) => {
            await refresh();
            setSelectedId(proj.id);
            setNotice("已创建项目档案");
          }}
        />
      )}

      {modal?.kind === "newAdr" && (
        <AdrCreateModal
          projectId={modal.projectId}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onCreated={async () => {
            await refresh();
            setNotice("已保存架构决策记录");
          }}
        />
      )}

      {modal?.kind === "newDevLog" && (
        <DevLogCreateModal
          projectId={modal.projectId}
          defaultDate={today}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onCreated={async () => {
            await refresh();
            setNotice("已记录开发日志");
          }}
        />
      )}
    </div>
  );
}

function ProjectCreateModal({
  close,
  onUnauthorized,
  onCreated,
}: {
  close: () => void;
  onUnauthorized: () => void;
  onCreated: (p: ProjectDto) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [state, setState] = useState<ProjectState>("active");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), summary: summary.trim() || null, state }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const d = (await res.json().catch(() => ({}))) as { project?: ProjectDto; error?: string };
      if (!res.ok || !d.project) {
        setError(d.error || "创建项目失败");
        return;
      }
      await onCreated(d.project);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="新建项目档案" close={close} dirty={!!title}>
      <form className="settings-form" onSubmit={submit}>
        <label className="settings-field">
          <span>项目名称</span>
          <input
            type="text"
            aria-label="项目名称"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label className="settings-field">
          <span>初始状态</span>
          <select aria-label="初始状态" value={state} onChange={(e) => setState(e.target.value as ProjectState)}>
            {(Object.entries(PROJECT_STATE_LABELS) as Array<[ProjectState, string]>).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-field">
          <span>目标与范围简介（可选）</span>
          <textarea aria-label="项目简介" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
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
            {busy ? "创建中…" : "创建项目"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AdrCreateModal({
  projectId,
  close,
  onUnauthorized,
  onCreated,
}: {
  projectId: string;
  close: () => void;
  onUnauthorized: () => void;
  onCreated: () => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/architecture`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), body: body.trim() }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(d.error || "保存失败");
        return;
      }
      await onCreated();
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="新建架构决策记录（ADR）" close={close} dirty={!!title || !!body}>
      <form className="settings-form" onSubmit={submit}>
        <label className="settings-field">
          <span>决策标题</span>
          <input
            type="text"
            aria-label="决策标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label className="settings-field">
          <span>约束、选择、理由与后果</span>
          <textarea aria-label="决策正文" rows={5} value={body} onChange={(e) => setBody(e.target.value)} required />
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
          <button type="submit" className="primary" disabled={busy || !title.trim() || !body.trim()}>
            {busy ? "保存中…" : "保存 ADR"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DevLogCreateModal({
  projectId,
  defaultDate,
  close,
  onUnauthorized,
  onCreated,
}: {
  projectId: string;
  defaultDate: string;
  close: () => void;
  onUnauthorized: () => void;
  onCreated: () => Promise<void>;
}) {
  const [localDate, setLocalDate] = useState(defaultDate);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/logs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ localDate, body: body.trim() }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(d.error || "保存失败");
        return;
      }
      await onCreated();
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="记开发日志" close={close} dirty={!!body}>
      <form className="settings-form" onSubmit={submit}>
        <div className="settings-field">
          <span>日期</span>
          <DateField
            ariaLabel="开发日志日期"
            value={localDate}
            onChange={setLocalDate}
            required
          />
        </div>
        <label className="settings-field">
          <span>开发进展与问题排查</span>
          <textarea
            aria-label="开发日志内容"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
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
          <button type="submit" className="primary" disabled={busy || !body.trim()}>
            {busy ? "保存中…" : "保存日志"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
