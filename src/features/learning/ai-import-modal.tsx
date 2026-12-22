"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileJson,
  ShieldCheck,
  SkipForward,
} from "lucide-react";
import { type FormEvent, useCallback, useMemo, useState } from "react";
import type {
  ImportOperationKind,
  ImportOperationStatus,
  ImportPlanItem,
  LearningImportCommitResultDto,
  LearningImportPreviewDto,
} from "@/features/learning/server/import-service";
import { Modal } from "@/shared/ui/modal";

const KIND_LABELS: Record<ImportOperationKind, string> = {
  create_path: "学习路线",
  reuse_path: "已有路线",
  create_step: "学习节点",
  complete_step: "节点进度",
  create_log: "学习日志",
  create_note: "知识笔记",
  create_focus: "首页关注",
};

const STATUS_META: Record<
  ImportOperationStatus,
  { label: string; tone: "create" | "reuse" | "status" | "skip" | "blocked" }
> = {
  create: { label: "新建", tone: "create" },
  reuse: { label: "复用原件", tone: "reuse" },
  update_status: { label: "状态变更 · 需确认", tone: "status" },
  duplicate_skip: { label: "重复跳过", tone: "skip" },
  conflict_blocked: { label: "已保护拦截", tone: "blocked" },
};

function buildExampleTemplate(today: string): string {
  return JSON.stringify(
    {
      schemaVersion: "evanthe.learning.sync.v1",
      date: today,
      summary: "完成核心概念梳理，安排明日实践计划",
      paths: [
        {
          title: "毕设核心技术栈",
          goal: "系统掌握核心原理并完成原型验证",
          steps: [
            { title: "整理基础概念与关键论文结论", suggestedDone: true },
            { title: "搭建最小可复现实验脚本", suggestedDone: false },
          ],
        },
      ],
      logs: [
        {
          date: today,
          pathTitle: "毕设核心技术栈",
          stepTitle: "整理基础概念与关键论文结论",
          body: "完成了核心公式推导，理清了下一步实验输入边界。",
        },
      ],
      notes: [
        {
          title: "核心实验边界备忘",
          pathTitle: "毕设核心技术栈",
          stepTitle: "整理基础概念与关键论文结论",
          body: "记录关键超参数、数据预处理假设与常见误区。",
        },
      ],
      dailyFocus: [
        {
          date: today,
          title: "推进最小实验脚本并核对输出",
        },
      ],
    },
    null,
    2,
  );
}

