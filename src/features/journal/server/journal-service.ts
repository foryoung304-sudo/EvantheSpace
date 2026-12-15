import crypto from "node:crypto";
import fs from "node:fs";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { isValidIsoDate } from "@/features/home/server/types";
import { normalizeOptionalText, normalizeRequiredText } from "@/features/learning/server/types";
import type { AppDatabase } from "@/server/db";
import { files, JOURNAL_KINDS, type JournalKind, journalEntries } from "@/server/db/schema";
import { isValidUuid, type PrivateFileStore } from "@/server/storage/files";
import {
  type JournalEntryDto,
  type JournalOverviewDto,
  type JournalPhotoDto,
  MAX_JOURNAL_BODY_LEN,
  MAX_JOURNAL_MOOD_LEN,
  MAX_JOURNAL_MUSIC_LEN,
  type MoodCalendarCellDto,
  resolveLocalDateTimeToUtc,
} from "./types";

const JOURNAL_KIND_SET = new Set<string>(JOURNAL_KINDS);

function toJournalDto(
  row: typeof journalEntries.$inferSelect,
  photos: JournalPhotoDto[],
  now: Date,
): JournalEntryDto {
  const isLockedLetter =
    row.kind === "letter" && row.unlockAt !== null && now.getTime() < row.unlockAt.getTime();

  return {
    id: row.id,
    kind: row.kind,
    localDate: row.localDate,
    body: isLockedLetter ? null : row.body,
    mood: row.kind === "diary" ? row.mood : null,
    musicTitle: row.kind === "diary" ? row.musicTitle : null,
    musicArtist: row.kind === "diary" ? row.musicArtist : null,
    unlockAt: row.unlockAt ? row.unlockAt.toISOString() : null,
    locked: isLockedLetter,
    photos: row.kind === "letter" ? [] : photos,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function loadPhotosByEntryIds(
  db: AppDatabase,
  entryIds: string[],
): Promise<Map<string, JournalPhotoDto[]>> {
  const map = new Map<string, JournalPhotoDto[]>();
  if (entryIds.length === 0) return map;

  const rows = await db
    .select({
      id: files.id,
      journalEntryId: files.journalEntryId,
      originalName: files.originalName,
      mediaType: files.mediaType,
      byteSize: files.byteSize,
      sha256: files.sha256,
    })
    .from(files)
    .where(
      and(
        inArray(files.journalEntryId, entryIds),
        eq(files.state, "ready"),
        isNull(files.itemId),
      ),
    )
    .orderBy(asc(files.createdAt));

  for (const r of rows) {
    if (!r.journalEntryId) continue;
    const arr = map.get(r.journalEntryId) ?? [];
    arr.push({
      id: r.id,
      originalName: r.originalName,
      mediaType: r.mediaType,
      byteSize: r.byteSize,
      sha256: r.sha256,
    });
    map.set(r.journalEntryId, arr);
  }
  return map;
}

export async function listJournalEntries(
  db: AppDatabase,
  options?: { kind?: JournalKind; localDate?: string; now?: Date },
): Promise<JournalEntryDto[]> {
  const now = options?.now ?? new Date();
  const filters = [];
  if (options?.kind && JOURNAL_KIND_SET.has(options.kind)) {
    filters.push(eq(journalEntries.kind, options.kind));
  }
  if (options?.localDate && isValidIsoDate(options.localDate)) {
    filters.push(eq(journalEntries.localDate, options.localDate));
  }

  const rows =
    filters.length > 0
      ? await db
          .select()
          .from(journalEntries)
          .where(and(...filters))
          .orderBy(desc(journalEntries.localDate), desc(journalEntries.createdAt), desc(journalEntries.id))
      : await db
          .select()
          .from(journalEntries)
          .orderBy(desc(journalEntries.localDate), desc(journalEntries.createdAt), desc(journalEntries.id));

  const photoMap = await loadPhotosByEntryIds(
    db,
    rows.filter((r) => r.kind !== "letter").map((r) => r.id),
  );
  return rows.map((r) => toJournalDto(r, photoMap.get(r.id) ?? [], now));
}

export async function getJournalEntry(
  db: AppDatabase,
  id: string,
  options?: { now?: Date },
): Promise<JournalEntryDto | null> {
  if (!isValidUuid(id)) return null;
  const now = options?.now ?? new Date();
  const rows = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const photoMap =
    row.kind === "letter" ? new Map<string, JournalPhotoDto[]>() : await loadPhotosByEntryIds(db, [row.id]);
  return toJournalDto(row, photoMap.get(row.id) ?? [], now);
}

export async function getJournalOverview(
  db: AppDatabase,
  options?: { now?: Date },
): Promise<JournalOverviewDto> {
  const now = options?.now ?? new Date();
  const entries = await listJournalEntries(db, { now });

  // Build Mood Calendar strictly inside Journal (never exposed to Home/Timeline)
  const seenDates = new Set<string>();
  const moodCalendar: MoodCalendarCellDto[] = [];
  for (const e of entries) {
    if (e.kind === "diary" && e.mood && !seenDates.has(e.localDate)) {
      seenDates.add(e.localDate);
      moodCalendar.push({ localDate: e.localDate, mood: e.mood, entryId: e.id });
    }
  }

  return {
    entries,
    moodCalendar,
    serverNow: now.toISOString(),
  };
}

export async function createJournalEntry(
  db: AppDatabase,
  input: {
    kind: unknown;
    localDate: unknown;
    body: unknown;
    mood?: unknown;
    musicTitle?: unknown;
    musicArtist?: unknown;
    unlockAt?: unknown;
    unlockLocalDate?: unknown;
    unlockLocalTime?: unknown;
  },
  options: { timeZone: string; now?: Date },
): Promise<{ ok: true; entry: JournalEntryDto } | { ok: false; status: number; error: string }> {
  const now = options.now ?? new Date();

  if (typeof input.kind !== "string" || !JOURNAL_KIND_SET.has(input.kind)) {
    return { ok: false, status: 400, error: "记录类型必须为 diary、idea 或 letter" };
  }
  const kind = input.kind as JournalKind;

  if (typeof input.localDate !== "string" || !isValidIsoDate(input.localDate)) {
    return { ok: false, status: 400, error: "无效的记录日期（需为 YYYY-MM-DD）" };
  }

  const bodyRes = normalizeRequiredText(input.body, "正文内容", MAX_JOURNAL_BODY_LEN);
  if (!bodyRes.ok) return { ok: false, status: 400, error: bodyRes.error };

  let mood: string | null = null;
  let musicTitle: string | null = null;
  let musicArtist: string | null = null;
  let unlockAt: Date | null = null;

  if (kind === "diary") {
    const moodRes = normalizeOptionalText(input.mood, "心情", MAX_JOURNAL_MOOD_LEN);
    if (!moodRes.ok) return { ok: false, status: 400, error: moodRes.error };
    const titleRes = normalizeOptionalText(input.musicTitle, "曲名", MAX_JOURNAL_MUSIC_LEN);
    if (!titleRes.ok) return { ok: false, status: 400, error: titleRes.error };
    const artistRes = normalizeOptionalText(input.musicArtist, "艺人", MAX_JOURNAL_MUSIC_LEN);
    if (!artistRes.ok) return { ok: false, status: 400, error: artistRes.error };
    mood = moodRes.value;
    musicTitle = titleRes.value;
    musicArtist = artistRes.value;
  } else if (kind === "letter") {
    if (typeof input.unlockAt === "string" && input.unlockAt.trim()) {
      const parsed = new Date(input.unlockAt.trim());
      if (Number.isNaN(parsed.getTime())) {
        return { ok: false, status: 400, error: "未来信件的开启时间格式无效" };
      }
      unlockAt = parsed;
    } else if (
      typeof input.unlockLocalDate === "string" &&
      typeof input.unlockLocalTime === "string"
    ) {
      const resolved = resolveLocalDateTimeToUtc(
        input.unlockLocalDate,
        input.unlockLocalTime,
        options.timeZone,
      );
      if (!resolved) {
        return { ok: false, status: 400, error: "未来信件的开启日期或时间无效" };
      }
      unlockAt = resolved;
    } else {
      return { ok: false, status: 400, error: "未来信件必须指定未来的开启时刻" };
    }

    if (unlockAt.getTime() <= now.getTime()) {
      return { ok: false, status: 400, error: "未来信件的开启时刻必须晚于当前服务器时间" };
    }
  }

  const id = crypto.randomUUID();
  const [inserted] = await db
    .insert(journalEntries)
    .values({
      id,
      kind,
      localDate: input.localDate,
      body: bodyRes.value,
      mood,
      musicTitle,
      musicArtist,
      unlockAt,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return { ok: true, entry: toJournalDto(inserted, [], now) };
}

export async function updateJournalEntry(
  db: AppDatabase,
  id: string,
  input: {
    localDate?: unknown;
    body?: unknown;
    mood?: unknown;
    musicTitle?: unknown;
    musicArtist?: unknown;
    expectedUpdatedAt?: unknown;
  },
  options?: { now?: Date },
): Promise<
  | { ok: true; entry: JournalEntryDto }
  | { ok: false; status: number; error: string; latest?: JournalEntryDto }
> {
  if (!isValidUuid(id)) return { ok: false, status: 400, error: "无效的记录标识" };
  const now = options?.now ?? new Date();

  const existingRows = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return { ok: false, status: 404, error: "记录不存在" };

  // Sealed future letters can NEVER be edited (especially before unlockAt).
  if (existing.kind === "letter") {
    const locked = existing.unlockAt !== null && now.getTime() < existing.unlockAt.getTime();
    return {
      ok: false,
      status: 403,
      error: locked ? "未来信件未到开启时间，禁止修改" : "已封存的未来信件不可修改正文",
    };
  }

  if (
    typeof input.expectedUpdatedAt === "string" &&
    input.expectedUpdatedAt.trim() &&
    existing.updatedAt.toISOString() !== input.expectedUpdatedAt.trim()
  ) {
    const photoMap = await loadPhotosByEntryIds(db, [existing.id]);
    return {
      ok: false,
      status: 409,
      error: "检测到其他窗口已修改该记录，请确认最新版本",
      latest: toJournalDto(existing, photoMap.get(existing.id) ?? [], now),
    };
  }

  let nextLocalDate = existing.localDate;
  if (input.localDate !== undefined) {
    if (typeof input.localDate !== "string" || !isValidIsoDate(input.localDate)) {
      return { ok: false, status: 400, error: "无效的记录日期" };
    }
    nextLocalDate = input.localDate;
  }

  let nextBody = existing.body;
  if (input.body !== undefined) {
    const bodyRes = normalizeRequiredText(input.body, "正文内容", MAX_JOURNAL_BODY_LEN);
    if (!bodyRes.ok) return { ok: false, status: 400, error: bodyRes.error };
    nextBody = bodyRes.value;
  }

  let nextMood = existing.mood;
  let nextMusicTitle = existing.musicTitle;
  let nextMusicArtist = existing.musicArtist;
  if (existing.kind === "diary") {
    if (input.mood !== undefined) {
      const moodRes = normalizeOptionalText(input.mood, "心情", MAX_JOURNAL_MOOD_LEN);
      if (!moodRes.ok) return { ok: false, status: 400, error: moodRes.error };
      nextMood = moodRes.value;
    }
    if (input.musicTitle !== undefined) {
      const tRes = normalizeOptionalText(input.musicTitle, "曲名", MAX_JOURNAL_MUSIC_LEN);
      if (!tRes.ok) return { ok: false, status: 400, error: tRes.error };
      nextMusicTitle = tRes.value;
    }
    if (input.musicArtist !== undefined) {
      const aRes = normalizeOptionalText(input.musicArtist, "艺人", MAX_JOURNAL_MUSIC_LEN);
      if (!aRes.ok) return { ok: false, status: 400, error: aRes.error };
      nextMusicArtist = aRes.value;
    }
  }

  const [updated] = await db
    .update(journalEntries)
    .set({
      localDate: nextLocalDate,
      body: nextBody,
      mood: nextMood,
      musicTitle: nextMusicTitle,
      musicArtist: nextMusicArtist,
      updatedAt: now,
    })
    .where(eq(journalEntries.id, id))
    .returning();

  const photoMap = await loadPhotosByEntryIds(db, [updated.id]);
  return { ok: true, entry: toJournalDto(updated, photoMap.get(updated.id) ?? [], now) };
}

export async function deleteJournalEntry(
  db: AppDatabase,
  id: string,
  store: PrivateFileStore,
  options?: { now?: Date },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!isValidUuid(id)) return { ok: false, status: 400, error: "无效的记录标识" };
  const now = options?.now ?? new Date();

  const existingRows = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return { ok: false, status: 404, error: "记录不存在" };

  // Locked future letters CANNOT be deleted before unlockAt!
  if (
    existing.kind === "letter" &&
    existing.unlockAt !== null &&
    now.getTime() < existing.unlockAt.getTime()
  ) {
    return { ok: false, status: 403, error: "未来信件未到开启时间，禁止删除" };
  }

  const detachedFiles = await db.transaction(async (tx) => {
    const attached = await tx
      .select({ id: files.id, storageKey: files.storageKey })
      .from(files)
      .where(eq(files.journalEntryId, id));

    if (attached.length > 0) {
      await tx
        .update(files)
        .set({
          state: "pending_delete",
          itemId: null,
          journalEntryId: null,
          updatedAt: now,
        })
        .where(eq(files.journalEntryId, id));
    }

    await tx.delete(journalEntries).where(eq(journalEntries.id, id));
    return attached;
  });

  // Unlink physical files after commit (failure remains pending_delete for retry)
  for (const f of detachedFiles) {
    try {
      const fullPath = store.resolvePath(f.storageKey);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      await db.delete(files).where(and(eq(files.id, f.id), eq(files.state, "pending_delete")));
    } catch {
      // Leave pending_delete row for retry via purgePendingDeletes.
    }
  }

  return { ok: true };
}
