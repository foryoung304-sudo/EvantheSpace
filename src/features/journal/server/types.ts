import type { JournalKind } from "@/server/db/schema";

export const MAX_JOURNAL_BODY_LEN = 50_000;
export const MAX_JOURNAL_MOOD_LEN = 40;
export const MAX_JOURNAL_MUSIC_LEN = 160;

export const JOURNAL_MOOD_PRESETS = [
  "平静",
  "开心",
  "专注",
  "充实",
  "感动",
  "灵感",
  "疲惫",
  "失落",
] as const;

export interface JournalPhotoDto {
  id: string;
  originalName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
}

export interface JournalEntryDto {
  id: string;
  kind: JournalKind;
  localDate: string;
  /** Strictly null for locked future letters before server time reaches unlockAt. */
  body: string | null;
  mood: string | null;
  musicTitle: string | null;
  musicArtist: string | null;
  unlockAt: string | null;
  locked: boolean;
  photos: JournalPhotoDto[];
  createdAt: string;
  updatedAt: string;
}

export interface MoodCalendarCellDto {
  localDate: string;
  mood: string;
  entryId: string;
}

export interface JournalOverviewDto {
  entries: JournalEntryDto[];
  moodCalendar: MoodCalendarCellDto[];
  serverNow: string;
}

/**
 * Converts a local calendar date ("YYYY-MM-DD") and time ("HH:MM" or "HH:MM:SS")
 * interpreted in the owner's IANA timeZone into an exact UTC Date (DST-safe).
 */
export function resolveLocalDateTimeToUtc(
  localDate: string,
  localTime: string,
  timeZone: string,
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim());
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localTime.trim());
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] ? Number(timeMatch[3]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  // Validate calendar date rollover (e.g. reject 2026-02-31)
  const probeDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probeDate.getUTCFullYear() !== year ||
    probeDate.getUTCMonth() !== month - 1 ||
    probeDate.getUTCDate() !== day
  ) {
    return null;
  }

  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  function wallClockMsOfUtc(utcMs: number): number {
    const parts = formatter.formatToParts(new Date(utcMs));
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const h = Number(map.hour) === 24 ? 0 : Number(map.hour);
    return Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      h,
      Number(map.minute),
      Number(map.second),
    );
  }

  // Two-pass fixed-point iteration resolves DST transitions accurately.
  let guess = targetWallMs;
  for (let i = 0; i < 3; i++) {
    const observed = wallClockMsOfUtc(guess);
    const diff = targetWallMs - observed;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}
