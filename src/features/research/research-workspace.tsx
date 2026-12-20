"use client";

import {
  ArrowUpRight,
  Ban,
  BookMarked,
  CheckCircle2,
  Database,
  FlaskConical,
  House,
  Link2,
  Lock,
  LogOut,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { dayLabel, formatInZone, type Space } from "@/features/home/preview";
import type {
  ExperimentDto,
  PaperDto,
  ResearchOverviewDto,
  ResearchQuestionDto,
} from "@/features/research/server/types";
import type { ExperimentState } from "@/server/db/schema";
import { AttachmentTray, formatBytes } from "@/shared/ui/attachment-tray";
import { Modal } from "@/shared/ui/modal";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";
import { useSpaceTheme } from "@/shared/ui/theme-provider";

type ResearchTab = "questions" | "experiments" | "papers" | "assets";

const EXP_STATE_LABEL: Record<ExperimentState, string> = {
  planned: "计划中",
  running: "运行中",
  succeeded: "成功",
  failed: "失败",
  cancelled: "已取消",
};

type ResearchModal =
  | null
  | { kind: "newPaper" }
  | { kind: "newQuestion" }
  | { kind: "newDataset" }
  | { kind: "newModel" }
  | { kind: "newDatasetVersion"; datasetId: string; datasetName: string }
  | { kind: "newModelVersion"; modelId: string; modelName: string }
  | { kind: "newExperiment"; defaultQuestionId?: string }
  | { kind: "finishExperiment"; exp: ExperimentDto; targetState: "succeeded" | "failed" | "cancelled" }
  | { kind: "space"; space: Space };

export function ResearchWorkspace({
  initialOverview,
  timeZone,
  initialTab,
  initialPaperId,
  initialQuestionId,
  initialExperimentId,
}: {
  initialOverview: ResearchOverviewDto;
  timeZone: string;
  initialTab: ResearchTab;
  initialPaperId: string | null;
  initialQuestionId: string | null;
  initialExperimentId: string | null;
}) {
  const { dark, toggleDark } = useSpaceTheme();
  const [tab, setTab] = useState<ResearchTab>(initialTab);
  const [papers, setPapers] = useState(initialOverview.papers);
  const [questions, setQuestions] = useState(initialOverview.questions);
  const [datasets, setDatasets] = useState(initialOverview.datasets);
  const [models, setModels] = useState(initialOverview.models);
  const [experiments, setExperiments] = useState(initialOverview.experiments);

  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(
    initialQuestionId ?? initialOverview.questions[0]?.id ?? null,
  );
  const [selectedExperimentId, setSelectedExperimentId] = useState<string | null>(
    initialExperimentId ?? initialOverview.experiments[0]?.id ?? null,
  );
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(
    initialPaperId ?? initialOverview.papers[0]?.id ?? null,
  );
  const [modal, setModal] = useState<ResearchModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [linkPaperId, setLinkPaperId] = useState("");
  const [conclusionDraft, setConclusionDraft] = useState("");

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
    const res = await fetch("/api/research/overview");
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as Partial<ResearchOverviewDto>;
    if (!res.ok || !data.papers || !data.questions || !data.datasets || !data.models || !data.experiments) {
      return;
    }
    setPapers(data.papers);
    setQuestions(data.questions);
    setDatasets(data.datasets);
    setModels(data.models);
    setExperiments(data.experiments);
    setSelectedQuestionId((prev) =>
      prev && data.questions?.some((q) => q.id === prev) ? prev : (data.questions?.[0]?.id ?? null),
    );
    setSelectedExperimentId((prev) =>
      prev && data.experiments?.some((e) => e.id === prev)
        ? prev
        : (data.experiments?.[0]?.id ?? null),
    );
    setSelectedPaperId((prev) =>
      prev && data.papers?.some((p) => p.id === prev) ? prev : (data.papers?.[0]?.id ?? null),
    );
  }, [handleUnauthorized]);

  const activeQuestion = questions.find((q) => q.id === selectedQuestionId) ?? questions[0] ?? null;
  const activeExp = experiments.find((e) => e.id === selectedExperimentId) ?? experiments[0] ?? null;
  const activePaper = papers.find((p) => p.id === selectedPaperId) ?? papers[0] ?? null;

  useEffect(() => {
    setConclusionDraft(activeQuestion?.conclusion ?? "");
  }, [activeQuestion?.id, activeQuestion?.conclusion]);

  async function toggleQuestionState(q: ResearchQuestionDto) {
    const nextState = q.state === "open" ? "resolved" : "open";
    const res = await fetch(`/api/research/questions/${encodeURIComponent(q.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        state: nextState,
        conclusion: conclusionDraft.trim() || null,
        expectedUpdatedAt: q.updatedAt,
      }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(d.error || "更新问题状态失败");
      return;
    }
    await refresh();
    setNotice(nextState === "resolved" ? "已标记研究问题为已解决" : "已重新打开研究问题");
  }

  async function linkPaperToQuestion(questionId: string) {
    if (!linkPaperId) return;
    const res = await fetch("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId: questionId, targetId: linkPaperId }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (res.ok) {
      setLinkPaperId("");
      await refresh();
      setNotice("已关联支撑论文");
    }
  }

  async function unlinkPaperFromQuestion(questionId: string, paperId: string) {
    const res = await fetch(
      `/api/links?sourceId=${encodeURIComponent(questionId)}&targetId=${encodeURIComponent(paperId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      await refresh();
      setNotice("已解除论文关联（原论文保留）");
    }
  }

  async function startExperiment(exp: ExperimentDto) {
    const res = await fetch(`/api/research/experiments/${encodeURIComponent(exp.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: "running", expectedUpdatedAt: exp.updatedAt }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice(data.error || "启动实验失败");
      return;
    }
    await refresh();
    setNotice("实验已开始运行，方案与版本已锁定");
  }

  async function handleRerun(exp: ExperimentDto) {
    const res = await fetch(`/api/research/experiments/${encodeURIComponent(exp.id)}/rerun`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { experiment?: ExperimentDto; error?: string };
    if (!res.ok || !data.experiment) {
      setNotice(data.error || "重跑实验失败");
      return;
    }
    await refresh();
    setSelectedExperimentId(data.experiment.id);
    setNotice("已基于原配置生成新的计划实验");
  }

  async function handleDelete(url: string, successMsg: string) {
    const res = await fetch(url, { method: "DELETE" });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice(data.error || "删除失败");
      return;
    }
    await refresh();
    setNotice(successMsg);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    handleUnauthorized();
  }

  const formatted = now !== null ? formatInZone(now, timeZone) : null;
  const allDatasetVersions = datasets.flatMap((d) => d.versions);
  const allModelVersions = models.flatMap((m) => m.versions);

  return (
    <div id="home" className="space-shell" data-theme={dark ? "night" : "day"}>
      <SpaceRail
        active="research"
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

          <span className="badge" style={{ borderColor: "var(--research)", color: "var(--research)" }}>
            <FlaskConical size={12} aria-hidden="true" />
            <span>RESEARCH · 科研实验室</span>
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
              版本锁定追溯
            </span>
          </div>
        </header>

        <section className="room-hero">
          <div className="kicker" style={{ color: "var(--research)" }}>
            04 · RESEARCH · 问题 · 文献 · 锁定版本实验
          </div>
          <h1>
            <span className="greet">Research</span>
            <span className="thin">
              每一次结果都可<span style={{ color: "var(--research)" }}>溯源</span>。
            </span>
          </h1>
          <p className="room-lead">
            研究问题关联文献依据与多次实验；实验一旦运行即锁定方案、参数、数据集与模型版本，重跑生成新实验以保留全部失败与成功证据。
          </p>

          <div className="room-bar">
            <div className="seg-tabs" role="tablist" aria-label="科研空间视图">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "questions"}
                onClick={() => setTab("questions")}
              >
                研究问题 ({questions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "experiments"}
                onClick={() => setTab("experiments")}
              >
                实验记录 ({experiments.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "papers"}
                onClick={() => setTab("papers")}
              >
                论文库 ({papers.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "assets"}
                onClick={() => setTab("assets")}
              >
                数据集与模型 ({datasets.length + models.length})
              </button>
            </div>

            <div className="room-bar-actions">
              {tab === "questions" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newQuestion" })}
                >
                  <Plus size={14} />
                  新建研究问题
                </button>
              )}
              {tab === "experiments" && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={questions.length === 0}
                  title={questions.length === 0 ? "请先创建至少一个研究问题" : "新建实验"}
                  onClick={() =>
                    setModal({
                      kind: "newExperiment",
                      defaultQuestionId: activeQuestion?.id ?? questions[0]?.id,
                    })
                  }
                >
                  <Plus size={14} />
                  新建实验
                </button>
              )}
              {tab === "papers" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newPaper" })}
                >
                  <Plus size={14} />
                  收录论文
                </button>
              )}
              {tab === "assets" && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setModal({ kind: "newDataset" })}
                  >
                    <Plus size={14} />
                    登记数据集
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => setModal({ kind: "newModel" })}
                  >
                    <Plus size={14} />
                    登记模型
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* TAB 1: RESEARCH QUESTIONS */}
        {tab === "questions" && (
          <section className="learning-split" aria-label="研究问题列表">
            <div className="learning-list">
              {questions.length === 0 ? (
                <div className="panel-card empty-card">
                  <FlaskConical size={20} aria-hidden="true" />
                  <p>还没有研究问题。点击上方「新建问题」明确要验证的假设，再关联支撑文献与多次实验。</p>
                </div>
              ) : (
                questions.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    className={`learn-item-card research-card${activeQuestion?.id === q.id ? " active" : ""}`}
                    onClick={() => setSelectedQuestionId(q.id)}
                  >
                    <div className="learn-item-top">
                      <strong>{q.title}</strong>
                      <span className={`state-chip state-${q.state}`}>
                        {q.state === "open" ? "研究中" : "已解决"}
                      </span>
                    </div>
                    {q.description && <p className="learn-item-sub">{q.description}</p>}
                    <span className="learn-item-meta">
                      {q.experimentCount} 次实验 · {q.linkedPapers.length} 篇支撑论文
                    </span>
                  </button>
                ))
              )}
            </div>

            {activeQuestion && (
              <section className="panel-card learning-detail" aria-label="研究问题详情">
                <div className="detail-head">
                  <div>
                    <div className="kicker" style={{ color: "var(--research)" }}>
                      RESEARCH QUESTION · {activeQuestion.state === "open" ? "OPEN" : "RESOLVED"}
                    </div>
                    <h2>{activeQuestion.title}</h2>
                    {activeQuestion.description && (
                      <p className="detail-goal">{activeQuestion.description}</p>
                    )}
                  </div>
                  <div className="room-bar-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        setModal({ kind: "newExperiment", defaultQuestionId: activeQuestion.id })
                      }
                    >
                      <Plus size={14} />
                      为此问题建实验
                    </button>
                    <button
                      type="button"
                      className="btn"
                      aria-label="删除研究问题"
                      onClick={() =>
                        void handleDelete(
                          `/api/research/questions/${encodeURIComponent(activeQuestion.id)}`,
                          "已删除研究问题",
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Conclusion & manual open/resolved toggle */}
                <div className="link-picker-box">
                  <label className="settings-field">
                    <span>阶段结论（单次实验成功不会自动关闭问题）</span>
                    <textarea
                      rows={3}
                      aria-label="研究结论"
                      value={conclusionDraft}
                      placeholder="综合多次实验与文献证据后的阶段性结论…"
                      onChange={(e) => setConclusionDraft(e.target.value)}
                    />
                  </label>
                  <div className="workbench-actions">
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => void toggleQuestionState(activeQuestion)}
                    >
                      {activeQuestion.state === "open" ? "标记问题已解决" : "重新打开问题"}
                    </button>
                  </div>
                </div>

                {/* Linked Papers */}
                <div className="link-picker-box">
                  <div className="kicker">
                    <BookMarked size={12} aria-hidden="true" /> 支撑文献（
                    {activeQuestion.linkedPapers.length}）
                  </div>
                  {activeQuestion.linkedPapers.length > 0 && (
                    <div className="linked-chips">
                      {activeQuestion.linkedPapers.map((lp) => (
                        <span key={lp.id} className="linked-chip research-chip">
                          <button
                            type="button"
                            className="chip-jump"
                            onClick={() => {
                              setSelectedPaperId(lp.id);
                              setTab("papers");
                            }}
                          >
                            {lp.title}
                            <ArrowUpRight size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label={`解除关联论文 ${lp.title}`}
                            onClick={() => void unlinkPaperFromQuestion(activeQuestion.id, lp.id)}
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {papers.length > 0 && (
                    <div className="link-picker-row">
                      <select
                        aria-label="选择要关联的论文"
                        value={linkPaperId}
                        onChange={(e) => setLinkPaperId(e.target.value)}
                      >
                        <option value="">选择论文关联到此问题…</option>
                        {papers
                          .filter((p) => !activeQuestion.linkedPapers.some((lp) => lp.id === p.id))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="btn"
                        disabled={!linkPaperId}
                        onClick={() => void linkPaperToQuestion(activeQuestion.id)}
                      >
                        关联论文
                      </button>
                    </div>
                  )}
                </div>

                {/* Related Experiments */}
                <div className="link-picker-box">
                  <div className="kicker">关联实验（{activeQuestion.experimentCount}）</div>
                  <div className="backlinks-list">
                    {experiments
                      .filter((e) => e.questionId === activeQuestion.id)
                      .map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          className="backlink-item"
                          onClick={() => {
                            setSelectedExperimentId(e.id);
                            setTab("experiments");
                          }}
                        >
                          <span className={`state-chip state-${e.state}`}>
                            {EXP_STATE_LABEL[e.state]}
                          </span>
                          <span className="excerpt">{e.title}</span>
                          <ArrowUpRight size={14} />
                        </button>
                      ))}
                  </div>
                </div>

                {activeQuestion.homeBacklinks.length > 0 && (
                  <section className="backlinks-box" aria-label="来自首页的关联">
                    <div className="kicker">
                      <Link2 size={12} aria-hidden="true" /> 来自首页的反向关联（
                      {activeQuestion.homeBacklinks.length}）
                    </div>
                    <ul className="backlinks-list">
                      {activeQuestion.homeBacklinks.map((bl) => (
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
        )}

        {/* TAB 2: EXPERIMENTS */}
        {tab === "experiments" && (
          <section className="learning-split" aria-label="实验记录列表">
            <div className="learning-list">
              {experiments.length === 0 ? (
                <div className="panel-card empty-card">
                  <FlaskConical size={20} aria-hidden="true" />
                  <p>
                    {questions.length === 0
                      ? "请先创建一个研究问题，再为它设计并运行实验。"
                      : "还没有实验记录。创建一次计划实验，绑定数据集与模型版本。"}
                  </p>
                </div>
              ) : (
                experiments.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className={`learn-item-card research-card${activeExp?.id === e.id ? " active" : ""}`}
                    onClick={() => setSelectedExperimentId(e.id)}
                  >
                    <div className="learn-item-top">
                      <strong>{e.title}</strong>
                      <span className={`state-chip state-${e.state}`}>
                        {EXP_STATE_LABEL[e.state]}
                      </span>
                    </div>
                    <p className="learn-item-sub">问题：{e.questionTitle}</p>
                    <span className="learn-item-meta">
                      {e.datasetVersions.length} 数据集版本 · {e.modelVersions.length} 模型版本
                    </span>
                  </button>
                ))
              )}
            </div>

            {activeExp && (
              <section className="panel-card learning-detail" aria-label="实验详情">
                <div className="detail-head">
                  <div>
                    <div className="kicker" style={{ color: "var(--research)" }}>
                      EXPERIMENT · {EXP_STATE_LABEL[activeExp.state]}
                      {activeExp.state !== "planned" ? " · 输入已锁定" : ""}
                    </div>
                    <h2>{activeExp.title}</h2>
                    <p className="detail-goal">所属研究问题：{activeExp.questionTitle}</p>
                  </div>
                  <div className="room-bar-actions">
                    <button type="button" className="btn" onClick={() => void handleRerun(activeExp)}>
                      <RotateCcw size={14} />
                      重跑（新建实验）
                    </button>
                    <button
                      type="button"
                      className="btn"
                      aria-label="删除实验"
                      onClick={() =>
                        void handleDelete(
                          `/api/research/experiments/${encodeURIComponent(activeExp.id)}`,
                          "已删除实验",
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* State Transition Controls */}
                <div className="exp-controls">
                  {activeExp.state === "planned" && (
                    <>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => void startExperiment(activeExp)}
                      >
                        <Play size={14} />
                        开始运行（锁定输入）
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          setModal({ kind: "finishExperiment", exp: activeExp, targetState: "cancelled" })
                        }
                      >
                        <Ban size={14} />
                        取消实验
                      </button>
                    </>
                  )}
                  {activeExp.state === "running" && (
                    <>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() =>
                          setModal({ kind: "finishExperiment", exp: activeExp, targetState: "succeeded" })
                        }
                      >
                        <CheckCircle2 size={14} />
                        标记成功
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          setModal({ kind: "finishExperiment", exp: activeExp, targetState: "failed" })
                        }
                      >
                        <XCircle size={14} />
                        标记失败
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          setModal({ kind: "finishExperiment", exp: activeExp, targetState: "cancelled" })
                        }
                      >
                        <Ban size={14} />
                        取消实验
                      </button>
                    </>
                  )}
                </div>

                <div className="link-picker-box">
                  <div className="kicker">实验方案（PROTOCOL）</div>
                  <div className="note-body-view compact">{activeExp.protocol}</div>
                </div>

                {activeExp.parameters && (
                  <div className="link-picker-box">
                    <div className="kicker">超参数 / 配置</div>
                    <pre className="code-out">{JSON.stringify(activeExp.parameters, null, 2)}</pre>
                  </div>
                )}

                <div className="link-picker-box">
                  <div className="kicker">锁定的数据集与模型版本</div>
                  <div className="linked-chips">
                    {activeExp.datasetVersions.map((dv) => (
                      <span key={dv.id} className="linked-chip research-chip">
                        <Database size={12} aria-hidden="true" />
                        {dv.assetName} @ {dv.versionLabel}
                      </span>
                    ))}
                    {activeExp.modelVersions.map((mv) => (
                      <span key={mv.id} className="linked-chip research-chip">
                        <FlaskConical size={12} aria-hidden="true" />
                        {mv.assetName} @ {mv.versionLabel}
                      </span>
                    ))}
                    {activeExp.datasetVersions.length === 0 && activeExp.modelVersions.length === 0 && (
                      <span className="hint">未绑定数据集或模型版本</span>
                    )}
                  </div>
                </div>

                {activeExp.result && (
                  <div className="link-picker-box">
                    <div className="kicker">实验结果 / 终态记录</div>
                    <div className="note-body-view compact">{activeExp.result}</div>
                  </div>
                )}

                {activeExp.linkedProjects.length > 0 && (
                  <section className="backlinks-box" aria-label="引用此实验的项目">
                    <div className="kicker">
                      <Link2 size={12} aria-hidden="true" /> 引用此实验的项目（
                      {activeExp.linkedProjects.length}）
                    </div>
                    <ul className="backlinks-list">
                      {activeExp.linkedProjects.map((proj) => (
                        <li key={proj.id}>
                          <Link
                            href={`/projects?projectId=${encodeURIComponent(proj.id)}`}
                            className="backlink-item"
                          >
                            <span className="step-badge">项目</span>
                            <span className="excerpt">{proj.title}</span>
                            <ArrowUpRight size={14} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <AttachmentTray
                  key={activeExp.id}
                  itemId={activeExp.id}
                  title="实验附件（PDF / 图表 / 配置 / 数据样本）"
                  emptyHint="可上传实验报告 PDF、结果曲线图、Markdown、JSON、CSV（单文件 ≤ 50 MiB）。"
                  onUnauthorized={handleUnauthorized}
                  onNotice={setNotice}
                />
              </section>
            )}
          </section>
        )}

        {/* TAB 3: PAPER LIBRARY */}
        {tab === "papers" && (
          <section className="learning-split" aria-label="论文库">
            <div className="learning-list">
              {papers.length === 0 ? (
                <div className="panel-card empty-card">
                  <BookMarked size={20} aria-hidden="true" />
                  <p>论文库还是空的。点击上方「收录论文」上传 PDF 原文或录入文献，支持 DOI 自动去重与无 DOI 预印本。</p>
                </div>
              ) : (
                papers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`learn-item-card research-card${activePaper?.id === p.id ? " active" : ""}`}
                    onClick={() => setSelectedPaperId(p.id)}
                  >
                    <div className="learn-item-top">
                      <strong>{p.title}</strong>
                      {p.publishedYear && <span className="mono">{p.publishedYear}</span>}
                    </div>
                    {p.authors && <p className="learn-item-sub">{p.authors}</p>}
                    <span className="learn-item-meta">
                      {p.doi ? `DOI: ${p.doi}` : "无 DOI"} · {p.backlinks.length} 处引用
                    </span>
                  </button>
                ))
              )}
            </div>

            {activePaper && (
              <section className="panel-card learning-detail" aria-label="论文详情">
                <div className="detail-head">
                  <div>
                    <div className="kicker" style={{ color: "var(--research)" }}>
                      PAPER ARCHIVE {activePaper.publishedYear ? `· ${activePaper.publishedYear}` : ""}
                    </div>
                    <h2>{activePaper.title}</h2>
                    {activePaper.authors && <p className="detail-goal">{activePaper.authors}</p>}
                    {activePaper.doi && (
                      <p className="mono mt-2" style={{ fontSize: "12px", color: "var(--research)" }}>
                        DOI: {activePaper.doi}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn"
                    aria-label="删除论文"
                    onClick={() =>
                      void handleDelete(
                        `/api/research/papers/${encodeURIComponent(activePaper.id)}`,
                        "已删除论文",
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {activePaper.notes && <div className="note-body-view">{activePaper.notes}</div>}

                <AttachmentTray
                  key={activePaper.id}
                  itemId={activePaper.id}
                  title="论文 PDF 与附件"
                  emptyHint="可直接拖拽或上传论文 PDF 原文、补充材料、图表或阅读摘录（支持在线阅读，单文件 ≤ 50 MiB）。"
                  onUnauthorized={handleUnauthorized}
                  onNotice={setNotice}
                />

                <section className="backlinks-box" aria-label="引用此论文的记录">
                  <div className="kicker">
                    <Link2 size={12} aria-hidden="true" /> 引用此论文的笔记与研究问题（
                    {activePaper.backlinks.length}）
                  </div>
                  {activePaper.backlinks.length === 0 ? (
                    <p className="hint mt-2">
                      暂无引用。可在学习笔记或研究问题详情中关联这篇论文。
                    </p>
                  ) : (
                    <ul className="backlinks-list">
                      {activePaper.backlinks.map((bl) => (
                        <li key={`${bl.kind}-${bl.id}`}>
                          {bl.kind === "notes" ? (
                            <Link
                              href={`/learning?tab=notes&noteId=${encodeURIComponent(bl.id)}`}
                              className="backlink-item"
                            >
                              <span className="step-badge">学习笔记</span>
                              <span className="excerpt">{bl.summary}</span>
                              <ArrowUpRight size={14} />
                            </Link>
                          ) : (
                            <button
                              type="button"
                              className="backlink-item"
                              onClick={() => {
                                setSelectedQuestionId(bl.id);
                                setTab("questions");
                              }}
                            >
                              <span className="step-badge">研究问题</span>
                              <span className="excerpt">{bl.summary}</span>
                              <ArrowUpRight size={14} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </section>
            )}
          </section>
        )}

        {/* TAB 4: DATASETS & MODELS */}
        {tab === "assets" && (
          <section className="workbench-grid mt-6" aria-label="数据集与模型版本库">
            <div className="panel-card">
              <div className="detail-head">
                <div>
                  <div className="kicker" style={{ color: "var(--research)" }}>
                    DATASET REGISTRY
                  </div>
                  <h2>数据集与版本</h2>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setModal({ kind: "newDataset" })}
                >
                  <Plus size={14} />
                  登记数据集
                </button>
              </div>
              {datasets.length === 0 ? (
                <p className="muted py-6">还没有登记数据集。</p>
              ) : (
                <div className="asset-list">
                  {datasets.map((ds) => (
                    <div key={ds.id} className="asset-block">
                      <div className="asset-head">
                        <div>
                          <strong>{ds.name}</strong>
                          {ds.description && <p className="hint">{ds.description}</p>}
                        </div>
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            setModal({
                              kind: "newDatasetVersion",
                              datasetId: ds.id,
                              datasetName: ds.name,
                            })
                          }
                        >
                          <Plus size={13} />
                          发新版本
                        </button>
                      </div>
                      <div className="version-rows">
                        {ds.versions.map((v) => (
                          <div key={v.id} className="version-row">
                            <span className="mono">{v.versionLabel}</span>
                            <span className="excerpt">{v.source || v.description || "无备注"}</span>
                            {v.lockedByCount > 0 ? (
                              <span className="lock-chip">
                                <Lock size={11} /> 已锁 ({v.lockedByCount})
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label={`删除版本 ${v.versionLabel}`}
                                onClick={() =>
                                  void handleDelete(
                                    `/api/research/dataset-versions/${encodeURIComponent(v.id)}`,
                                    "已删除未使用的数据集版本",
                                  )
                                }
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="panel-card">
              <div className="detail-head">
                <div>
                  <div className="kicker" style={{ color: "var(--research)" }}>
                    MODEL REGISTRY
                  </div>
                  <h2>模型与版本</h2>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setModal({ kind: "newModel" })}
                >
                  <Plus size={14} />
                  登记模型
                </button>
              </div>
              {models.length === 0 ? (
                <p className="muted py-6">还没有登记模型。</p>
              ) : (
                <div className="asset-list">
                  {models.map((m) => (
                    <div key={m.id} className="asset-block">
                      <div className="asset-head">
                        <div>
                          <strong>{m.name}</strong>
                          {m.description && <p className="hint">{m.description}</p>}
                        </div>
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            setModal({ kind: "newModelVersion", modelId: m.id, modelName: m.name })
                          }
                        >
                          <Plus size={13} />
                          发新版本
                        </button>
                      </div>
                      <div className="version-rows">
                        {m.versions.map((v) => (
                          <div key={v.id} className="version-row">
                            <span className="mono">{v.versionLabel}</span>
                            <span className="excerpt">{v.source || v.description || "无备注"}</span>
                            {v.lockedByCount > 0 ? (
                              <span className="lock-chip">
                                <Lock size={11} /> 已锁 ({v.lockedByCount})
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label={`删除版本 ${v.versionLabel}`}
                                onClick={() =>
                                  void handleDelete(
                                    `/api/research/model-versions/${encodeURIComponent(v.id)}`,
                                    "已删除未使用的模型版本",
                                  )
                                }
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="site-footer">
          <span>EVANTHE SPACE · RESEARCH</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>论文 · 问题 · 锁定版本实验</span>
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

      {modal?.kind === "newPaper" && (
        <NewPaperModal
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onCreated={async (paper) => {
            await refresh();
            setSelectedPaperId(paper.id);
            setTab("papers");
            setNotice("已收录论文");
          }}
          onOpenExisting={(existing) => {
            setModal(null);
            setSelectedPaperId(existing.id);
            setTab("papers");
          }}
        />
      )}

      {modal?.kind === "newQuestion" && (
        <SimpleCreateModal
          title="新建研究问题"
          fields={[
            { key: "title", label: "问题标题", required: true, placeholder: "例如：V2X 协同感知在低带宽下如何保持特征对齐？" },
            { key: "description", label: "假设与背景（可选）", multiline: true },
          ]}
          endpoint="/api/research/questions"
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSuccess={async (data) => {
            const q = (data as { question?: ResearchQuestionDto }).question;
            await refresh();
            if (q) setSelectedQuestionId(q.id);
            setNotice("已创建研究问题");
          }}
        />
      )}

      {modal?.kind === "newDataset" && (
        <SimpleCreateModal
          title="登记数据集"
          fields={[
            { key: "name", label: "数据集名称", required: true, placeholder: "例如：DAIR-V2X-C" },
            { key: "description", label: "说明（可选）", multiline: true },
          ]}
          endpoint="/api/research/datasets"
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSuccess={async () => {
            await refresh();
            setNotice("已登记数据集");
          }}
        />
      )}

      {modal?.kind === "newModel" && (
        <SimpleCreateModal
          title="登记模型"
          fields={[
            { key: "name", label: "模型名称", required: true, placeholder: "例如：BEVFusion-Lite" },
            { key: "description", label: "说明（可选）", multiline: true },
          ]}
          endpoint="/api/research/models"
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSuccess={async () => {
            await refresh();
            setNotice("已登记模型");
          }}
        />
      )}

      {(modal?.kind === "newDatasetVersion" || modal?.kind === "newModelVersion") && (
        <SimpleCreateModal
          title={
            modal.kind === "newDatasetVersion"
              ? `发布数据集版本 · ${modal.datasetName}`
              : `发布模型版本 · ${modal.modelName}`
          }
          fields={[
            { key: "versionLabel", label: "版本标识", required: true, placeholder: "例如：v1.0" },
            { key: "source", label: "来源 / Git Commit（可选）", placeholder: "仅存文本引用" },
            { key: "description", label: "变更说明（可选）", multiline: true },
          ]}
          endpoint={
            modal.kind === "newDatasetVersion"
              ? `/api/research/datasets/${encodeURIComponent(modal.datasetId)}/versions`
              : `/api/research/models/${encodeURIComponent(modal.modelId)}/versions`
          }
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSuccess={async () => {
            await refresh();
            setNotice("已发布新版本");
          }}
        />
      )}

      {modal?.kind === "newExperiment" && (
        <NewExperimentModal
          questions={questions}
          defaultQuestionId={modal.defaultQuestionId ?? questions[0]?.id ?? ""}
          datasetVersions={allDatasetVersions}
          modelVersions={allModelVersions}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onCreated={async (exp) => {
            await refresh();
            setSelectedExperimentId(exp.id);
            setTab("experiments");
            setNotice("已创建计划实验");
          }}
        />
      )}

      {modal?.kind === "finishExperiment" && (
        <FinishExperimentModal
          exp={modal.exp}
          targetState={modal.targetState}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onDone={async () => {
            await refresh();
            setNotice(`实验状态已更新为「${EXP_STATE_LABEL[modal.targetState]}」`);
          }}
        />
      )}
    </div>
  );
}

function NewPaperModal({
  close,
  onUnauthorized,
  onCreated,
  onOpenExisting,
}: {
  close: () => void;
  onUnauthorized: () => void;
  onCreated: (paper: PaperDto) => Promise<void>;
  onOpenExisting: (paper: PaperDto) => void;
}) {
  const [title, setTitle] = useState("");
  const [authors, setAuthors] = useState("");
  const [publishedYear, setPublishedYear] = useState("");
  const [doi, setDoi] = useState("");
  const [notes, setNotes] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<PaperDto | null>(null);

  function addPickedFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    setPendingFiles((prev) => [...prev, ...picked]);
    if (!title.trim()) {
      const firstPdf = picked.find((f) => f.name.toLowerCase().endsWith(".pdf")) ?? picked[0];
      if (firstPdf) {
        const cleanTitle = firstPdf.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
        if (cleanTitle) setTitle(cleanTitle);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setStatusText("保存文献信息…");
    setError(null);
    setDuplicate(null);
    try {
      const res = await fetch("/api/research/papers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          authors: authors.trim() || null,
          publishedYear: publishedYear.trim() ? Number(publishedYear.trim()) : null,
          doi: doi.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        paper?: PaperDto;
        existingPaper?: PaperDto;
        error?: string;
      };
      if (!res.ok || !data.paper) {
        setError(data.error || "收录论文失败");
        if (data.existingPaper) setDuplicate(data.existingPaper);
        return;
      }

      if (pendingFiles.length > 0) {
        const failedNames: string[] = [];
        for (let i = 0; i < pendingFiles.length; i++) {
          const f = pendingFiles[i];
          setStatusText(`校验上传 PDF/附件 ${i + 1}/${pendingFiles.length}…`);
          const form = new FormData();
          form.set("itemId", data.paper.id);
          form.set("file", f);
          const up = await fetch("/api/files", { method: "POST", body: form });
          if (up.status === 401) {
            onUnauthorized();
            return;
          }
          if (!up.ok) {
            const upData = (await up.json().catch(() => ({}))) as { error?: string };
            failedNames.push(`${f.name}(${upData.error || "失败"})`);
          }
        }
        if (failedNames.length > 0) {
          await onCreated(data.paper);
          setError(`论文已收录，但部分附件未上传：${failedNames.join("、")}`);
          return;
        }
      }

      await onCreated(data.paper);
      close();
    } finally {
      setBusy(false);
      setStatusText(null);
    }
  }

  return (
    <Modal title="收录论文" close={close} dirty={!!title || pendingFiles.length > 0}>
      <form className="settings-form" onSubmit={handleSubmit}>
        <div className="settings-field">
          <span>论文 PDF / 附件（可选，选 PDF 自动预填标题）</span>
          <label className="upload-dropzone">
            <Upload size={15} aria-hidden="true" />
            <span>选择或拖拽 PDF、图片、Markdown、JSON（单文件 ≤ 50 MiB）</span>
            <input
              type="file"
              multiple
              accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,image/avif,.md,.txt,.json,.csv"
              aria-label="选择论文 PDF 或附件"
              style={{ display: "none" }}
              onChange={(e) => {
                addPickedFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {pendingFiles.length > 0 && (
            <ul className="pending-file-list">
              {pendingFiles.map((f, idx) => (
                <li key={`${f.name}-${idx}`}>
                  <span className="excerpt">{f.name}</span>
                  <span className="mono">{formatBytes(f.size)}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`取消待上传 ${f.name}`}
                    onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className="settings-field">
          <span>论文标题</span>
          <input
            type="text"
            aria-label="论文标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label className="settings-field">
          <span>作者（可选）</span>
          <input type="text" aria-label="作者" value={authors} onChange={(e) => setAuthors(e.target.value)} />
        </label>
        <label className="settings-field">
          <span>发表年份（可选）</span>
          <input
            type="number"
            aria-label="发表年份"
            value={publishedYear}
            onChange={(e) => setPublishedYear(e.target.value)}
          />
        </label>
        <label className="settings-field">
          <span>DOI（可选，自动规范化去重）</span>
          <input
            type="text"
            aria-label="DOI"
            placeholder="例如：10.1000/xyz123 或留空"
            value={doi}
            onChange={(e) => setDoi(e.target.value)}
          />
        </label>
        <label className="settings-field">
          <span>阅读笔记（可选）</span>
          <textarea aria-label="阅读笔记" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {duplicate && (
          <div className="conflict-box">
            <div className="kicker">检测到重复 DOI</div>
            <p className="conflict-latest">已收录文献：{duplicate.title}</p>
            <div className="conflict-actions">
              <button type="button" className="primary" onClick={() => onOpenExisting(duplicate)}>
                打开已有文献
              </button>
            </div>
          </div>
        )}
        <div className="settings-actions">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !title.trim()}>
            {statusText ?? (busy ? "保存中…" : "收录论文")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SimpleCreateModal({
  title,
  fields,
  endpoint,
  close,
  onUnauthorized,
  onSuccess,
}: {
  title: string;
  fields: Array<{ key: string; label: string; required?: boolean; multiline?: boolean; placeholder?: string }>;
  endpoint: string;
  close: () => void;
  onUnauthorized: () => void;
  onSuccess: (data: unknown) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string | null> = {};
      for (const f of fields) {
        const v = (values[f.key] ?? "").trim();
        payload[f.key] = v || null;
      }
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "保存失败");
        return;
      }
      await onSuccess(data);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} close={close}>
      <form className="settings-form" onSubmit={handleSubmit}>
        {fields.map((f) => {
          const inputId = `quick-field-${f.key}`;
          return (
            <div key={f.key} className="settings-field">
              <label htmlFor={inputId}>{f.label}</label>
              {f.multiline ? (
                <textarea
                  id={inputId}
                  aria-label={f.label}
                  rows={4}
                  placeholder={f.placeholder}
                  value={values[f.key] ?? ""}
                  required={f.required}
                  onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                />
              ) : (
                <input
                  id={inputId}
                  type="text"
                  aria-label={f.label}
                  placeholder={f.placeholder}
                  value={values[f.key] ?? ""}
                  required={f.required}
                  onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                />
              )}
            </div>
          );
        })}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="settings-actions">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "保存中…" : "确认保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function NewExperimentModal({
  questions,
  defaultQuestionId,
  datasetVersions,
  modelVersions,
  close,
  onUnauthorized,
  onCreated,
}: {
  questions: ResearchQuestionDto[];
  defaultQuestionId: string;
  datasetVersions: Array<{ id: string; datasetName: string; versionLabel: string }>;
  modelVersions: Array<{ id: string; modelName: string; versionLabel: string }>;
  close: () => void;
  onUnauthorized: () => void;
  onCreated: (exp: ExperimentDto) => Promise<void>;
}) {
  const [questionId, setQuestionId] = useState(defaultQuestionId);
  const [title, setTitle] = useState("");
  const [protocol, setProtocol] = useState("");
  const [paramsText, setParamsText] = useState('{"lr": 0.0003, "epochs": 20}');
  const [selectedDs, setSelectedDs] = useState<string[]>([]);
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleId(list: string[], id: string, setter: (v: string[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !protocol.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/research/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId,
          title: title.trim(),
          protocol: protocol.trim(),
          parameters: paramsText.trim() || null,
          datasetVersionIds: selectedDs,
          modelVersionIds: selectedModels,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { experiment?: ExperimentDto; error?: string };
      if (!res.ok || !data.experiment) {
        setError(data.error || "创建实验失败");
        return;
      }
      await onCreated(data.experiment);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="新建实验（计划中）" close={close} dirty={!!title || !!protocol}>
      <form className="settings-form" onSubmit={handleSubmit}>
        <label className="settings-field">
          <span>所属研究问题</span>
          <select aria-label="所属研究问题" value={questionId} onChange={(e) => setQuestionId(e.target.value)}>
            {questions.map((q) => (
              <option key={q.id} value={q.id}>
                {q.title}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-field">
          <span>实验名称</span>
          <input
            type="text"
            aria-label="实验名称"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label className="settings-field">
          <span>实验方案（Protocol）</span>
          <textarea
            aria-label="实验方案"
            rows={4}
            value={protocol}
            onChange={(e) => setProtocol(e.target.value)}
            required
          />
        </label>
        <label className="settings-field">
          <span>参数 JSON（可选）</span>
          <textarea
            aria-label="参数 JSON"
            rows={2}
            value={paramsText}
            onChange={(e) => setParamsText(e.target.value)}
          />
        </label>
        {datasetVersions.length > 0 && (
          <div className="settings-field">
            <span>绑定数据集版本（运行后锁定）</span>
            <div className="check-pills">
              {datasetVersions.map((v) => (
                <label key={v.id} className="check-pill">
                  <input
                    type="checkbox"
                    checked={selectedDs.includes(v.id)}
                    onChange={() => toggleId(selectedDs, v.id, setSelectedDs)}
                  />
                  <span>
                    {v.datasetName} @ {v.versionLabel}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        {modelVersions.length > 0 && (
          <div className="settings-field">
            <span>绑定模型版本（运行后锁定）</span>
            <div className="check-pills">
              {modelVersions.map((v) => (
                <label key={v.id} className="check-pill">
                  <input
                    type="checkbox"
                    checked={selectedModels.includes(v.id)}
                    onChange={() => toggleId(selectedModels, v.id, setSelectedModels)}
                  />
                  <span>
                    {v.modelName} @ {v.versionLabel}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="settings-actions">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !title.trim() || !protocol.trim()}>
            {busy ? "创建中…" : "创建实验"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FinishExperimentModal({
  exp,
  targetState,
  close,
  onUnauthorized,
  onDone,
}: {
  exp: ExperimentDto;
  targetState: "succeeded" | "failed" | "cancelled";
  close: () => void;
  onUnauthorized: () => void;
  onDone: () => Promise<void>;
}) {
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/research/experiments/${encodeURIComponent(exp.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: targetState,
          result: result.trim() || null,
          expectedUpdatedAt: exp.updatedAt,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "更新实验状态失败");
        return;
      }
      await onDone();
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`结束实验 · ${EXP_STATE_LABEL[targetState]}`} close={close}>
      <form className="settings-form" onSubmit={handleSubmit}>
        <label className="settings-field">
          <span>{targetState === "succeeded" ? "实验结果与指标摘要" : "失败 / 取消原因"}</span>
          <textarea
            aria-label="实验结果或原因"
            rows={4}
            value={result}
            placeholder="记录关键指标、现象或排查结论…"
            onChange={(e) => setResult(e.target.value)}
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
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "提交中…" : "确认更新状态"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
