"use client";

import { Archive, ArchiveRestore, ArrowRight, ArrowUpRight, Compass, Link2, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type {
  CaptureDto,
  FocusDto,
  HomeSearchMatch,
  HydratedLinkTarget,
  TimelineEventDto,
} from "@/features/home/server/types";
import type { NoteDto } from "@/features/learning/server/types";
import type { ItemKind } from "@/server/db/schema";
import { Modal } from "@/shared/ui/modal";
import {
  dayLabel,
  formatInZone,
  hasFocusSpace,
  type Space,
  timelineActionColor,
  timelineActionLabel,
} from "./preview";

const COMMON_TIMEZONES = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Zurich",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
] as const;

export type Panel =
  | { kind: "timeline" }
  | { kind: "search" }
  | { kind: "inbox" }
  | { kind: "scene" }
  | { kind: "settings" }
  | { kind: "space"; space: Space }
  | { kind: "newFocus"; day: string; source?: string; keepDraft?: boolean }
  | { kind: "editFocus"; item: FocusDto }
  | { kind: "editCapture"; capture: CaptureDto };

export function ActivityList({
  events,
  timeZone,
  onSelectEvent,
  limit,
  emptyText = "还没有动态",
}: {
  events: TimelineEventDto[];
  timeZone: string;
  onSelectEvent: (event: TimelineEventDto) => void;
  limit?: number;
  emptyText?: string;
}) {
  if (!events.length) {
    return (
      <div className="empty">
        <Compass size={15} aria-hidden="true" />
        <p>{emptyText}</p>
      </div>
    );
  }
  const rows = limit ? events.slice(0, limit) : events;
  return (
    <ul className="tl">
      {rows.map((event) => {
        const when = formatInZone(event.occurredAt, timeZone);
        return (
          <li
            key={event.id}
            style={{ "--c": timelineActionColor(event.kind, event.action) } as React.CSSProperties}
          >
            <span className="dot" aria-hidden="true" />
            <button type="button" className="entry" onClick={() => onSelectEvent(event)}>
              <span className="when">
                {when.shortDate} {when.time}
              </span>
              <span className="excerpt">{event.summary}</span>
              <span className="tag">{timelineActionLabel(event.kind, event.action)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface OverlayProps {
  panel: Panel;
  open: (panel: Panel) => void;
  close: () => void;
  timeZone: string;
  today: string;
  time: string;
  focusItems: FocusDto[];
  activeCaptures: CaptureDto[];
  archivedCaptures: CaptureDto[];
  clockOptions: React.ReactNode;
  onUnauthorized: () => void;
  onOpenSource: (kind: ItemKind, id: string, meta?: { pathId?: string; projectId?: string }) => Promise<void>;
  onCreateFocus: (args: {
    title: string;
    localDate: string;
    keepDraft?: boolean;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUpdateFocus: (args: {
    id: string;
    title: string;
    localDate: string;
    expectedUpdatedAt: string;
  }) => Promise<{ ok: true; item: FocusDto } | { ok: false; error: string; latest?: FocusDto }>;
  onDeleteFocus: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUpdateCapture: (args: {
    id: string;
    body?: string;
    archived?: boolean;
    expectedUpdatedAt: string;
  }) => Promise<
    { ok: true; capture: CaptureDto } | { ok: false; error: string; latest?: CaptureDto }
  >;
  onDeleteCapture: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onSaveTimeZone: (tz: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onChangePassword: (args: {
    currentPassphrase: string;
    newPassphrase: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onLogout: () => Promise<void>;
}

export function Overlay(props: OverlayProps) {
  const { panel, close } = props;

  if (panel.kind === "space") {
    const { space } = panel;
    return (
      <Modal title={space.name} close={close}>
        <div className="scope" data-space={space.key}>
          <div className="scope-head">
            <strong>{space.title}</strong>
            <span className="phase-pill">{space.phase}</span>
          </div>
          <p>{space.scope}</p>
        </div>
        <p className="hint mt-5">{space.phase} 规划中，此入口展示设计范围与数据边界。</p>
      </Modal>
    );
  }

  if (panel.kind === "scene") {
    return (
      <Modal title="风景时钟" close={close}>
        <div className="scene">
          <div className="scene-core">
            <time dateTime={props.time}>
              {(props.time || "--:--").slice(0, 2)}
              <span>:</span>
              {(props.time || "--:--").slice(-2)}
            </time>
            <p>{props.today ? dayLabel(props.today) : ""}</p>
          </div>
          {props.clockOptions}
        </div>
      </Modal>
    );
  }

  if (panel.kind === "settings") {
    return (
      <SettingsModal
        timeZone={props.timeZone}
        close={close}
        onSaveTimeZone={props.onSaveTimeZone}
        onChangePassword={props.onChangePassword}
        onLogout={props.onLogout}
      />
    );
  }

  if (panel.kind === "inbox") {
    return (
      <InboxModal
        close={close}
        timeZone={props.timeZone}
        activeCaptures={props.activeCaptures}
        archivedCaptures={props.archivedCaptures}
        onEdit={(capture) => props.open({ kind: "editCapture", capture })}
        onToggleArchive={async (capture, archived) => {
          await props.onUpdateCapture({
            id: capture.id,
            archived,
            expectedUpdatedAt: capture.updatedAt,
          });
        }}
      />
    );
  }

  if (panel.kind === "search") {
    return (
      <SearchModal
        close={close}
        onUnauthorized={props.onUnauthorized}
        onOpenSource={props.onOpenSource}
      />
    );
  }

  if (panel.kind === "timeline") {
    return (
      <TimelineModal
        close={close}
        timeZone={props.timeZone}
        onUnauthorized={props.onUnauthorized}
        onOpenSource={props.onOpenSource}
      />
    );
  }

  if (panel.kind === "newFocus") {
    return (
      <NewFocusModal
        close={close}
        initialDay={panel.day}
        source={panel.source}
        keepDraft={panel.keepDraft}
        focusItems={props.focusItems}
        onCreateFocus={props.onCreateFocus}
      />
    );
  }

  if (panel.kind === "editFocus") {
    return (
      <EditFocusModal
        close={close}
        item={panel.item}
        focusItems={props.focusItems}
        onUnauthorized={props.onUnauthorized}
        onUpdateFocus={props.onUpdateFocus}
        onDeleteFocus={props.onDeleteFocus}
      />
    );
  }

  return (
    <EditCaptureModal
      close={close}
      capture={panel.capture}
      today={props.today}
      onUnauthorized={props.onUnauthorized}
      onUpdateCapture={props.onUpdateCapture}
      onDeleteCapture={props.onDeleteCapture}
      onPin={(text) => props.open({ kind: "newFocus", day: props.today, source: text })}
    />
  );
}

function SettingsModal({
  timeZone,
  close,
  onSaveTimeZone,
  onChangePassword,
  onLogout,
}: {
  timeZone: string;
  close: () => void;
  onSaveTimeZone: (tz: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onChangePassword: (args: {
    currentPassphrase: string;
    newPassphrase: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onLogout: () => Promise<void>;
}) {
  const [tzInput, setTzInput] = useState(timeZone);
  const [savingTz, setSavingTz] = useState(false);
  const [tzError, setTzError] = useState<string | null>(null);
  const [currentPassphrase, setCurrentPassphrase] = useState("");
  const [newPassphrase, setNewPassphrase] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  async function submitTz(e: FormEvent) {
    e.preventDefault();
    setSavingTz(true);
    setTzError(null);
    try {
      const res = await onSaveTimeZone(tzInput.trim());
      if (!res.ok) setTzError(res.error);
    } finally {
      setSavingTz(false);
    }
  }

  async function submitPw(e: FormEvent) {
    e.preventDefault();
    setSavingPw(true);
    setPwError(null);
    try {
      const res = await onChangePassword({ currentPassphrase, newPassphrase });
      if (!res.ok) setPwError(res.error);
    } finally {
      setSavingPw(false);
    }
  }

  return (
    <Modal title="所有者设置" close={close}>
      <form className="settings-form" onSubmit={submitTz}>
        <label className="settings-field">
          <span>显示时区（IANA）</span>
          <input
            type="text"
            list="common-timezones"
            aria-label="显示时区"
            value={tzInput}
            onChange={(e) => setTzInput(e.target.value)}
            required
          />
          <datalist id="common-timezones">
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </label>
        {tzError && (
          <p role="alert" className="error">
            {tzError}
          </p>
        )}
        <div className="settings-actions">
          <button type="submit" className="primary" disabled={savingTz}>
            {savingTz ? "保存中…" : "保存时区"}
          </button>
        </div>
      </form>

      <hr className="settings-sep" />

      <form className="settings-form" onSubmit={submitPw}>
        <div className="kicker">修改所有者口令（修改后将撤销全部会话）</div>
        <label className="settings-field">
          <span>当前口令</span>
          <input
            type="password"
            aria-label="当前口令"
            autoComplete="current-password"
            value={currentPassphrase}
            onChange={(e) => setCurrentPassphrase(e.target.value)}
            required
          />
        </label>
        <label className="settings-field">
          <span>新口令（至少 10 位）</span>
          <input
            type="password"
            aria-label="新口令"
            autoComplete="new-password"
            value={newPassphrase}
            onChange={(e) => setNewPassphrase(e.target.value)}
            required
          />
        </label>
        {pwError && (
          <p role="alert" className="error">
            {pwError}
          </p>
        )}
        <div className="settings-actions">
          <button type="button" className="delete" onClick={() => void onLogout()}>
            退出当前会话
          </button>
          <button
            type="submit"
            className="primary"
            disabled={savingPw || !currentPassphrase || !newPassphrase}
          >
            {savingPw ? "提交中…" : "更新口令"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InboxModal({
  close,
  timeZone,
  activeCaptures,
  archivedCaptures,
  onEdit,
  onToggleArchive,
}: {
  close: () => void;
  timeZone: string;
  activeCaptures: CaptureDto[];
  archivedCaptures: CaptureDto[];
  onEdit: (capture: CaptureDto) => void;
  onToggleArchive: (capture: CaptureDto, archived: boolean) => Promise<void>;
}) {
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [busyId, setBusyId] = useState<string | null>(null);
  const items = tab === "active" ? activeCaptures : archivedCaptures;

  return (
    <Modal title="收件箱" close={close}>
      <div className="seg-tabs" role="tablist" aria-label="收件箱分类">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "active"}
          onClick={() => setTab("active")}
        >
          进行中 ({activeCaptures.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "archived"}
          onClick={() => setTab("archived")}
        >
          已归档 ({archivedCaptures.length})
        </button>
      </div>

      <div className="dialog-list">
        {items.map((cap) => {
          const when = formatInZone(cap.createdAt, timeZone);
          return (
            <div key={cap.id} className="inbox-row">
              <button
                type="button"
                className="entry"
                style={{ "--c": "var(--journal)" } as React.CSSProperties}
                onClick={() => onEdit(cap)}
              >
                <span className="tag">{cap.archivedAt ? "已归档" : "速记"}</span>
                <span className="excerpt">{cap.body}</span>
                <span className="when">{when.shortDate}</span>
                <ArrowRight size={14} className="entry-arrow" />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={busyId === cap.id}
                aria-label={cap.archivedAt ? "恢复记录" : "归档记录"}
                title={cap.archivedAt ? "恢复到收件箱" : "归档"}
                onClick={async () => {
                  setBusyId(cap.id);
                  try {
                    await onToggleArchive(cap, !cap.archivedAt);
                  } finally {
                    setBusyId(null);
                  }
                }}
              >
                {cap.archivedAt ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              </button>
            </div>
          );
        })}
      </div>

      {!items.length && (
        <p className="muted py-6">
          {tab === "active" ? "收件箱里还没有未归档记录" : "还没有已归档记录"}
        </p>
      )}
    </Modal>
  );
}

function SearchModal({
  close,
  onUnauthorized,
  onOpenSource,
}: {
  close: () => void;
  onUnauthorized: () => void;
  onOpenSource: (kind: ItemKind, id: string, meta?: { pathId?: string; projectId?: string }) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<HomeSearchMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runSearch = useCallback(
    async (q: string, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/home/search?q=${encodeURIComponent(q)}`, { signal });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          matches?: HomeSearchMatch[];
          error?: string;
        };
        if (!res.ok || !data.matches) {
          setError(data.error || "搜索请求失败");
          return;
        }
        setMatches(data.matches);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setError("网络异常，无法加载搜索结果");
        }
      } finally {
        setLoading(false);
      }
    },
    [onUnauthorized],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void runSearch(query, controller.signal);
    }, 120);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, runSearch]);

  return (
    <Modal title="搜索记录" close={close}>
      <input
        aria-label="搜索记录"
        value={query}
        type="search"
        placeholder="搜索关注、速记、学习、科研论文/问题/实验与项目…"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="mb-3"
        onChange={(e) => setQuery(e.target.value)}
      />

      {error && (
        <div role="alert" className="state-banner mb-3">
          <span>{error}</span>
          <button type="button" className="link-btn" onClick={() => void runSearch(query)}>
            <RefreshCw size={13} />
            重试
          </button>
        </div>
      )}

      {loading && <p className="hint py-2">检索中…</p>}

      {!error && (
        <div className="dialog-list">
          {matches.map((m) => (
            <button
              type="button"
              key={`${m.kind}-${m.id}`}
              className="entry"
              style={
                {
                  "--c":
                    m.kind === "focus_items"
                      ? "var(--home)"
                      : m.kind === "captures"
                        ? "var(--journal)"
                        : m.kind === "papers" ||
                            m.kind === "research_questions" ||
                            m.kind === "experiments"
                          ? "var(--research)"
                          : m.kind === "projects"
                            ? "var(--projects)"
                            : "var(--learning)",
                } as React.CSSProperties
              }
              onClick={() => void onOpenSource(m.kind, m.id)}
            >
              <span className="tag">
                {m.kind === "focus_items"
                  ? m.completed
                    ? "已完成"
                    : "关注"
                  : m.kind === "captures"
                    ? m.archived
                      ? "已归档"
                      : "速记"
                    : m.kind === "learning_paths"
                      ? "路线"
                      : m.kind === "learning_logs"
                        ? "日志"
                        : m.kind === "notes"
                          ? "笔记"
                          : m.kind === "papers"
                            ? "论文"
                            : m.kind === "research_questions"
                              ? "问题"
                              : m.kind === "experiments"
                                ? "实验"
                                : "项目"}
              </span>
              <span className="excerpt">{m.text}</span>
              <span className="when">{m.localDate.slice(5)}</span>
              <ArrowRight size={14} className="entry-arrow" />
            </button>
          ))}
        </div>
      )}

      {!loading && !error && !matches.length && (
        <p className="muted py-6">{query.trim() ? "没有匹配内容" : "还没有已保存的记录"}</p>
      )}
    </Modal>
  );
}

function TimelineModal({
  close,
  timeZone,
  onUnauthorized,
  onOpenSource,
}: {
  close: () => void;
  timeZone: string;
  onUnauthorized: () => void;
  onOpenSource: (kind: ItemKind, id: string, meta?: { pathId?: string; projectId?: string }) => Promise<void>;
}) {
  const [scopeFilter, setScopeFilter] = useState<
    "" | "focus_items" | "captures" | "learning" | "research" | "projects"
  >("");
  const [dateFilter, setDateFilter] = useState("");
  const [events, setEvents] = useState<TimelineEventDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (cursor?: string) => {
      if (cursor) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ limit: "15" });
        if (scopeFilter === "learning" || scopeFilter === "research" || scopeFilter === "projects") {
          params.set("module", scopeFilter);
        } else if (scopeFilter) {
          params.set("kind", scopeFilter);
        }
        if (dateFilter) params.set("date", dateFilter);
        if (cursor) params.set("cursor", cursor);
        const res = await fetch(`/api/timeline?${params.toString()}`);
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          events?: TimelineEventDto[];
          nextCursor?: string | null;
          error?: string;
        };
        if (!res.ok || !data.events) {
          setError(data.error || "时间线加载失败");
          return;
        }
        const pageEvents = data.events;
        setEvents((prev) => (cursor ? [...prev, ...pageEvents] : pageEvents));
        setNextCursor(data.nextCursor ?? null);
      } catch {
        setError("网络异常，无法读取时间线");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [scopeFilter, dateFilter, onUnauthorized],
  );

  useEffect(() => {
    void fetchPage();
  }, [fetchPage]);

  return (
    <Modal title="时间线" close={close}>
      <div className="tl-filters">
        <div className="seg-tabs" role="tablist" aria-label="模块筛选">
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === ""}
            onClick={() => setScopeFilter("")}
          >
            全部
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === "focus_items"}
            onClick={() => setScopeFilter("focus_items")}
          >
            每日关注
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === "captures"}
            onClick={() => setScopeFilter("captures")}
          >
            快速记录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === "learning"}
            onClick={() => setScopeFilter("learning")}
          >
            学习空间
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === "research"}
            onClick={() => setScopeFilter("research")}
          >
            科研空间
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scopeFilter === "projects"}
            onClick={() => setScopeFilter("projects")}
          >
            项目空间
          </button>
        </div>

        <label className="tl-date-filter">
          <span>日期</span>
          <input
            type="date"
            aria-label="按日期筛选时间线"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
          {dateFilter && (
            <button type="button" className="link-btn" onClick={() => setDateFilter("")}>
              清除
            </button>
          )}
        </label>
      </div>

      {error && (
        <div role="alert" className="state-banner mb-3">
          <span>{error}</span>
          <button type="button" className="link-btn" onClick={() => void fetchPage()}>
            <RefreshCw size={13} />
            重试
          </button>
        </div>
      )}

      {loading ? (
        <p className="hint py-4">加载时间线…</p>
      ) : (
        <>
          <ActivityList
            events={events}
            timeZone={timeZone}
            emptyText={dateFilter || scopeFilter ? "当前筛选条件下没有动态" : "还没有动态"}
            onSelectEvent={(ev) => {
              void onOpenSource(ev.kind, ev.itemId, {
                pathId: ev.pathId,
                projectId: ev.projectId,
              });
            }}
          />
          {nextCursor && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                className="btn"
                disabled={loadingMore}
                onClick={() => void fetchPage(nextCursor)}
              >
                {loadingMore ? "加载中…" : "加载更多"}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function NewFocusModal({
  close,
  initialDay,
  source,
  keepDraft,
  focusItems,
  onCreateFocus,
}: {
  close: () => void;
  initialDay: string;
  source?: string;
  keepDraft?: boolean;
  focusItems: FocusDto[];
  onCreateFocus: (args: {
    title: string;
    localDate: string;
    keepDraft?: boolean;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const initial = source?.split(/\r?\n/)[0].slice(0, 100) ?? "";
  const [date, setDate] = useState(initialDay);
  const [value, setValue] = useState(initial);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const available = !!date && hasFocusSpace(focusItems, date);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || !available || submitting) return;
    setSubmitting(true);
    setServerError(null);
    try {
      const res = await onCreateFocus({ title: value.trim(), localDate: date, keepDraft });
      if (res.ok) {
        close();
      } else {
        setServerError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title={source ? "钉到日历" : "添加关注"} close={close} dirty={value !== initial || date !== initialDay}>
      <form onSubmit={handleSubmit}>
        <p className="hint mb-3">
          {source
            ? keepDraft
              ? "原文将同步保存进收件箱，可单独修改关注标题。"
              : "原文留在收件箱，可单独修改关注标题。"
            : "每天最多 3 项关注，按自然日持久化保存。"}
        </p>
        <label className="schedule-date">
          日期
          <input
            type="date"
            value={date}
            aria-label="日期"
            min="0001-01-01"
            max="9999-12-31"
            required
            onChange={(e) => {
              setDate(e.target.value);
              setServerError(null);
            }}
          />
        </label>
        {!available && (
          <p role="alert" className="error">
            {date ? "这天已有 3 项关注，请另选一天。" : "请先选择日期。"}
          </p>
        )}
        <input
          type="text"
          aria-label="关注内容"
          placeholder="写下一件重要的事"
          maxLength={100}
          value={value}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          onChange={(e) => {
            setValue(e.target.value);
            setServerError(null);
          }}
        />
        {serverError && (
          <p role="alert" className="error">
            {serverError}
          </p>
        )}
        <div className="mt-5 flex items-center justify-end gap-3">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !value.trim() || !available}
            className="primary"
          >
            {submitting ? "保存中…" : "添加"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function NoteLinksSection({
  sourceId,
  onUnauthorized,
}: {
  sourceId: string;
  onUnauthorized: () => void;
}) {
  const [linked, setLinked] = useState<HydratedLinkTarget[]>([]);
  const [availableNotes, setAvailableNotes] = useState<NoteDto[]>([]);
  const [availableQuestions, setAvailableQuestions] = useState<Array<{ id: string; title: string }>>([]);
  const [availableProjects, setAvailableProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [linksRes, notesRes, questionsRes, projectsRes] = await Promise.all([
          fetch(`/api/links?itemId=${encodeURIComponent(sourceId)}`),
          fetch("/api/learning/notes"),
          fetch("/api/research/questions"),
          fetch("/api/projects"),
        ]);
        if (
          linksRes.status === 401 ||
          notesRes.status === 401 ||
          questionsRes.status === 401 ||
          projectsRes.status === 401
        ) {
          onUnauthorized();
          return;
        }
        if (!active) return;
        const linksData = (await linksRes.json().catch(() => ({}))) as {
          outgoing?: HydratedLinkTarget[];
        };
        const notesData = (await notesRes.json().catch(() => ({}))) as { notes?: NoteDto[] };
        const qData = (await questionsRes.json().catch(() => ({}))) as {
          questions?: Array<{ id: string; title: string }>;
        };
        const pData = (await projectsRes.json().catch(() => ({}))) as {
          projects?: Array<{ id: string; title: string }>;
        };
        setLinked(linksData.outgoing ?? []);
        setAvailableNotes(notesData.notes ?? []);
        setAvailableQuestions(qData.questions ?? []);
        setAvailableProjects(pData.projects ?? []);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [sourceId, onUnauthorized]);

  const totalTargets =
    availableNotes.length + availableQuestions.length + availableProjects.length;
  if (loading || (totalTargets === 0 && linked.length === 0)) {
    return null;
  }

  const linkedIds = new Set(linked.map((l) => l.id));
  const linkableNotes = availableNotes.filter((n) => !linkedIds.has(n.id));
  const linkableQuestions = availableQuestions.filter((q) => !linkedIds.has(q.id));
  const linkableProjects = availableProjects.filter((p) => !linkedIds.has(p.id));
  const hasAnyLinkable =
    linkableNotes.length > 0 || linkableQuestions.length > 0 || linkableProjects.length > 0;

  function hrefFor(item: HydratedLinkTarget) {
    if (item.kind === "research_questions") {
      return `/research?tab=questions&questionId=${encodeURIComponent(item.id)}`;
    }
    if (item.kind === "projects") {
      return `/projects?projectId=${encodeURIComponent(item.id)}`;
    }
    return `/learning?tab=notes&noteId=${encodeURIComponent(item.id)}`;
  }

  async function addLink() {
    if (!selectedTargetId || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId, targetId: selectedTargetId }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { outgoing?: HydratedLinkTarget[] };
      if (res.ok && data.outgoing) {
        setLinked(data.outgoing);
        setSelectedTargetId("");
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeLink(targetId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/links?sourceId=${encodeURIComponent(sourceId)}&targetId=${encodeURIComponent(targetId)}`,
        { method: "DELETE" },
      );
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { outgoing?: HydratedLinkTarget[] };
      if (res.ok && data.outgoing) {
        setLinked(data.outgoing);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="link-picker-box">
      <div className="kicker">
        <Link2 size={12} aria-hidden="true" /> 跨模块关联（笔记 / 研究问题 / 项目）
      </div>
      {linked.length > 0 && (
        <div className="linked-chips">
          {linked.map((item) => (
            <span key={item.id} className="linked-chip">
              <Link href={hrefFor(item)}>
                {item.summary}
                <ArrowUpRight size={12} />
              </Link>
              <button
                type="button"
                aria-label={`解除关联 ${item.summary}`}
                disabled={busy}
                onClick={() => void removeLink(item.id)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {hasAnyLinkable && (
        <div className="link-picker-row">
          <select
            aria-label="选择要关联的学习笔记"
            value={selectedTargetId}
            onChange={(e) => setSelectedTargetId(e.target.value)}
          >
            <option value="">选择笔记、研究问题或项目…</option>
            {linkableNotes.length > 0 && (
              <optgroup label="学习笔记">
                {linkableNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </optgroup>
            )}
            {linkableQuestions.length > 0 && (
              <optgroup label="研究问题">
                {linkableQuestions.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.title}
                  </option>
                ))}
              </optgroup>
            )}
            {linkableProjects.length > 0 && (
              <optgroup label="项目档案">
                {linkableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            className="btn"
            disabled={!selectedTargetId || busy}
            onClick={() => void addLink()}
          >
            关联笔记
          </button>
        </div>
      )}
    </div>
  );
}

function EditFocusModal({
  close,
  item,
  focusItems,
  onUnauthorized,
  onUpdateFocus,
  onDeleteFocus,
}: {
  close: () => void;
  item: FocusDto;
  focusItems: FocusDto[];
  onUnauthorized: () => void;
  onUpdateFocus: (args: {
    id: string;
    title: string;
    localDate: string;
    expectedUpdatedAt: string;
  }) => Promise<{ ok: true; item: FocusDto } | { ok: false; error: string; latest?: FocusDto }>;
  onDeleteFocus: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const [base, setBase] = useState(item);
  const [date, setDate] = useState(item.localDate);
  const [value, setValue] = useState(item.title);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictLatest, setConflictLatest] = useState<FocusDto | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const available = !!date && hasFocusSpace(focusItems, date, base.id);

  async function save(expectedUpdatedAt: string) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await onUpdateFocus({
        id: base.id,
        title: value.trim(),
        localDate: date,
        expectedUpdatedAt,
      });
      if (res.ok) {
        close();
        return;
      }
      setError(res.error);
      if (res.latest) {
        setConflictLatest(res.latest);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (confirm) {
      setSubmitting(true);
      setError(null);
      try {
        const res = await onDeleteFocus(base.id);
        if (res.ok) close();
        else setError(res.error);
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!value.trim() || !available) return;
    await save(base.updatedAt);
  }

  return (
    <Modal
      title="编辑关注"
      close={close}
      dirty={value !== base.title || date !== base.localDate || confirm}
    >
      <form onSubmit={handleSubmit}>
        {confirm ? (
          <p>删除后，关联的时间线动态也会一并移除。此操作无法撤销。</p>
        ) : (
          <>
            <label className="schedule-date">
              日期
              <input
                type="date"
                value={date}
                aria-label="日期"
                min="0001-01-01"
                max="9999-12-31"
                required
                onChange={(e) => {
                  setDate(e.target.value);
                  setError(null);
                }}
              />
            </label>
            {!available && (
              <p role="alert" className="error">
                {date ? "这天已有 3 项关注，请另选一天。" : "请先选择日期。"}
              </p>
            )}
            <input
              type="text"
              aria-label="关注内容"
              placeholder="写下一件重要的事"
              maxLength={100}
              value={value}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
            <NoteLinksSection sourceId={base.id} onUnauthorized={onUnauthorized} />
          </>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        {conflictLatest && !confirm && (
          <div role="alert" className="conflict-box">
            <div className="kicker">检测到并发修改 · 你的草稿已保留</div>
            <p className="conflict-latest">
              服务器最新内容：{conflictLatest.title}（{conflictLatest.localDate}）
            </p>
            <div className="conflict-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setBase(conflictLatest);
                  setValue(conflictLatest.title);
                  setDate(conflictLatest.localDate);
                  setConflictLatest(null);
                  setError(null);
                }}
              >
                载入最新版本
              </button>
              <button
                type="button"
                className="primary"
                disabled={submitting || !value.trim() || !available}
                onClick={() => {
                  const latestUpdatedAt = conflictLatest.updatedAt;
                  setBase(conflictLatest);
                  setConflictLatest(null);
                  void save(latestUpdatedAt);
                }}
              >
                以当前内容覆盖保存
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-3">
          {!confirm && (
            <button
              type="button"
              className="delete mr-auto"
              onClick={() => {
                cancelButton.current?.focus();
                setConfirm(true);
              }}
            >
              删除
            </button>
          )}
          <button
            ref={cancelButton}
            type="button"
            className="link-btn"
            onClick={() => (confirm ? setConfirm(false) : close())}
          >
            取消
          </button>
          <button
            type="submit"
            formNoValidate={confirm}
            disabled={submitting || (!confirm && (!value.trim() || !available))}
            className="primary"
          >
            {confirm ? "确认删除" : submitting ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditCaptureModal({
  close,
  capture,
  today,
  onUnauthorized,
  onUpdateCapture,
  onDeleteCapture,
  onPin,
}: {
  close: () => void;
  capture: CaptureDto;
  today: string;
  onUnauthorized: () => void;
  onUpdateCapture: (args: {
    id: string;
    body?: string;
    archived?: boolean;
    expectedUpdatedAt: string;
  }) => Promise<
    { ok: true; capture: CaptureDto } | { ok: false; error: string; latest?: CaptureDto }
  >;
  onDeleteCapture: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onPin: (text: string) => void;
}) {
  const [base, setBase] = useState(capture);
  const [value, setValue] = useState(capture.body);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictLatest, setConflictLatest] = useState<CaptureDto | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  async function save(expectedUpdatedAt: string, archived?: boolean) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await onUpdateCapture({
        id: base.id,
        body: archived === undefined ? value.trim() : undefined,
        archived,
        expectedUpdatedAt,
      });
      if (res.ok) {
        if (archived !== undefined) {
          setBase(res.capture);
          setConflictLatest(null);
        } else {
          close();
        }
        return;
      }
      setError(res.error);
      if (res.latest) {
        setConflictLatest(res.latest);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (confirm) {
      setSubmitting(true);
      setError(null);
      try {
        const res = await onDeleteCapture(base.id);
        if (res.ok) close();
        else setError(res.error);
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!value.trim()) return;
    await save(base.updatedAt);
  }

  return (
    <Modal title="快速记录" close={close} dirty={value !== base.body || confirm}>
      <form onSubmit={handleSubmit}>
        {confirm ? (
          <p>删除后，关联的时间线动态也会一并移除。此操作无法撤销。</p>
        ) : (
          <>
            <p className="hint mb-3">
              状态：{base.archivedAt ? "已归档" : "进行中"} · 创建于 {today ? base.createdAt.slice(0, 10) : ""}
            </p>
            <textarea
              aria-label="记录内容"
              rows={6}
              maxLength={2000}
              value={value}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
            <NoteLinksSection sourceId={base.id} onUnauthorized={onUnauthorized} />
          </>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        {conflictLatest && !confirm && (
          <div role="alert" className="conflict-box">
            <div className="kicker">检测到并发修改 · 你的草稿已保留</div>
            <p className="conflict-latest">服务器最新内容：{conflictLatest.body}</p>
            <div className="conflict-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setBase(conflictLatest);
                  setValue(conflictLatest.body);
                  setConflictLatest(null);
                  setError(null);
                }}
              >
                载入最新版本
              </button>
              <button
                type="button"
                className="primary"
                disabled={submitting || !value.trim()}
                onClick={() => {
                  const latestUpdatedAt = conflictLatest.updatedAt;
                  setBase(conflictLatest);
                  setConflictLatest(null);
                  void save(latestUpdatedAt);
                }}
              >
                以当前内容覆盖保存
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          {!confirm && (
            <button
              type="button"
              className="delete mr-auto"
              onClick={() => {
                cancelButton.current?.focus();
                setConfirm(true);
              }}
            >
              删除
            </button>
          )}
          <button
            ref={cancelButton}
            type="button"
            className="link-btn"
            onClick={() => (confirm ? setConfirm(false) : close())}
          >
            取消
          </button>
          {!confirm && (
            <button
              type="button"
              className="link-btn"
              disabled={submitting}
              onClick={() => void save(base.updatedAt, !base.archivedAt)}
            >
              {base.archivedAt ? "恢复" : "归档"}
            </button>
          )}
          {!confirm && (
            <button
              type="button"
              className="link-btn"
              disabled={value !== base.body}
              title="修改后请先保存"
              onClick={() => onPin(value)}
            >
              钉到日历
            </button>
          )}
          <button
            type="submit"
            formNoValidate={confirm}
            disabled={submitting || (!confirm && !value.trim())}
            className="primary"
          >
            {confirm ? "确认删除" : submitting ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
