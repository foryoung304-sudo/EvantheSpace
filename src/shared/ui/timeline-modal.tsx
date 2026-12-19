"use client";

import { ArrowRight, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatInZone, timelineActionColor, timelineActionLabel } from "@/features/home/preview";
import type { TimelineEventDto } from "@/features/home/server/types";
import type { ItemKind } from "@/server/db/schema";
import { Modal } from "@/shared/ui/modal";

export function SharedTimelineModal({
  close,
  timeZone,
  onUnauthorized,
  onOpenSource,
}: {
  close: () => void;
  timeZone?: string;
  onUnauthorized?: () => void;
  onOpenSource?: (
    kind: ItemKind,
    id: string,
    meta?: { pathId?: string; projectId?: string },
  ) => Promise<void>;
}) {
  const router = useRouter();
  const effectiveTimeZone =
    timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";

  const [scopeFilter, setScopeFilter] = useState<
    "" | "focus_items" | "captures" | "learning" | "research" | "projects"
  >("");
  const [dateFilter, setDateFilter] = useState("");
  const [events, setEvents] = useState<TimelineEventDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAuthFail = useCallback(() => {
    if (onUnauthorized) {
      onUnauthorized();
    } else {
      window.location.assign("/login");
    }
  }, [onUnauthorized]);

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
        const res = await fetch(`/api/timeline?${params.toString()}`, { cache: "no-store" });
        if (res.status === 401) {
          handleAuthFail();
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
    [scopeFilter, dateFilter, handleAuthFail],
  );

  useEffect(() => {
    void fetchPage();
  }, [fetchPage]);

  async function defaultOpenSource(
    kind: ItemKind,
    id: string,
    meta?: { pathId?: string; projectId?: string },
  ) {
    if (onOpenSource) {
      await onOpenSource(kind, id, meta);
      return;
    }
    close();
    if (kind === "notes") {
      router.push(`/learning?tab=notes&noteId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "learning_logs") {
      router.push("/learning?tab=logs");
      return;
    }
    if (kind === "learning_paths" || kind === "learning_steps") {
      const pid = meta?.pathId || id;
      router.push(`/learning?tab=paths&pathId=${encodeURIComponent(pid)}`);
      return;
    }
    if (kind === "papers") {
      router.push(`/research?tab=papers&paperId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "research_questions") {
      router.push(`/research?tab=questions&questionId=${encodeURIComponent(id)}`);
      return;
    }
    if (kind === "experiments") {
      router.push(`/research?tab=experiments&experimentId=${encodeURIComponent(id)}`);
      return;
    }
    if (
      kind === "projects" ||
      kind === "architecture_records" ||
      kind === "development_logs" ||
      kind === "milestones"
    ) {
      const projId = meta?.projectId || id;
      router.push(`/projects?projectId=${encodeURIComponent(projId)}`);
      return;
    }
    router.push("/");
  }

  return (
    <Modal title="时间线" close={close} wide>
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
      ) : events.length === 0 ? (
        <p className="muted py-6">{dateFilter || scopeFilter ? "当前筛选条件下没有动态" : "还没有动态"}</p>
      ) : (
        <>
          <div className="activity-list">
            {events.map((event) => {
              const dt = formatInZone(Date.parse(event.occurredAt), effectiveTimeZone);
              return (
                <button
                  type="button"
                  key={event.id}
                  className="entry"
                  style={
                    {
                      "--c": timelineActionColor(event.kind, event.action),
                    } as React.CSSProperties
                  }
                  onClick={() =>
                    void defaultOpenSource(event.kind, event.itemId, {
                      pathId: event.pathId,
                      projectId: event.projectId,
                    })
                  }
                >
                  <span className="tag">{timelineActionLabel(event.kind, event.action)}</span>
                  <span className="excerpt">{event.summary}</span>
                  <span className="when">
                    {dt.isoDay.slice(5)} {dt.time}
                  </span>
                  <ArrowRight size={14} className="entry-arrow" />
                </button>
              );
            })}
          </div>
          {nextCursor && (
            <div className="tl-more">
              <button
                type="button"
                className="link-btn"
                disabled={loadingMore}
                onClick={() => void fetchPage(nextCursor)}
              >
                {loadingMore ? "加载更多…" : "加载更早动态"}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
