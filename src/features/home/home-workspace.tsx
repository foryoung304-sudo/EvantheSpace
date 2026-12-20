"use client";

import {
  ArrowUpRight,
  Check,
  Inbox,
  Lock,
  LogOut,
  Pin,
  Search,
  Settings,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CaptureDto, FocusDto, TimelineEventDto } from "@/features/home/server/types";
import { TOOL_REGISTRY } from "@/features/toolbox/registry";
import type { ItemKind } from "@/server/db/schema";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";
import { useSpaceTheme } from "@/shared/ui/theme-provider";
import { Calendar } from "./calendar";
import { Focus } from "./focus";
import { ActivityList, Overlay, type Panel } from "./overlay";
import { dayLabel, formatInZone, hasFocusSpace, shift, spaces } from "./preview";
import { usePaperDrag } from "./use-paper-drag";

const themes = { orbit: "轨道", haze: "余晖", quiet: "夜幕" };

export interface InitialHomeOverview {
  timeZone: string;
  today: string;
  from: string;
  to: string;
  focusItems: FocusDto[];
  activeCaptures: CaptureDto[];
  archivedCaptures: CaptureDto[];
  recentEvents: TimelineEventDto[];
  toolboxFavoriteCount: number;
  learningPathCount: number;
  learningStepTotal: number;
  learningStepDone: number;
  learningLogCount: number;
  learningNoteCount: number;
  researchQuestionCount: number;
  researchResolvedCount: number;
  researchPaperCount: number;
  researchExperimentCount: number;
  researchExperimentSucceededCount: number;
  projectCount: number;
  projectActiveCount: number;
  projectAdrCount: number;
  projectMilestoneTotal: number;
  projectMilestoneDone: number;
  openTimelineInitially?: boolean;
}

function greetingFor(time: string) {
  if (!time) return "你好。";
  const hour = Number(time.slice(0, 2));
  if (hour < 6) return "夜深了。";
  if (hour < 11) return "早上好。";
  if (hour < 14) return "中午好。";
  if (hour < 18) return "下午好。";
  return "晚上好。";
}

function useClock() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow((previous) =>
        previous && Math.floor(current / 60000) === Math.floor(previous / 60000)
          ? previous
          : current,
      );
    }, 1000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return now;
}

