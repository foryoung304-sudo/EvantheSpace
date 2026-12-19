import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FocusDto } from "@/features/home/server/types";
import { dayLabel, hasFocusSpace, shift, weekday, weekdays, weekOf } from "./preview";

function moveMonth(day: string, delta: number) {
  const date = new Date(`${day}T00:00:00Z`);
  const n = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + delta + 1, 0);
  date.setUTCDate(Math.min(n, date.getUTCDate()));
  return date.toISOString().slice(0, 10);
}

function monthDays(day: string) {
  const first = `${day.slice(0, 8)}01`;
  const start = weekOf(first)[0];
  const end = weekOf(shift(moveMonth(first, 1), -1))[6];
  return Array.from(
    { length: 1 + (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 },
    (_, i) => shift(start, i),
  );
}

export function Calendar({
  today,
  day,
  focusItems,
  select,
  target,
  dragging,
  loading = false,
}: {
  today: string;
  day: string;
  focusItems: FocusDto[];
  select: (day: string) => void;
  target: string;
  dragging: boolean;
  loading?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [direction, setDirection] = useState(1);
  const [viewAnchor, setViewAnchor] = useState(day);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (day) setViewAnchor(day);
  }, [day]);

  const activeAnchor = viewAnchor || day;
  const dates = activeAnchor ? (expanded ? monthDays(activeAnchor) : weekOf(activeAnchor)) : [];
  const [year, month] = activeAnchor.split("-");
  const period = expanded ? "月" : "周";

  function page(by: number) {
    if (!activeAnchor) return;
    setDirection(by);
    // Flip calendar view without hijacking the currently selected day.
    setViewAnchor(expanded ? moveMonth(activeAnchor, by) : shift(activeAnchor, by * 7));
  }

  function pick(d: string) {
    setViewAnchor(d);
    select(d);
    if (expanded) focusDay(d);
    setExpanded(false);
  }

  function focusDay(d: string) {
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(`[data-date="${d}"]`)?.focus(),
    );
  }

  return (
    <section className="planner" aria-label="日历" aria-busy={loading}>
      <div className="calendar-tools">
        <button
          type="button"
          className="month"
          aria-label={expanded ? "收起月历" : "展开月历"}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <em>{month ? Number(month) : "–"}</em>
          <span>月</span>
          <small>{year}</small>
          <ChevronDown />
        </button>

        <div className="turn">
          {loading && <span className="sync-tag">同步中…</span>}
          <button
            type="button"
            className="icon-btn"
            aria-label={`上一${period}`}
            onClick={() => page(-1)}
          >
            <ChevronLeft />
          </button>
          <button type="button" className="today-btn" onClick={() => pick(today)}>
            今天
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={`下一${period}`}
            onClick={() => page(1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>

      <div className="binding" data-expanded={expanded} data-dragging={dragging}>
        <div
          className="week"
          data-direction={direction}
          key={expanded ? activeAnchor.slice(0, 7) : dates[0]}
          onPointerDown={(e) => {
            suppressClick.current = false;
            if (e.isPrimary && e.button === 0) gesture.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerCancel={() => {
            gesture.current = null;
          }}
          onPointerUp={(e) => {
            const g = gesture.current;
            gesture.current = null;
            if (!g) return;
            const dx = e.clientX - g.x;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - g.y) * 1.5) {
              suppressClick.current = true;
              page(dx < 0 ? 1 : -1);
            }
          }}
        >
          {dates.map((d, i) => {
            const items = focusItems
              .filter((item) => item.localDate === d)
              .sort((a, b) => a.slot - b.slot);
            return (
              <button
                key={d}
                type="button"
                data-date={d}
                data-outside={d.slice(5, 7) !== month}
                data-drop={target === d ? (hasFocusSpace(focusItems, d) ? "yes" : "full") : undefined}
                aria-pressed={d === day}
                aria-current={d === today ? "date" : undefined}
                aria-label={dayLabel(d)}
                title={dayLabel(d)}
                onClick={(e) => {
                  if (!e.detail || !suppressClick.current) pick(d);
                }}
                onKeyDown={(e) => {
                  const jump = (
                    { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -7, ArrowDown: 7 } as Record<
                      string,
                      number
                    >
                  )[e.key];
                  if (!jump) return;
                  e.preventDefault();
                  const next = shift(d, jump);
                  setDirection(Math.sign(jump));
                  select(next);
                  focusDay(next);
                }}
              >
                {i < 7 && <span className="weekday">周{weekdays[weekday(d)]}</span>}
                <span className="number">
                  {Number(d.slice(-2))}
                  {d === day && (
                    <svg aria-hidden="true" viewBox="0 0 116 88" fill="none">
                      <path
                        pathLength="1"
                        d="M88 13C54 -2 10 17 8 47C6 75 45 86 78 75C108 64 114 37 97 20C81 5 42 9 20 25"
                      />
                      <path pathLength="1" d="M14 37C3 68 38 87 74 76C108 65 112 34 95 21" />
                    </svg>
                  )}
                </span>
                <span className="marks">
                  {items.map((item) => (
                    <i key={item.id} data-done={Boolean(item.completedAt)} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
