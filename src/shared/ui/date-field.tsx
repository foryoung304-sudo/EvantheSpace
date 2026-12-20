"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { dayLabel, formatInZone, shift, weekdays, weekOf } from "@/features/home/preview";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function shiftMonth(isoDay: string, delta: number): string {
  const [y, m] = isoDay.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 10);
}

function buildMonthGrid(anchorDay: string): string[] {
  const first = `${anchorDay.slice(0, 8)}01`;
  const start = weekOf(first)[0];
  const nextFirst = shiftMonth(first, 1);
  const lastOfMonth = shift(nextFirst, -1);
  const end = weekOf(lastOfMonth)[6];
  const count =
    1 + Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);
  return Array.from({ length: count }, (_, i) => shift(start, i));
}

export function DateField({
  value,
  onChange,
  ariaLabel,
  placeholder = "YYYY-MM-DD",
  className = "",
  disabled = false,
  required = false,
  min,
  max,
  timeZone = "Asia/Shanghai",
  clearable = false,
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  timeZone?: string;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const todayIso = useMemo(() => formatInZone(Date.now(), timeZone).isoDay, [timeZone]);
  const [viewMonth, setViewMonth] = useState<string>(() =>
    isValidIsoDate(value) ? `${value.slice(0, 8)}01` : `${todayIso.slice(0, 8)}01`,
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (isValidIsoDate(value)) {
      setViewMonth(`${value.slice(0, 8)}01`);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const grid = useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);
  const [year, month] = viewMonth.split("-");

  function selectDay(iso: string) {
    if (min && iso < min) return;
    if (max && iso > max) return;
    onChange(iso);
    setOpen(false);
  }

  return (
    <div ref={wrapRef} className={`date-field${className ? ` ${className}` : ""}`}>
      <input
        type="text"
        inputMode="numeric"
        pattern="\d{4}-\d{2}-\d{2}"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        className="date-field-input"
      />
      {clearable && value && !disabled && (
        <button
          type="button"
          className="date-field-clear"
          aria-label="清除日期"
          onClick={() => onChange("")}
        >
          <X size={13} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="date-field-trigger"
        aria-label="打开日历选择"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        <CalendarDays size={14} aria-hidden="true" />
      </button>

      {open && !disabled && (
        <div id={popoverId} className="date-popover" role="dialog" aria-label="日历选择">
          <div className="date-pop-head">
            <button
              type="button"
              className="date-pop-nav"
              aria-label="上个月"
              onClick={() => setViewMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="date-pop-title">
              {year} 年 {Number(month)} 月
            </span>
            <button
              type="button"
              className="date-pop-nav"
              aria-label="下个月"
              onClick={() => setViewMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="date-pop-weekdays" aria-hidden="true">
            {[1, 2, 3, 4, 5, 6, 0].map((idx) => (
              <span key={idx}>{weekdays[idx]}</span>
            ))}
          </div>

          <div className="date-pop-grid">
            {grid.map((iso) => {
              const outside = iso.slice(5, 7) !== month;
              const isSelected = iso === value;
              const isToday = iso === todayIso;
              const isOutOfBounds = Boolean((min && iso < min) || (max && iso > max));
              return (
                <button
                  key={iso}
                  type="button"
                  className="date-pop-cell"
                  data-outside={outside || undefined}
                  data-selected={isSelected || undefined}
                  data-today={isToday || undefined}
                  disabled={isOutOfBounds}
                  aria-label={dayLabel(iso)}
                  aria-pressed={isSelected}
                  onClick={() => selectDay(iso)}
                >
                  {Number(iso.slice(8))}
                </button>
              );
            })}
          </div>

          <div className="date-pop-foot">
            <button
              type="button"
              className="date-pop-action"
              onClick={() => {
                setViewMonth(`${todayIso.slice(0, 8)}01`);
                selectDay(todayIso);
              }}
            >
              今天
            </button>
            {!required && value && (
              <button
                type="button"
                className="date-pop-action"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                清除
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
