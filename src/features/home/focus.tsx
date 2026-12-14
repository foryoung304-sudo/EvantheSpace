import { CalendarArrowUp, Check, GripVertical, Plus } from "lucide-react";
import { type Entry, MAX_FOCUS } from "./preview";
import type { DragHandle } from "./use-paper-drag";

interface FocusProps {
  day: string;
  today: string;
  entries: Entry[];
  toggle: (id: number) => void;
  edit: (id: number) => void;
  add: () => void;
  handle: DragHandle;
}

export function Focus({ day, today, entries, toggle, edit, add, handle }: FocusProps) {
  const focus = entries.filter((e) => e.type === "focus" && e.day === day).reverse();
  const doneCount = focus.filter((e) => e.type === "focus" && e.done).length;
  const full = focus.length >= MAX_FOCUS;
  const pct = focus.length ? (doneCount / MAX_FOCUS) * 100 : 0;

  return (
    <section className="today" aria-label="今日关注">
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
            `TODAY · ${focus.length} / ${MAX_FOCUS}`
          )}
        </span>
      </div>

      <div className="focus-list">
        {focus.map(
          (entry) =>
            entry.type === "focus" && (
              <div className={`focus-row${entry.done ? " done" : ""}`} key={entry.id}>
                <label className="tick">
                  <input
                    aria-label={entry.text}
                    type="checkbox"
                    checked={entry.done}
                    onChange={() => toggle(entry.id)}
                  />
                  <Check size={13} />
                </label>
                <button
                  type="button"
                  className={entry.done ? "done" : ""}
                  onClick={() => edit(entry.id)}
                >
                  {entry.text}
                </button>
                <button
                  type="button"
                  aria-label="调整日期"
                  className="grip icon-btn"
                  title="点击修改，或拖到周历"
                  {...handle(entry, () => edit(entry.id))}
                >
                  <GripVertical size={16} />
                </button>
              </div>
            ),
        )}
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