export function HomeWorkspace({ initialOverview }: { initialOverview: InitialHomeOverview }) {
  const router = useRouter();
  const [timeZone, setTimeZone] = useState(initialOverview.timeZone);
  const [focusItems, setFocusItems] = useState<FocusDto[]>(initialOverview.focusItems);
  const [activeCaptures, setActiveCaptures] = useState<CaptureDto[]>(initialOverview.activeCaptures);
  const [archivedCaptures, setArchivedCaptures] = useState<CaptureDto[]>(
    initialOverview.archivedCaptures,
  );
  const [recentEvents, setRecentEvents] = useState<TimelineEventDto[]>(
    initialOverview.recentEvents,
  );
  const [loadedRange, setLoadedRange] = useState({
    from: initialOverview.from,
    to: initialOverview.to,
  });
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [panel, setPanel] = useState<Panel | null>(
    initialOverview.openTimelineInitially ? { kind: "timeline" } : null,
  );
  const { dark, toggleDark } = useSpaceTheme();
  const [atmosphere, setAtmosphere] = useState("orbit");
  const [draft, setDraft] = useState("");
  const [submittingCapture, setSubmittingCapture] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [busyFocusIds, setBusyFocusIds] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);

  const now = useClock();
  const formatted = now !== null ? formatInZone(now, timeZone) : null;
  const today = formatted?.isoDay ?? initialOverview.today;
  const time = formatted?.time ?? "";
  const weekName = formatted?.weekName ?? "";
  const day = selection || today;
  const hasDraft = !!draft.trim();
  const todayFocusCount = focusItems.filter((item) => item.localDate === day).length;
  const byKey = Object.fromEntries(spaces.map((s) => [s.key, s])) as Record<
    (typeof spaces)[number]["key"],
    (typeof spaces)[number]
  >;

  const handleUnauthorized = useCallback(() => {
    window.location.assign("/login");
  }, []);

  const fetchOverview = useCallback(
    async (anchorDay: string) => {
      const from = shift(anchorDay, -45);
      const to = shift(anchorDay, 45);
      setLoadingOverview(true);
      setOverviewError(null);
      try {
        const res = await fetch(
          `/api/home/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        );
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          timeZone?: string;
          focusItems?: FocusDto[];
          activeCaptures?: CaptureDto[];
          archivedCaptures?: CaptureDto[];
          recentEvents?: TimelineEventDto[];
          error?: string;
        };
        if (!res.ok || !data.focusItems || !data.activeCaptures || !data.archivedCaptures) {
          setOverviewError(data.error || "首页数据加载失败，请重试");
          return;
        }
        if (data.timeZone) setTimeZone(data.timeZone);
        setFocusItems(data.focusItems);
        setActiveCaptures(data.activeCaptures);
        setArchivedCaptures(data.archivedCaptures);
        setRecentEvents(data.recentEvents ?? []);
        setLoadedRange({ from, to });
      } catch {
        setOverviewError("网络异常，未能读取首页数据");
      } finally {
        setLoadingOverview(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    if (!day) return;
    if (day < shift(loadedRange.from, 7) || day > shift(loadedRange.to, -7)) {
      void fetchOverview(day);
    }
  }, [day, loadedRange.from, loadedRange.to, fetchOverview]);

  useEffect(() => {
    function search(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!panel) setPanel({ kind: "search" });
      }
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, [panel]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), notice.undo ? 6000 : 3200);
    return () => window.clearTimeout(id);
  }, [notice]);

  function closePanel() {
    setPanel(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.querySelector<HTMLButtonElement>('.week [aria-pressed="true"]')?.focus();
      }
    });
  }

  function select(date: string) {
    setSelection(date === today ? null : date);
  }

  async function saveCaptureText(text: string): Promise<boolean> {
    const res = await fetch("/api/home/captures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: text }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return false;
    }
    const data = (await res.json().catch(() => ({}))) as {
      capture?: CaptureDto;
      error?: string;
    };
    if (!res.ok || !data.capture) {
      setCaptureError(data.error || "保存失败，请重试");
      return false;
    }
    setCaptureError(null);
    return true;
  }

  async function handleCaptureSubmit() {
    const trimmed = draft.trim();
    if (!trimmed || submittingCapture) return;
    setSubmittingCapture(true);
    setCaptureError(null);
    try {
      const ok = await saveCaptureText(trimmed);
      if (!ok) return;
      setDraft("");
      setNotice({ text: "已保存到收件箱" });
      await fetchOverview(day);
    } catch {
      setCaptureError("网络异常，未能保存记录");
    } finally {
      setSubmittingCapture(false);
    }
  }

  async function handleCreateFocus(args: {
    title: string;
    localDate: string;
    keepDraft?: boolean;
  }): Promise<{ ok: true } | { ok: false; error: string }> {
    const res = await fetch("/api/home/focus", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: args.title, localDate: args.localDate }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error: "会话已过期" };
    }
    const data = (await res.json().catch(() => ({}))) as { item?: FocusDto; error?: string };
    if (!res.ok || !data.item) {
      return { ok: false, error: data.error || "创建关注失败" };
    }

    if (args.keepDraft && draft.trim()) {
      const saved = await saveCaptureText(draft.trim());
      if (saved) setDraft("");
    }

    select(args.localDate);
    await fetchOverview(args.localDate);
    if (args.keepDraft) {
      const createdId = data.item.id;
      setNotice({
        text: "已添加关注，原文已保存至收件箱",
        undo: () => {
          void handleDeleteFocus(createdId);
        },
      });
    } else {
      setNotice({ text: "已添加关注" });
    }
    return { ok: true };
  }

  async function handleUpdateFocus(args: {
    id: string;
    title?: string;
    localDate?: string;
    done?: boolean;
    expectedUpdatedAt?: string;
  }): Promise<{ ok: true; item: FocusDto } | { ok: false; error: string; latest?: FocusDto }> {
    const res = await fetch(`/api/home/focus/${encodeURIComponent(args.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: args.title,
        localDate: args.localDate,
        done: args.done,
        expectedUpdatedAt: args.expectedUpdatedAt,
      }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error: "会话已过期" };
    }
    const data = (await res.json().catch(() => ({}))) as {
      item?: FocusDto;
      error?: string;
      latest?: FocusDto;
    };
    if (!res.ok || !data.item) {
      return { ok: false, error: data.error || "更新关注失败", latest: data.latest };
    }
    await fetchOverview(args.localDate ?? day);
    return { ok: true, item: data.item };
  }

  async function handleToggleFocus(item: FocusDto) {
    if (busyFocusIds.has(item.id)) return;
    const targetDone = !item.completedAt;
    const optimisticCompletedAt = targetDone ? new Date().toISOString() : null;
    const prevCompletedAt = item.completedAt;

    setFocusItems((prev) =>
      prev.map((f) => (f.id === item.id ? { ...f, completedAt: optimisticCompletedAt } : f)),
    );
    setBusyFocusIds((prev) => new Set(prev).add(item.id));
    try {
      const res = await handleUpdateFocus({
        id: item.id,
        done: targetDone,
      });
      if (!res.ok) {
        setFocusItems((prev) =>
          prev.map((f) => (f.id === item.id ? { ...f, completedAt: prevCompletedAt } : f)),
        );
        setNotice({ text: res.error });
      }
    } catch {
      setFocusItems((prev) =>
        prev.map((f) => (f.id === item.id ? { ...f, completedAt: prevCompletedAt } : f)),
      );
      setNotice({ text: "网络异常，未能更新完成状态" });
    } finally {
      setBusyFocusIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }

  async function handleDeleteFocus(
    id: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const res = await fetch(`/api/home/focus/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error: "会话已过期" };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "删除关注失败" };
    }
    await fetchOverview(day);
    setNotice({ text: "已删除关注" });
    return { ok: true };
  }

  async function handleUpdateCapture(args: {
    id: string;
    body?: string;
    archived?: boolean;
    expectedUpdatedAt: string;
  }): Promise<
    { ok: true; capture: CaptureDto } | { ok: false; error: string; latest?: CaptureDto }
  > {
    const res = await fetch(`/api/home/captures/${encodeURIComponent(args.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        body: args.body,
        archived: args.archived,
        expectedUpdatedAt: args.expectedUpdatedAt,
      }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error: "会话已过期" };
    }
    const data = (await res.json().catch(() => ({}))) as {
      capture?: CaptureDto;
      error?: string;
      latest?: CaptureDto;
    };
    if (!res.ok || !data.capture) {
      return { ok: false, error: data.error || "更新记录失败", latest: data.latest };
    }
    await fetchOverview(day);
    if (args.archived !== undefined) {
      setNotice({ text: args.archived ? "已归档速记" : "已恢复到收件箱" });
    } else {
      setNotice({ text: "已保存修改" });
    }
    return { ok: true, capture: data.capture };
  }

  async function handleDeleteCapture(
    id: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const res = await fetch(`/api/home/captures/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error: "会话已过期" };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "删除速记失败" };
    }
    await fetchOverview(day);
    setNotice({ text: "已删除快速记录" });
    return { ok: true };
  }

  async function handleOpenSource(
    kind: ItemKind,
    id: string,
    meta?: { pathId?: string; projectId?: string },
  ) {
    if (kind === "learning_paths") {
      setPanel(null);
      router.push(`/learning?tab=paths&pathId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "learning_steps") {
      setPanel(null);
      const q = meta?.pathId ? `&pathId=${encodeURIComponent(meta.pathId)}` : "";
      router.push(`/learning?tab=paths${q}`);
      return;
    }
    if (kind === "learning_logs") {
      setPanel(null);
      router.push(`/learning?tab=logs&logId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "notes") {
      setPanel(null);
      router.push(`/learning?tab=notes&noteId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "papers") {
      setPanel(null);
      router.push(`/research?tab=papers&paperId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "research_questions") {
      setPanel(null);
      router.push(`/research?tab=questions&questionId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "experiments") {
      setPanel(null);
      router.push(`/research?tab=experiments&experimentId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "dataset_versions" || kind === "model_versions") {
      setPanel(null);
      router.push("/research?tab=assets");
      return;
    }
    if (
      kind === "projects" ||
      kind === "architecture_records" ||
      kind === "development_logs" ||
      kind === "milestones"
    ) {
      setPanel(null);
      const pid = kind === "projects" ? id : meta?.projectId;
      router.push(pid ? `/projects?projectId=${encodeURIComponent(pid)}` : "/projects");
      return;
    }
    if (kind !== "focus_items" && kind !== "captures") {
      return;
    }

    const endpoint =
      kind === "focus_items"
        ? `/api/home/focus/${encodeURIComponent(id)}`
        : `/api/home/captures/${encodeURIComponent(id)}`;
    const res = await fetch(endpoint);
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (!res.ok) {
      setNotice({ text: "源条目已删除或不存在" });
      await fetchOverview(day);
      return;
    }
    if (kind === "focus_items") {
      const data = (await res.json()) as { item: FocusDto };
      setPanel({ kind: "editFocus", item: data.item });
    } else {
      const data = (await res.json()) as { capture: CaptureDto };
      setPanel({ kind: "editCapture", capture: data.capture });
    }
  }

  async function handleSaveTimeZone(
    nextTimeZone: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const res = await fetch("/api/owner/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timeZone: nextTimeZone }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error: "会话已过期" };
    }
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      timeZone?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.timeZone) {
      return { ok: false, error: data.error || "时区更新失败" };
    }
    setTimeZone(data.timeZone);
    setNotice({ text: `已更新时区为 ${data.timeZone}` });
    router.refresh();
    return { ok: true };
  }

  async function handleChangePassword(args: {
    currentPassphrase: string;
    newPassphrase: string;
  }): Promise<{ ok: true } | { ok: false; error: string }> {
    const res = await fetch("/api/owner/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "口令修改失败" };
    }
    handleUnauthorized();
    return { ok: true };
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    handleUnauthorized();
  }

  function pinDraft(date: string) {
    const text = draft.trim();
    if (!text) {
      editor.current?.focus();
      setNotice({ text: "写下想法后，拖动图钉到日期上" });
      return;
    }
    setPanel({ kind: "newFocus", day: date, source: text, keepDraft: true });
  }

  const drag = usePaperDrag((paper, date) => {
    if (paper.id !== undefined) {
      const existing = focusItems.find((item) => item.id === paper.id);
      if (!existing || existing.localDate === date) return;
      if (!hasFocusSpace(focusItems, date, existing.id)) {
        setNotice({ text: "这天已有 3 项关注，原日期未变" });
        return;
      }
      const prevDate = existing.localDate;
      void handleUpdateFocus({
        id: existing.id,
        localDate: date,
        expectedUpdatedAt: existing.updatedAt,
      }).then((res) => {
        if (!res.ok) {
          setNotice({ text: res.error });
          return;
        }
        const moved = res.item;
        select(date);
        setNotice({
          text: `已移至 ${dayLabel(date)}`,
          undo: () => {
            void handleUpdateFocus({
              id: moved.id,
              localDate: prevDate,
              expectedUpdatedAt: moved.updatedAt,
            }).then((undoRes) => {
              if (!undoRes.ok) {
                setNotice({ text: undoRes.error });
              } else {
                select(prevDate);
              }
            });
          },
        });
      });
      return;
    }

    if (paper.text.length > 100 || /[\r\n]/.test(paper.text) || !hasFocusSpace(focusItems, date)) {
      pinDraft(date);
      return;
    }
    void handleCreateFocus({ title: paper.text, localDate: date, keepDraft: true }).then((res) => {
      if (!res.ok) setNotice({ text: res.error });
    });
  });

  return (
    <div
      id="home"
      className="space-shell"
      data-theme={dark ? "night" : "day"}
      data-atmosphere={atmosphere}
    >
      {/* Left Frosted Rail with Custom Observatory Star-Orbit Emblem */}
      <SpaceRail
        active="home"
        dark={dark}
        onToggleDark={toggleDark}
        onOpenSpace={(space) => setPanel({ kind: "space", space })}
        onOpenTimeline={() => setPanel({ kind: "timeline" })}
      />

      <main>
        {/* Editorial Masthead */}
        <header className="mast">
          <div className="mast-brand">
            <span className="mast-logo" aria-hidden="true">
              <BrandMark size={22} />
            </span>
            <div className="brand">
              <em>Evanthe</em> SPACE
            </div>
          </div>

          <button
            type="button"
            className="badge"
            aria-label="所有者设置"
            title="所有者设置与时区"
            onClick={() => setPanel({ kind: "settings" })}
          >
            <Settings size={12} aria-hidden="true" />
            <span>{timeZone}</span>
          </button>

          <button
            type="button"
            className="search-btn"
            aria-label="搜索"
            title="搜索 (Ctrl / ⌘ + K)"
            onClick={() => setPanel({ kind: "search" })}
          >
            <Search size={14} />
            <span>搜索</span>
            <kbd>⌘K</kbd>
          </button>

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
            {today && (
              <span>
                {dayLabel(today)}
                {weekName ? ` · ${weekName}` : ""}
              </span>
            )}
            <time dateTime={time}>{time || "--:--"}</time>
            <span className="lock">
              <Lock size={12} aria-hidden="true" />
              私人 · 单人空间
            </span>
          </div>
        </header>

        {/* Asymmetric Editorial Hero + Almanac + Rainbow-Striped Today Focus Ticket */}
        <section className="hero">
          <div className="hero-copy">
            <div className="kicker">
              HOME · 每日控制台{weekName ? ` · ${weekName}` : ""}
            </div>
            <h1>
              <span className="greet">{greetingFor(time)}</span>
              <span className="thin">
                学到什么，就往<span className="accent">这里</span>加什么。
              </span>
            </h1>

            <Calendar
              focusItems={focusItems}
              day={day}
              today={today}
              select={select}
              target={drag.target}
              dragging={!!drag.active}
              loading={loadingOverview}
            />
          </div>

          <Focus
            day={day}
            today={today}
            focusItems={focusItems}
            edit={(item) => setPanel({ kind: "editFocus", item })}
            handle={drag.handle}
            add={() => setPanel({ kind: "newFocus", day })}
            toggle={(item) => void handleToggleFocus(item)}
            busyIds={busyFocusIds}
            loading={loadingOverview}
            error={overviewError}
            onRetry={() => void fetchOverview(day)}
          />
        </section>

        {/* Inverted High-Contrast Quick Capture + Observatory Scenic Clock Strip */}
        <section className="strip">
          <div className="capture" data-ready={hasDraft}>
            <div className="capture-top">
              <div className="kicker">QUICK CAPTURE · 快速记录</div>
              <div className="capture-actions">
                <button
                  type="button"
                  className="inbox-btn"
                  onClick={() => setPanel({ kind: "inbox" })}
                >
                  <Inbox size={14} />
                  收件箱
                  {activeCaptures.length > 0 && (
                    <span className="counter" key={activeCaptures.length}>
                      {activeCaptures.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  title="拖到日期上，或点击选择日期"
                  aria-label="钉到日历"
                  className="pin"
                  data-ready={hasDraft}
                  {...drag.handle({ text: draft.trim() }, () => pinDraft(day))}
                >
                  <Pin size={14} />
                </button>
              </div>
            </div>

            <div className="capture-row">
              <textarea
                ref={editor}
                rows={2}
                aria-label="快速记录"
                value={draft}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={2000}
                placeholder="记下此刻的想法…"
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (captureError) setCaptureError(null);
                }}
                onKeyDown={(e) => {
                  if (
                    !e.nativeEvent.isComposing &&
                    e.key === "Enter" &&
                    (e.ctrlKey || e.metaKey)
                  ) {
                    e.preventDefault();
                    void handleCaptureSubmit();
                  }
                }}
              />
              <button
                type="button"
                className="go"
                disabled={!hasDraft || submittingCapture}
                onClick={() => void handleCaptureSubmit()}
              >
                {submittingCapture ? "保存中…" : "记录"}
              </button>
            </div>

            {captureError ? (
              <div role="alert" className="capture-error">
                {captureError}
              </div>
            ) : (
              <div className="capture-hint">
                {hasDraft
                  ? "拖动右上图钉，直接安排到某一天 · Ctrl / ⌘ + Enter 立即保存"
                  : "所有记录持久化存于私有数据库，可在收件箱归档、编辑或恢复"}
              </div>
            )}
          </div>

          <section className="timer" aria-label="风景时钟入口">
            <div className="dial" aria-hidden="true">
              <svg aria-hidden="true" width="84" height="84" viewBox="0 0 84 84">
                <circle cx="42" cy="42" r="38" fill="none" stroke="var(--line)" strokeWidth="2.5" />
                <circle
                  cx="42"
                  cy="42"
                  r="38"
                  fill="none"
                  stroke="var(--home)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="170 240"
                />
              </svg>
              <div className="dial-orbit">
                <time dateTime={time}>{time || "--:--"}</time>
              </div>
            </div>
            <div className="timer-copy">
              <h3>风景时钟</h3>
              <p>在轨道、余晖与夜幕之间，留出一小段安静时间。</p>
              <div className="timer-btns">
                <button
                  type="button"
                  className="btn primary"
                  aria-label="展开风景时钟"
                  title="展开风景时钟"
                  onClick={() => setPanel({ kind: "scene" })}
                >
                  展开风景时钟
                </button>
              </div>
            </div>
          </section>
        </section>

        {/* Six Rooms Editorial Mosaic */}
        <div className="sec-head">
          <h2>六个房间</h2>
          <span className="en">six rooms, one house</span>
          <p>每个模块保留自己的视觉性格，共享同一套骨架。点任意房间，查看其规划边界。</p>
        </div>

        <section className="mosaic" aria-label="空间一览">
          <a href="#home" className="mod m-home">
            <div className="top">
              <span className="idx">01</span>
              <span className="zh">每日控制台</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Home</h3>
            <p className="desc">
              进门第一眼：定下今天最重要的三件事、随手记一句话、沿时间线回看来源。
            </p>
            <div className="dial-row">
              <div>
                <b>{todayFocusCount}</b>
                <span>当日关注</span>
              </div>
              <div>
                <b>{activeCaptures.length}</b>
                <span>收件箱</span>
              </div>
              <div>
                <b>{recentEvents.length}</b>
                <span>最近动态</span>
              </div>
            </div>
            <div className="foot">
              <span>今日关注</span>
              <span>快速记录</span>
              <span>风景时钟</span>
            </div>
          </a>

          <Link href="/toolbox" className="mod m-toolbox" aria-label="进入工具箱">
            <div className="top">
              <span className="idx">02</span>
              <span className="zh">个人工具台</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Toolbox_</h3>
            <p className="desc">{byKey.tools.scope}</p>
            <div className="tool-grid" aria-hidden="true">
              <div className="tool">
                <span>LOCAL</span>
                <b>{TOOL_REGISTRY.length} 款内置工具</b>
              </div>
              <div className="tool">
                <span>STARRED</span>
                <b>{initialOverview.toolboxFavoriteCount} 项已收藏</b>
              </div>
              <div className="tool">
                <span>INBOX</span>
                <b>主动存结果</b>
              </div>
            </div>
            <div className="foot">
              <span>文本统计台</span>
              <span>JSON 格式化</span>
              <span>时间戳换算</span>
            </div>
          </Link>

          <Link href="/learning" className="mod m-learning" aria-label="进入学习空间">
            <div className="top">
              <span className="idx">03</span>
              <span className="zh">知识路线</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Learning</h3>
            <p className="desc">{byKey.learn.scope}</p>
            {(() => {
              const stepRatio =
                initialOverview.learningStepTotal > 0
                  ? initialOverview.learningStepDone / initialOverview.learningStepTotal
                  : 0;
              const filledNodes =
                initialOverview.learningStepTotal === 0
                  ? 0
                  : Math.round(stepRatio * 4);
              const pts = [
                { cx: 28, cy: 48 },
                { cx: 228, cy: 46 },
                { cx: 428, cy: 25 },
                { cx: 612, cy: 32 },
              ];
              return (
                <div className="route" aria-hidden="true">
                  <svg aria-hidden="true" viewBox="0 0 640 68" preserveAspectRatio="none">
                    <path
                      d="M28 48 C 130 14, 210 60, 320 36 S 520 12, 612 32"
                      fill="none"
                      stroke={
                        initialOverview.learningPathCount > 0 ? "var(--learning)" : "var(--line)"
                      }
                      strokeWidth="2.4"
                      strokeDasharray="1 8"
                      strokeLinecap="round"
                    />
                    {pts.map((pt, idx) => {
                      const done = idx < filledNodes;
                      const active =
                        !done &&
                        initialOverview.learningPathCount > 0 &&
                        idx === filledNodes;
                      return (
                        <circle
                          key={pt.cx}
                          cx={pt.cx}
                          cy={pt.cy}
                          r="6.5"
                          fill={done ? "var(--learning)" : "var(--panel)"}
                          stroke={
                            done || active ? "var(--learning)" : "var(--muted)"
                          }
                          strokeWidth={done ? 0 : active ? 2.8 : 2}
                          strokeDasharray={done || active ? undefined : "3 3"}
                        />
                      );
                    })}
                  </svg>
                  <div className="nodes">
                    <span>
                      <b>PATHS</b>
                      {initialOverview.learningPathCount} 条路线
                    </span>
                    <span>
                      <b>STEPS</b>
                      {initialOverview.learningStepTotal > 0
                        ? `${initialOverview.learningStepDone}/${initialOverview.learningStepTotal} 节点`
                        : "未添加节点"}
                    </span>
                    <span>
                      <b>LOGS</b>
                      {initialOverview.learningLogCount} 篇日志
                    </span>
                    <span>
                      <b>NOTES</b>
                      {initialOverview.learningNoteCount} 篇笔记
                    </span>
                  </div>
                </div>
              );
            })()}
            <div className="foot">
              <span>路线图</span>
              <span>学习日志</span>
              <span>知识笔记</span>
            </div>
          </Link>

          <Link href="/research" className="mod m-research" aria-label="进入科研实验室">
            <div className="top">
              <span className="idx">04</span>
              <span className="zh">科研实验室</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Research</h3>
            <p className="desc">{byKey.research.scope}</p>
            {(() => {
              const expPct =
                initialOverview.researchExperimentCount > 0
                  ? Math.round(
                      (initialOverview.researchExperimentSucceededCount /
                        initialOverview.researchExperimentCount) *
                        100,
                    )
                  : 0;
              return (
                <div className="paper" aria-hidden="true">
                  <div className="pt">
                    {initialOverview.researchQuestionCount} 个问题 ·{" "}
                    {initialOverview.researchPaperCount} 篇文献 ·{" "}
                    {initialOverview.researchExperimentCount} 次实验
                  </div>
                  <div className="pm">
                    {initialOverview.researchExperimentCount === 0
                      ? "尚无实验记录 · 运行即锁定参数与版本"
                      : `已成功 ${initialOverview.researchExperimentSucceededCount}/${initialOverview.researchExperimentCount} 次实验 · 已解决 ${initialOverview.researchResolvedCount}/${initialOverview.researchQuestionCount} 个问题`}
                  </div>
                  <div className="bar">
                    <i style={{ width: `${expPct}%` }} />
                  </div>
                </div>
              );
            })()}
            <div className="foot">
              <span>论文库</span>
              <span>实验记录</span>
              <span>数据集 · 模型</span>
            </div>
          </Link>

          <Link href="/projects" className="mod m-projects" aria-label="进入项目档案">
            <div className="top">
              <span className="idx">05</span>
              <span className="zh">项目档案</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Projects</h3>
            <p className="desc">{byKey.projects.scope}</p>
            <div className="proj" aria-hidden="true">
              <div>
                <span className="st">ARCH</span>
                <b>{initialOverview.projectCount} 个项目档案</b>
                <span>
                  {initialOverview.projectCount > 0
                    ? `${initialOverview.projectActiveCount} 个进行中`
                    : "暂停 · 重启 · 历史保留"}
                </span>
              </div>
              <div>
                <span className="st">ADR</span>
                <b>{initialOverview.projectAdrCount} 条架构决策</b>
                <span>约束 · 取舍 · 后果</span>
              </div>
              <div>
                <span className="st">MS</span>
                <b>
                  {initialOverview.projectMilestoneTotal > 0
                    ? `${initialOverview.projectMilestoneDone}/${initialOverview.projectMilestoneTotal} 里程碑已完成`
                    : "0 个里程碑"}
                </b>
                <span>独立控制完成态</span>
              </div>
            </div>
            <div className="foot">
              <span>技术架构</span>
              <span>开发日志</span>
              <span>里程碑</span>
            </div>
          </Link>

          <Link
            href="/journal"
            prefetch={false}
            className="mod m-journal"
            aria-label="进入日记私密空间"
          >
            <div className="veil" aria-hidden="true" />
            <div className="inner">
              <div className="top">
                <span className="idx">06</span>
                <span className="zh">生活记录</span>
                <span className="arrow" aria-hidden="true">
                  <ArrowUpRight size={15} />
                </span>
              </div>
              <h3>Journal</h3>
              <p className="cap">{byKey.journal.scope}</p>
              <div className="song" aria-hidden="true">
                <span>独立私密边界 · 未来信件按服务端时间启封 · 永不泄漏至首页与时间线</span>
              </div>
            </div>
          </Link>
        </section>

        {/* Bottom Vertical-Spine Recent Activity */}
        <div className="sec-head">
          <h2>一条线，串起所有房间</h2>
          <span className="en">timeline</span>
          <p>按时间倒序承接所有已落库动态，点击任意条目直达原始记录。</p>
        </div>

        <section className="bottom">
          <section className="timeline-card recent">
            <div className="section-bar">
              <div>
                <div className="kicker">TIMELINE · 最近动态</div>
                <h2 className="card-title">最近动态</h2>
              </div>
              <button
                type="button"
                className="link-btn"
                onClick={() => setPanel({ kind: "timeline" })}
              >
                查看全部
                <ArrowUpRight size={15} />
              </button>
            </div>
            <ActivityList
              events={recentEvents}
              timeZone={timeZone}
              limit={5}
              onSelectEvent={(ev) => {
                void handleOpenSource(ev.kind, ev.itemId, {
                  pathId: ev.pathId,
                  projectId: ev.projectId,
                });
              }}
            />
          </section>
        </section>

        <footer className="site-footer">
          <span>EVANTHE SPACE · PERSONAL DIGITAL UNIVERSE</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>个人数字宇宙 · 六空间已就绪</span>
        </footer>
      </main>

      {drag.active && (
        <div className="ghost" ref={drag.ghost} aria-hidden="true">
          {drag.active.text}
        </div>
      )}

      <div role="status" className="message">
        {notice && (
          <div>
            <span>{notice.text}</span>
            {notice.undo && (
              <button
                type="button"
                onClick={() => {
                  const undo = notice.undo;
                  setNotice(null);
                  undo?.();
                }}
              >
                <Undo2 size={14} />
                撤销
              </button>
            )}
          </div>
        )}
      </div>

      {panel && (
        <Overlay
          key={
            panel.kind === "editFocus"
              ? `editFocus-${panel.item.id}-${panel.item.updatedAt}`
              : panel.kind === "editCapture"
                ? `editCapture-${panel.capture.id}-${panel.capture.updatedAt}`
                : panel.kind === "newFocus"
                  ? `newFocus-${panel.day}-${panel.source ?? ""}`
                  : panel.kind === "space"
                    ? `space-${panel.space.key}`
                    : panel.kind
          }
          panel={panel}
          open={setPanel}
          close={closePanel}
          timeZone={timeZone}
          today={today}
          time={time}
          focusItems={focusItems}
          activeCaptures={activeCaptures}
          archivedCaptures={archivedCaptures}
          onUnauthorized={handleUnauthorized}
          onOpenSource={handleOpenSource}
          onCreateFocus={handleCreateFocus}
          onUpdateFocus={handleUpdateFocus}
          onDeleteFocus={handleDeleteFocus}
          onUpdateCapture={handleUpdateCapture}
          onDeleteCapture={handleDeleteCapture}
          onSaveTimeZone={handleSaveTimeZone}
          onChangePassword={handleChangePassword}
          onLogout={handleLogout}
          clockOptions={
            <fieldset aria-label="时钟背景" className="moods">
              {Object.entries(themes).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={atmosphere === key}
                  onClick={() => setAtmosphere(key)}
                >
                  {atmosphere === key && <Check size={14} />}
                  {label}
                </button>
              ))}
            </fieldset>
          }
        />
      )}
    </div>
  );
}
