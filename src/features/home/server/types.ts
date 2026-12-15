import type { ItemKind, TimelineAction } from "@/server/db/schema";

export const MAX_FOCUS_PER_DAY = 3;
export const MAX_FOCUS_TITLE_LEN = 100;
export const MAX_CAPTURE_BODY_LEN = 2000;

export interface FocusDto {
  id: string;
  localDate: string;
  slot: number;
  title: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CaptureDto {
  id: string;
  body: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEventDto {
  id: string;
  itemId: string;
  kind: ItemKind;
  action: TimelineAction;
  occurredAt: string;
  summary: string;
  localDate?: string;
  completed?: boolean;
  archived?: boolean;
  pathId?: string;
  projectId?: string;
}

export interface HydratedLinkTarget {
  id: string;
  kind: ItemKind;
  summary: string;
  localDate?: string;
}

export interface HomeSearchMatch {
  id: string;
  kind:
    | "focus_items"
    | "captures"
    | "learning_paths"
    | "learning_logs"
    | "notes"
    | "papers"
    | "research_questions"
    | "experiments"
    | "projects";
  text: string;
  localDate: string;
  completed?: boolean;
  archived?: boolean;
  updatedAt: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function formatIsoDateInZone(input: number | string | Date, timeZone: string): string {
  const value = typeof input === "string" ? new Date(input) : input;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(value)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function normalizeFocusTitle(raw: unknown): { ok: true; title: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "关注标题不能为空" };
  const title = raw.trim();
  if (!title) return { ok: false, error: "关注标题不能为空" };
  if (title.length > MAX_FOCUS_TITLE_LEN) {
    return { ok: false, error: `关注标题不能超过 ${MAX_FOCUS_TITLE_LEN} 个字符` };
  }
  return { ok: true, title };
}

export function normalizeCaptureBody(raw: unknown): { ok: true; body: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "记录内容不能为空" };
  const body = raw.trim();
  if (!body) return { ok: false, error: "记录内容不能为空" };
  if (body.length > MAX_CAPTURE_BODY_LEN) {
    return { ok: false, error: `记录内容不能超过 ${MAX_CAPTURE_BODY_LEN} 个字符` };
  }
  return { ok: true, body };
}

function zonedMidnightUtc(isoDate: string, timeZone: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const wallAsUtc = (utcMs: number) => {
    const parts = Object.fromEntries(fmt.formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
    return Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
  };

  const targetWall = Date.UTC(y, m - 1, d, 0, 0, 0);
  let guess = targetWall;
  for (let i = 0; i < 2; i++) {
    const diff = wallAsUtc(guess) - targetWall;
    guess -= diff;
  }
  return new Date(guess);
}

export function localDateToUtcRange(
  localDate: string,
  timeZone: string,
): { startUtc: Date; endUtc: Date } {
  const startUtc = zonedMidnightUtc(localDate, timeZone);
  const endUtc = zonedMidnightUtc(shiftIsoDate(localDate, 1), timeZone);
  return { startUtc, endUtc };
}

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}
