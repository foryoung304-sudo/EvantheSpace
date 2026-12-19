import { CalendarArrowUp, Check, GripVertical, Plus, RefreshCw } from "lucide-react";
import type { FocusDto } from "@/features/home/server/types";
import { MAX_FOCUS } from "./preview";
import type { DragHandle } from "./use-paper-drag";

interface FocusProps {
  day: string;
  today: string;
  focusItems: FocusDto[];
  toggle: (item: FocusDto) => void;
  edit: (item: FocusDto) => void;
  add: () => void;
  handle: DragHandle;
  busyIds: ReadonlySet<string>;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function Focus({
  day,
  today,
  focusItems,
  toggle,
  edit,
  add,
  handle,
  busyIds,
  loading = false,
  error = null,
  onRetry,
}: FocusProps) {
  const focus = focusItems
    .filter((item) => item.localDate === day)
    .sort((a, b) => a.slot - b.slot);
  const doneCount = focus.filter((item) => Boolean(item.completedAt)).length;
  const full = focus.length >= MAX_FOCUS;
  const pct = focus.length ? (doneCount / MAX_FOCUS) * 100 : 0;

  return (
    <section className="today" aria-label="今日关注" aria-busy={loading}>
      <div className="today-head">
        <h2>
          {day === today
            ? "今日关注"
            : `${Number(day.slice(5, 7))}月${Number(day.slice(-2))}日关注`}
        </h2>
        <span className="kicker">
          {focus.length > 0 ? (
            <span className="drag-tip">
              <CalendarArrowUp size={13} />
              拖到日历改期
            </span>
          ) : (
            `${day === today ? "TODAY" : day} · ${focus.length} / ${MAX_FOCUS}`
          )}
        </span>
      </div>

      <div className="focus-list">
        {error && (
          <div role="alert" className="state-banner">
            <span>{error}</span>
            {onRetry && (
              <button type="button" className="link-btn" onClick={onRetry}>
                <RefreshCw size={13} />
                重试
              </button>
            )}
          </div>
        )}
        {focus.map((item) => {
          const done = Boolean(item.completedAt);
          const busy = busyIds.has(item.id);
          return (
            <div className={`focus-row${done ? " done" : ""}`} key={item.id}>
              <label className="tick">
                <input
                  aria-label={item.title}
                  type="checkbox"
                  checked={done}
                  disabled={busy}
                  onChange={() => toggle(item)}
                />
                <Check size={13} />
              </label>
              <button
                type="button"
                className={done ? "done" : ""}
                onClick={() => edit(item)}
              >
                {item.title}
              </button>
              <button
                type="button"
                aria-label="调整日期"
                className="grip icon-btn"
                title="点击修改，或拖到周历"
                {...handle({ id: item.id, text: item.title }, () => edit(item))}
              >
                <GripVertical size={16} />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="add-focus"
          aria-label="添加关注"
          onClick={add}
          disabled={full || !day}
        >
          {full ? (
            <span className="full-note">当天已满 3 项</span>
          ) : (
            <>
              <span className="add-icon" aria-hidden="true">
                <Plus size={14} />
              </span>
              添加关注
            </>
          )}
        </button>
        {!full && focus.length < 2 && (
          <button
            type="button"
            className="blank-lines"
            aria-label="新建一项关注"
            tabIndex={-1}
            onClick={add}
            style={{ height: (2 - focus.length) * 52 }}
          />
        )}
      </div>

      <div className="today-foot">
        <div className="progress" aria-hidden="true">
          <i style={{ width: `${pct}%` }} />
        </div>
        <span className="mono">
          {doneCount} / {MAX_FOCUS} 已完成
        </span>
      </div>
    </section>
  );
}