export function AiImportModal({
  today,
  close,
  onUnauthorized,
  onCommitted,
}: {
  today: string;
  close: () => void;
  onUnauthorized: () => void;
  onCommitted: (result: LearningImportCommitResultDto) => Promise<void>;
}) {
  const [rawInput, setRawInput] = useState("");
  const [preview, setPreview] = useState<LearningImportPreviewDto | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [promptText, setPromptText] = useState<string | null>(null);
  const [showPromptBox, setShowPromptBox] = useState(false);

  const applyPreview = useCallback((nextPreview: LearningImportPreviewDto) => {
    setPreview(nextPreview);
    const defaults = new Set<string>();
    for (const op of nextPreview.operations) {
      if (op.selectable && op.defaultSelected) {
        defaults.add(op.opId);
      }
    }
    setSelectedIds(defaults);
  }, []);

  const dependentsByOpId = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!preview) return map;
    for (const op of preview.operations) {
      if (!op.dependsOnOpId) continue;
      const list = map.get(op.dependsOnOpId) ?? [];
      list.push(op.opId);
      map.set(op.dependsOnOpId, list);
    }
    return map;
  }, [preview]);

  function toggleOperation(op: ImportPlanItem) {
    if (!op.selectable) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(op.opId)) {
        // Cascade uncheck any downstream operations depending on this one
        const queue = [op.opId];
        while (queue.length > 0) {
          const current = queue.shift();
          if (!current) continue;
          next.delete(current);
          const children = dependentsByOpId.get(current) ?? [];
          for (const child of children) {
            queue.push(child);
          }
        }
      } else {
        // Also ensure parent dependency is checked if selectable
        let cursor: ImportPlanItem | undefined = op;
        while (cursor) {
          if (cursor.selectable) next.add(cursor.opId);
          const parentId: string | null = cursor.dependsOnOpId;
          cursor = parentId
            ? preview?.operations.find((candidate) => candidate.opId === parentId)
            : undefined;
        }
      }
      return next;
    });
  }

  async function handleFetchAndCopyPrompt() {
    if (promptLoading) return;
    setPromptLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/learning/import/context");
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        promptText?: string;
        error?: string;
      };
      if (!res.ok || !data.promptText) {
        setError(data.error || "获取 ChatGPT 协作提示词失败");
        return;
      }
      setPromptText(data.promptText);
      let copied = false;
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(data.promptText);
          copied = true;
        } catch {
          copied = false;
        }
      }
      setPromptCopied(copied);
      if (!copied) {
        setShowPromptBox(true);
      } else {
        window.setTimeout(() => setPromptCopied(false), 2600);
      }
    } finally {
      setPromptLoading(false);
    }
  }

  async function handlePreview(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setIssues([]);
    try {
      const res = await fetch("/api/learning/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawInput }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        preview?: LearningImportPreviewDto;
        error?: string;
        issues?: string[];
      };
      if (!res.ok || !data.preview) {
        setError(data.error || "校验失败，请检查 JSON 内容");
        setIssues(Array.isArray(data.issues) ? data.issues : []);
        return;
      }
      applyPreview(data.preview);
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    if (!preview || selectedIds.size === 0 || busy) return;
    setBusy(true);
    setError(null);
    setIssues([]);
    try {
      const res = await fetch("/api/learning/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawInput,
          selectedOpIds: Array.from(selectedIds),
          expectedPlanHash: preview.planHash,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        result?: LearningImportCommitResultDto;
        error?: string;
        issues?: string[];
        latestPreview?: LearningImportPreviewDto;
      };
      if (res.status === 409 && data.latestPreview) {
        applyPreview(data.latestPreview);
        setError(data.error || "数据在预览后已变化，已为你刷新最新 Diff，请重新确认");
        return;
      }
      if (!res.ok || !data.result) {
        setError(data.error || "写入失败，请重试");
        setIssues(Array.isArray(data.issues) ? data.issues : []);
        return;
      }
      await onCommitted(data.result);
      close();
    } finally {
      setBusy(false);
    }
  }

  const selectableCount = preview
    ? preview.operations.filter((o) => o.selectable).length
    : 0;

  return (
    <Modal
      title={preview ? "AI 结构化学习导入 · Diff 确认" : "AI 结构化学习导入"}
      wide
      dirty={rawInput.trim().length > 0 || preview !== null}
      close={close}
    >
      <div className="ai-import-shell">
        <div className="ai-import-guard">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>
            安全边界：仅作用于 Learning 与 Home 每日关注 · 永久禁止 Journal · 绝不静默覆盖已有记录 · 节点完成状态默认不勾选
          </span>
        </div>

        {!preview ? (
          <form className="settings-form" onSubmit={(e) => void handlePreview(e)}>
            <div className="ai-import-toolbar">
              <button
                type="button"
                className="btn"
                disabled={promptLoading}
                onClick={() => void handleFetchAndCopyPrompt()}
              >
                {promptCopied ? <Check size={14} /> : <ClipboardCopy size={14} />}
                {promptLoading
                  ? "生成中…"
                  : promptCopied
                    ? "已复制 ChatGPT 提示词"
                    : "复制 ChatGPT 提示词（含路线上下文）"}
              </button>
              {promptText && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setShowPromptBox((v) => !v)}
                >
                  {showPromptBox ? "收起提示词" : "查看提示词"}
                </button>
              )}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setRawInput(buildExampleTemplate(today));
                  setError(null);
                  setIssues([]);
                }}
              >
                <FileJson size={14} />
                填入示例 JSON
              </button>
            </div>

            {showPromptBox && promptText && (
              <label className="settings-field">
                <span>ChatGPT Plus 协作提示词（仅含路线标题与槽位，零隐私）</span>
                <textarea
                  aria-label="ChatGPT 协作提示词"
                  className="ai-import-mono"
                  rows={7}
                  readOnly
                  value={promptText}
                />
              </label>
            )}

            <label className="settings-field">
              <span>粘贴 ChatGPT 输出的 JSON（自动兼容 ```json 代码块）</span>
              <textarea
                aria-label="结构化学习 JSON"
                className="ai-import-mono"
                rows={11}
                value={rawInput}
                placeholder='{"schemaVersion": "evanthe.learning.sync.v1", "date": "2026-12-22", ...}'
                onChange={(e) => setRawInput(e.target.value)}
              />
            </label>

            {error && (
              <div role="alert" className="ai-import-error-box">
                <p className="error">{error}</p>
                {issues.length > 1 && (
                  <ul className="ai-import-issues">
                    {issues.slice(0, 6).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="settings-actions">
              <button type="button" className="link-btn" onClick={close}>
                取消
              </button>
              <button type="submit" className="primary" disabled={busy || !rawInput.trim()}>
                {busy ? "校验中…" : "校验并生成 Diff 预览"}
              </button>
            </div>
          </form>
        ) : (
          <div className="ai-import-preview" data-testid="ai-import-diff-preview">
            <div className="ai-import-summary-head">
              <div>
                <div className="kicker">
                  基准日期 {preview.date} · 契约 {preview.schemaVersion}
                </div>
                {preview.summary && <p className="ai-import-summary-text">{preview.summary}</p>}
              </div>
              <div className="ai-import-counters">
                <span className="ai-count-pill tone-create">可新建 {preview.counts.creatable}</span>
                <span className="ai-count-pill tone-status">
                  待确认完成 {preview.counts.statusUpdates}
                </span>
                <span className="ai-count-pill tone-skip">
                  跳过重复 {preview.counts.skippedDuplicates}
                </span>
                <span className="ai-count-pill tone-blocked">
                  保护拦截 {preview.counts.blockedConflicts}
                </span>
              </div>
            </div>

            {error && (
              <div role="alert" className="ai-import-error-box">
                <p className="error">{error}</p>
              </div>
            )}

            <ul className="ai-diff-list">
              {preview.operations.map((op) => {
                const statusInfo = STATUS_META[op.status];
                const checked = selectedIds.has(op.opId);
                const parentUnchecked =
                  op.dependsOnOpId !== null && !selectedIds.has(op.dependsOnOpId);
                const checkboxDisabled = !op.selectable || parentUnchecked;

                return (
                  <li
                    key={op.opId}
                    className={`ai-diff-item tone-${statusInfo.tone} ${checked ? "is-selected" : ""}`}
                    data-testid={`ai-diff-op-${op.opId}`}
                  >
                    <label className="ai-diff-row">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={checkboxDisabled}
                        aria-label={`选择 ${KIND_LABELS[op.kind]} ${op.title}`}
                        onChange={() => toggleOperation(op)}
                      />
                      <div className="ai-diff-body">
                        <div className="ai-diff-top">
                          <span className={`ai-status-tag tone-${statusInfo.tone}`}>
                            {op.status === "create" && <CheckCircle2 size={12} aria-hidden="true" />}
                            {op.status === "duplicate_skip" && (
                              <SkipForward size={12} aria-hidden="true" />
                            )}
                            {(op.status === "conflict_blocked" ||
                              op.status === "update_status") && (
                              <AlertTriangle size={12} aria-hidden="true" />
                            )}
                            {statusInfo.label}
                          </span>
                          <span className="ai-kind-tag">
                            {op.module === "home" ? "Home" : "Learning"} · {KIND_LABELS[op.kind]}
                          </span>
                          <strong className="ai-diff-title">{op.title}</strong>
                        </div>

                        {op.subtitle && <div className="ai-diff-sub">{op.subtitle}</div>}

                        {(op.before || op.after) && (
                          <div className="ai-diff-grid">
                            {op.before && (
                              <div className="ai-diff-cell is-before">
                                <span className="ai-diff-label">当前状态</span>
                                <span>{op.before}</span>
                              </div>
                            )}
                            {op.after && (
                              <div className="ai-diff-cell is-after">
                                <span className="ai-diff-label">导入内容</span>
                                <span>{op.after}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {op.reason && <p className="ai-diff-note">{op.reason}</p>}
                        {op.warnings.map((w) => (
                          <p key={w} className="ai-diff-warn">
                            {w}
                          </p>
                        ))}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>

            <div className="settings-actions">
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  setError(null);
                  setIssues([]);
                }}
              >
                <ArrowLeft size={14} />
                返回修改 JSON
              </button>
              <button type="button" className="link-btn" disabled={busy} onClick={close}>
                取消
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || selectedIds.size === 0}
                onClick={() => void handleCommit()}
              >
                {busy
                  ? "写入中…"
                  : selectableCount === 0
                    ? "无可写入项"
                    : `确认写入所选（${selectedIds.size} 项）`}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
