"use client";

import {
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  House,
  ImagePlus,
  Lightbulb,
  Lock,
  LogOut,
  Mail,
  MailOpen,
  Maximize2,
  Music,
  Notebook,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { dayLabel, formatInZone, shift, weekdays, weekOf } from "@/features/home/preview";
import { type LightboxItem, PhotoLightbox } from "@/features/journal/photo-lightbox";
import {
  JOURNAL_MOOD_PRESETS,
  type JournalEntryDto,
  type JournalOverviewDto,
} from "@/features/journal/server/types";
import { formatBytes } from "@/shared/ui/attachment-tray";
import { DateField } from "@/shared/ui/date-field";
import { Modal } from "@/shared/ui/modal";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";
import { useSpaceTheme } from "@/shared/ui/theme-provider";

type JournalTab = "diary" | "idea" | "letter" | "gallery";
type GalleryFilter = "all" | "photo" | "video";

const JOURNAL_MEDIA_ACCEPT =
  "image/png,image/jpeg,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime,.mov,.m4v,.mp4,.webm,.avif,.gif";

function isVideoMime(mediaType: string): boolean {
  return mediaType.startsWith("video/");
}

type JournalModal =
  | null
  | { kind: "newDiary" }
  | { kind: "editDiary"; entry: JournalEntryDto }
  | { kind: "newIdea" }
  | { kind: "editIdea"; entry: JournalEntryDto }
  | { kind: "newLetter" };

function formatUnlockMoment(iso: string, timeZone: string): string {
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
  } catch {
    return iso;
  }
}

const MOOD_TONE_COLOR: Record<string, string> = {
  平静: "var(--toolbox)",
  充实: "var(--learning)",
  开心: "var(--home)",
  期待: "var(--home)",
  思考: "var(--research)",
  疲惫: "var(--muted)",
  低落: "var(--projects)",
};

function moodTone(mood: string): string {
  return MOOD_TONE_COLOR[mood] ?? "var(--journal)";
}

function shiftJournalMonth(isoMonthFirst: string, delta: number): string {
  const [y, m] = isoMonthFirst.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 10);
}

function buildJournalMonthGrid(isoMonthFirst: string): string[] {
  const start = weekOf(isoMonthFirst)[0];
  const lastDay = shift(shiftJournalMonth(isoMonthFirst, 1), -1);
  const end = weekOf(lastDay)[6];
  const count =
    1 + Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);
  return Array.from({ length: count }, (_, i) => shift(start, i));
}

export function JournalWorkspace({
  initialOverview,
  timeZone,
  today,
}: {
  initialOverview: JournalOverviewDto;
  timeZone: string;
  today: string;
}) {
  const { dark, toggleDark } = useSpaceTheme();
  const [tab, setTab] = useState<JournalTab>("diary");
  const [entries, setEntries] = useState(initialOverview.entries);
  const [moodCalendar, setMoodCalendar] = useState(initialOverview.moodCalendar);
  const [moodMonth, setMoodMonth] = useState(() => `${today.slice(0, 8)}01`);
  const [dateFilter, setDateFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialOverview.entries.find((e) => e.kind === "diary")?.id ?? null,
  );
  const [modal, setModal] = useState<JournalModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadingMediaText, setUploadingMediaText] = useState<string | null>(null);
  const [dragOverMedia, setDragOverMedia] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<GalleryFilter>("all");
  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3400);
    return () => window.clearTimeout(id);
  }, [notice]);

  const handleUnauthorized = useCallback(() => {
    window.location.assign("/login");
  }, []);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/journal/overview", { cache: "no-store" });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as Partial<JournalOverviewDto>;
    if (!res.ok || !data.entries || !data.moodCalendar) return;
    setEntries(data.entries);
    setMoodCalendar(data.moodCalendar);
  }, [handleUnauthorized]);

  const diaryEntries = entries.filter(
    (e) => e.kind === "diary" && (!dateFilter || e.localDate === dateFilter),
  );
  const ideaEntries = entries.filter((e) => e.kind === "idea");
  const letterEntries = entries.filter((e) => e.kind === "letter");

  const galleryItems = useMemo<LightboxItem[]>(() => {
    const out: LightboxItem[] = [];
    for (const entry of entries) {
      if (entry.kind === "letter") continue;
      for (const media of entry.photos) {
        out.push({
          media,
          entryId: entry.id,
          entryDate: entry.localDate,
          entryMood: entry.mood,
        });
      }
    }
    return out;
  }, [entries]);

  const filteredGalleryItems = useMemo(() => {
    if (galleryFilter === "photo") return galleryItems.filter((g) => !isVideoMime(g.media.mediaType));
    if (galleryFilter === "video") return galleryItems.filter((g) => isVideoMime(g.media.mediaType));
    return galleryItems;
  }, [galleryItems, galleryFilter]);

  const currentList =
    tab === "diary" ? diaryEntries : tab === "idea" ? ideaEntries : letterEntries;

  const activeEntry =
    currentList.find((e) => e.id === selectedId) ?? currentList[0] ?? null;

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    handleUnauthorized();
  }

  async function handleDeleteEntry(entry: JournalEntryDto) {
    const res = await fetch(`/api/journal/entries/${encodeURIComponent(entry.id)}`, {
      method: "DELETE",
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice(data.error || "删除失败");
      return;
    }
    await refresh();
    setNotice("已删除记录及其私密照片");
  }

  async function uploadMediaBatch(entryId: string, list: FileList | File[]) {
    const filesArr = Array.from(list);
    if (filesArr.length === 0 || uploadingMediaText) return;
    let okCount = 0;
    let lastError: string | null = null;
    try {
      for (let i = 0; i < filesArr.length; i++) {
        const file = filesArr[i];
        setUploadingMediaText(`校验上传 ${i + 1}/${filesArr.length}…`);
        const form = new FormData();
        form.set("journalEntryId", entryId);
        form.set("file", file);
        const res = await fetch("/api/journal/files", {
          method: "POST",
          body: form,
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          lastError = `${file.name}：${data.error || "上传失败"}`;
        } else {
          okCount++;
        }
      }
      await refresh();
      if (lastError && okCount > 0) {
        setNotice(`已存入 ${okCount} 个媒体文件；部分失败（${lastError}）`);
      } else if (lastError) {
        setNotice(lastError);
      } else if (okCount > 0) {
        setNotice(okCount === 1 ? "已存入私有存储并通过校验" : `已存入 ${okCount} 个照片/视频原件`);
      }
    } finally {
      setUploadingMediaText(null);
    }
  }

  function handleUploadPhoto(entryId: string, e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (selected && selected.length > 0) {
      void uploadMediaBatch(entryId, selected);
    }
    e.target.value = "";
  }

  function handleDropMedia(entryId: string, e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setDragOverMedia(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void uploadMediaBatch(entryId, e.dataTransfer.files);
    }
  }

  async function handleDeletePhoto(photoId: string) {
    const res = await fetch(`/api/journal/files/${encodeURIComponent(photoId)}`, {
      method: "DELETE",
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    if (!res.ok) {
      setNotice("移除照片失败");
      return;
    }
    await refresh();
    setNotice("已移除照片原件");
  }

  const formatted = now !== null ? formatInZone(now, timeZone) : null;
  const moodByDate = useMemo(
    () => new Map(moodCalendar.map((c) => [c.localDate, c])),
    [moodCalendar],
  );
  const diaryByDate = useMemo(() => {
    const map = new Map<string, JournalEntryDto>();
    for (const e of entries) {
      if (e.kind === "diary" && !map.has(e.localDate)) map.set(e.localDate, e);
    }
    return map;
  }, [entries]);
  const moodGrid = useMemo(() => buildJournalMonthGrid(moodMonth), [moodMonth]);
  const [moodYear, moodMon] = moodMonth.split("-");

  return (
    <div id="home" className="space-shell journal-shell" data-theme={dark ? "night" : "day"}>
      <SpaceRail
        active="journal"
        dark={dark}
        timeZone={timeZone}
        onToggleDark={toggleDark}
      />

      <main>
        <header className="mast">
          <div className="mast-brand">
            <span className="mast-logo" aria-hidden="true">
              <BrandMark size={22} />
            </span>
            <div className="brand">
              <em>Evanthe</em> SPACE
            </div>
          </div>

          <span className="badge" style={{ borderColor: "var(--journal)", color: "var(--journal)" }}>
            <Notebook size={12} aria-hidden="true" />
            <span>JOURNAL · 独立私密空间</span>
          </span>

          <Link href="/" className="search-btn back-home-btn" aria-label="返回首页" title="返回首页">
            <House size={14} aria-hidden="true" />
            <span>返回首页</span>
          </Link>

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
            {formatted && (
              <span>
                {dayLabel(formatted.isoDay)} · {formatted.weekName}
              </span>
            )}
            <time dateTime={formatted?.time ?? ""}>{formatted?.time ?? "--:--"}</time>
            <span className="lock">
              <Lock size={12} aria-hidden="true" />
              永不进入首页与时间线
            </span>
          </div>
        </header>

        <section className="room-hero journal-hero">
          <div className="kicker" style={{ color: "var(--journal)" }}>
            06 · JOURNAL · A LITTLE NOTE TO MYSELF
          </div>
          <h1>
            <span className="greet">Journal</span>
            <span className="thin">
              在昨天与明天之间，安静保存<span style={{ color: "var(--journal)" }}>生活</span>。
            </span>
          </h1>
          <p className="room-lead">
            独立于日常工作台与全局时间线的私密房间。心情日记、临时灵感、私有照片与按服务器时间启封的未来信件，只在这里安静生长。
          </p>

          <div className="room-bar">
            <div className="seg-tabs" role="tablist" aria-label="日记空间视图">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "diary"}
                onClick={() => {
                  setTab("diary");
                  setSelectedId(entries.find((e) => e.kind === "diary")?.id ?? null);
                }}
              >
                日记 ({entries.filter((e) => e.kind === "diary").length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "idea"}
                onClick={() => {
                  setTab("idea");
                  setSelectedId(ideaEntries[0]?.id ?? null);
                }}
              >
                灵感 ({ideaEntries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "letter"}
                onClick={() => {
                  setTab("letter");
                  setSelectedId(letterEntries[0]?.id ?? null);
                }}
              >
                未来信件 ({letterEntries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "gallery"}
                onClick={() => setTab("gallery")}
              >
                摄影集 ({galleryItems.length})
              </button>
            </div>

            <div className="room-bar-actions">
              {(tab === "diary" || tab === "gallery") && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newDiary" })}
                >
                  <Plus size={14} />
                  写一篇日记
                </button>
              )}
              {tab === "idea" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newIdea" })}
                >
                  <Plus size={14} />
                  记一条灵感
                </button>
              )}
              {tab === "letter" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ kind: "newLetter" })}
                >
                  <Mail size={14} />
                  写给未来的信
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Mood Calendar Grid (inside Diary tab only) */}
        {tab === "diary" && (
          <section className="panel-card mood-strip" aria-label="心情日历">
            <div className="pane-bar">
              <div className="mood-head-left">
                <span className="kicker" style={{ color: "var(--journal)" }}>
                  <CalendarDays size={13} aria-hidden="true" /> MOOD CALENDAR · 心情月历
                </span>
                <div className="mood-month-nav">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="上个月"
                    onClick={() => setMoodMonth((m) => shiftJournalMonth(m, -1))}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="mood-month-label mono">
                    {moodYear} 年 {Number(moodMon)} 月
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="下个月"
                    onClick={() => setMoodMonth((m) => shiftJournalMonth(m, 1))}
                  >
                    <ChevronRight size={14} />
                  </button>
                  {moodMonth !== `${today.slice(0, 8)}01` && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setMoodMonth(`${today.slice(0, 8)}01`)}
                    >
                      本月
                    </button>
                  )}
                </div>
              </div>
              <div className="mood-filter-row">
                <DateField
                  ariaLabel="按日期筛选日记"
                  className="compact-date-field"
                  value={dateFilter}
                  onChange={(next) => {
                    setDateFilter(next);
                    if (/^\d{4}-\d{2}-\d{2}$/.test(next)) {
                      setMoodMonth(`${next.slice(0, 8)}01`);
                    }
                  }}
                  timeZone={timeZone}
                  clearable
                />
                {dateFilter && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setDateFilter("")}
                  >
                    全部日期
                  </button>
                )}
              </div>
            </div>

            <div className="mood-cal-weekdays" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6, 0].map((idx) => (
                <span key={idx}>周{weekdays[idx]}</span>
              ))}
            </div>
            <div className="mood-cal-grid">
              {moodGrid.map((iso) => {
                const outside = iso.slice(5, 7) !== moodMon;
                const cell = moodByDate.get(iso);
                const diary = diaryByDate.get(iso);
                const activeDay = dateFilter === iso;
                const isToday = iso === today;
                const tone = cell ? moodTone(cell.mood) : diary ? "var(--journal)" : undefined;
                return (
                  <button
                    key={iso}
                    type="button"
                    className={`mood-cal-day${activeDay ? " active" : ""}${cell || diary ? " has-entry" : ""}`}
                    style={tone ? ({ "--mood-c": tone } as React.CSSProperties) : undefined}
                    data-outside={outside || undefined}
                    data-today={isToday || undefined}
                    aria-label={
                      cell
                        ? `${dayLabel(iso)} · ${cell.mood}`
                        : diary
                          ? `${dayLabel(iso)} · 有日记`
                          : dayLabel(iso)
                    }
                    aria-pressed={activeDay}
                    title={cell ? `${iso} · ${cell.mood}` : diary ? `${iso} · 有日记` : iso}
                    onClick={() => {
                      if (cell || diary) {
                        setDateFilter((prev) => (prev === iso ? "" : iso));
                        setSelectedId(cell?.entryId ?? diary?.id ?? null);
                      } else if (!outside) {
                        setDateFilter((prev) => (prev === iso ? "" : iso));
                      }
                    }}
                  >
                    <span className="mood-cal-num">{Number(iso.slice(8))}</span>
                    {cell ? (
                      <span className="mood-cal-tag">{cell.mood}</span>
                    ) : diary ? (
                      <i className="mood-cal-dot" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {moodCalendar.length > 0 && (
              <div className="mood-cells">
                {moodCalendar.slice(0, 8).map((cell) => (
                  <button
                    key={cell.localDate}
                    type="button"
                    className={`mood-cell${dateFilter === cell.localDate ? " active" : ""}`}
                    style={{ "--mood-c": moodTone(cell.mood) } as React.CSSProperties}
                    onClick={() => {
                      setMoodMonth(`${cell.localDate.slice(0, 8)}01`);
                      setDateFilter((prev) => (prev === cell.localDate ? "" : cell.localDate));
                      setSelectedId(cell.entryId);
                    }}
                  >
                    <span className="mono">{cell.localDate.slice(5)}</span>
                    <b>{cell.mood}</b>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Photography & Video Gallery Tab (strictly inside Journal) */}
        {tab === "gallery" && (
          <section className="panel-card gallery-shell" aria-label="私人摄影集">
            <div className="pane-bar">
              <span className="kicker" style={{ color: "var(--journal)" }}>
                <Camera size={12} aria-hidden="true" /> PRIVATE DARKROOM · 私人摄影与影像集（
                {filteredGalleryItems.length}）
              </span>
              <fieldset className="gallery-filter-row" aria-label="筛选媒体类型">
                <button
                  type="button"
                  className={`mood-preset${galleryFilter === "all" ? " active" : ""}`}
                  onClick={() => setGalleryFilter("all")}
                >
                  全部 ({galleryItems.length})
                </button>
                <button
                  type="button"
                  className={`mood-preset${galleryFilter === "photo" ? " active" : ""}`}
                  onClick={() => setGalleryFilter("photo")}
                >
                  照片 ({galleryItems.filter((g) => !isVideoMime(g.media.mediaType)).length})
                </button>
                <button
                  type="button"
                  className={`mood-preset${galleryFilter === "video" ? " active" : ""}`}
                  onClick={() => setGalleryFilter("video")}
                >
                  视频 ({galleryItems.filter((g) => isVideoMime(g.media.mediaType)).length})
                </button>
              </fieldset>
            </div>

            {filteredGalleryItems.length === 0 ? (
              <div className="empty-card">
                <Camera size={22} aria-hidden="true" />
                <p>
                  还没有私密照片或视频。写日记或灵感时可以直接附带相机照片（JPEG / PNG / WebP /
                  AVIF）与短视频（MP4 / WebM / MOV），原比例保存并在灯箱里查看 EXIF 拍摄参数。
                </p>
              </div>
            ) : (
              <div className="journal-gallery-grid">
                {filteredGalleryItems.map((item, idx) => {
                  const video = isVideoMime(item.media.mediaType);
                  const url = `/api/journal/files/${encodeURIComponent(item.media.id)}?inline=1`;
                  return (
                    <figure
                      key={item.media.id}
                      className={`journal-photo-card gallery-card${video ? " is-video" : ""}`}
                    >
                      {video ? (
                        <video src={url} controls playsInline preload="metadata" className="journal-video">
                          <track kind="captions" />
                        </video>
                      ) : (
                        <button
                          type="button"
                          className="photo-trigger"
                          aria-label={`灯箱查看 ${item.media.originalName}`}
                          onClick={() => setLightbox({ items: filteredGalleryItems, index: idx })}
                        >
                          <img src={url} alt={item.media.originalName} loading="lazy" />
                        </button>
                      )}
                      <figcaption>
                        <button
                          type="button"
                          className="link-btn gallery-date-jump mono"
                          onClick={() => {
                            const parent = entries.find((e) => e.id === item.entryId);
                            if (parent && parent.kind !== "letter") {
                              setDateFilter("");
                              setTab(parent.kind);
                              setSelectedId(parent.id);
                            }
                          }}
                        >
                          {item.entryDate}
                          {item.entryMood ? ` · ${item.entryMood}` : ""}
                        </button>
                        <span className="excerpt" title={item.media.originalName}>
                          {item.media.originalName}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`灯箱查看 ${item.media.originalName}`}
                          title="灯箱查看"
                          onClick={() => setLightbox({ items: filteredGalleryItems, index: idx })}
                        >
                          <Maximize2 size={13} />
                        </button>
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Main Split View */}
        {tab !== "gallery" && (
        <section className="learning-split" aria-label="私密记录列表">
          <div className="learning-list">
            {currentList.length === 0 ? (
              <div className="panel-card empty-card">
                {tab === "diary" && <Notebook size={20} aria-hidden="true" />}
                {tab === "idea" && <Lightbulb size={20} aria-hidden="true" />}
                {tab === "letter" && <Mail size={20} aria-hidden="true" />}
                <p>
                  {tab === "diary"
                    ? dateFilter
                      ? `${dateFilter} 还没有日记。`
                      : "这里还没有日记。可以记录今天的心情、在听的歌，或一个普通但开心的下午。"
                    : tab === "idea"
                      ? "还没有临时灵感。随时记下闪过的念头，不设分类与压力。"
                      : "还没有写给未来的信。封存后服务器会在约定时刻前严格保密正文。"}
                </p>
              </div>
            ) : (
              currentList.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`learn-item-card journal-card${activeEntry?.id === entry.id ? " active" : ""}`}
                  onClick={() => setSelectedId(entry.id)}
                >
                  <div className="learn-item-top">
                    <span className="mono">{entry.localDate}</span>
                    {entry.kind === "diary" && entry.mood && (
                      <span className="mood-pill">{entry.mood}</span>
                    )}
                    {entry.kind === "letter" && (
                      <span className={`state-chip ${entry.locked ? "state-planned" : "state-succeeded"}`}>
                        {entry.locked ? "封存中" : "已启封"}
                      </span>
                    )}
                  </div>
                  {entry.kind === "letter" && entry.locked ? (
                    <p className="learn-item-sub">
                      <Lock size={12} aria-hidden="true" style={{ display: "inline", marginRight: 4 }} />
                      将于 {entry.unlockAt ? formatUnlockMoment(entry.unlockAt, timeZone) : "约定时刻"} 开启
                    </p>
                  ) : (
                    <p className="learn-item-sub">{entry.body}</p>
                  )}
                  <span className="learn-item-meta">
                    {entry.kind === "diary" && (
                      <>
                        {entry.musicTitle ? `♫ ${entry.musicTitle}` : "无音乐记录"}
                        {entry.photos.length > 0 ? ` · ${entry.photos.length} 张照片` : ""}
                      </>
                    )}
                    {entry.kind === "idea" && (
                      <>灵感片段{entry.photos.length > 0 ? ` · ${entry.photos.length} 张图片` : ""}</>
                    )}
                    {entry.kind === "letter" &&
                      (entry.locked ? "正文已由服务端封存" : "可展开阅读")}
                  </span>
                </button>
              ))
            )}
          </div>

          {activeEntry && (
            <section className="panel-card learning-detail" aria-label="记录详情">
              {activeEntry.kind === "letter" && activeEntry.locked ? (
                <div className="sealed-capsule" data-testid="sealed-letter-view">
                  <div className="wax-seal" aria-hidden="true">
                    <Lock size={22} />
                  </div>
                  <div className="kicker" style={{ color: "var(--journal)" }}>
                    TIME CAPSULE · 封存保护中
                  </div>
                  <h2>写给未来的信</h2>
                  <p className="sealed-date">
                    开启时刻：
                    <strong className="mono">
                      {activeEntry.unlockAt
                        ? formatUnlockMoment(activeEntry.unlockAt, timeZone)
                        : ""}
                    </strong>
                    （{timeZone}）
                  </p>
                  <p className="hint" style={{ maxWidth: 420 }}>
                    在服务器时间到达约定时刻前，服务端不会返回信件正文，且不允许提前查看、修改或删除。修改本机设备时间无效。
                  </p>
                </div>
              ) : (
                <>
                  <div className="detail-head">
                    <div>
                      <div className="kicker" style={{ color: "var(--journal)" }}>
                        {activeEntry.kind === "diary"
                          ? `DIARY · ${activeEntry.localDate}`
                          : activeEntry.kind === "idea"
                            ? `IDEA · ${activeEntry.localDate}`
                            : `TIME CAPSULE · 已启封`}
                      </div>
                      <h2>
                        {activeEntry.kind === "diary"
                          ? dayLabel(activeEntry.localDate)
                          : activeEntry.kind === "idea"
                            ? "灵感记录"
                            : "来自过去的一封信"}
                      </h2>
                      <div className="journal-meta-row">
                        {activeEntry.mood && <span className="mood-pill">{activeEntry.mood}</span>}
                        {activeEntry.musicTitle && (
                          <span className="music-chip">
                            <Music size={12} aria-hidden="true" />
                            {activeEntry.musicTitle}
                            {activeEntry.musicArtist ? ` — ${activeEntry.musicArtist}` : ""}
                          </span>
                        )}
                        {activeEntry.kind === "letter" && activeEntry.unlockAt && (
                          <span className="music-chip">
                            <MailOpen size={12} aria-hidden="true" />
                            于 {formatUnlockMoment(activeEntry.unlockAt, timeZone)} 启封
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="room-bar-actions">
                      {activeEntry.kind !== "letter" && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            setModal(
                              activeEntry.kind === "diary"
                                ? { kind: "editDiary", entry: activeEntry }
                                : { kind: "editIdea", entry: activeEntry },
                            )
                          }
                        >
                          <Pencil size={14} />
                          编辑
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        aria-label="删除记录"
                        onClick={() => void handleDeleteEntry(activeEntry)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="note-body-view journal-prose">{activeEntry.body}</div>

                  {/* Private Photos & Videos (diary & idea only, never letter) */}
                  {activeEntry.kind !== "letter" && (
                    <section
                      aria-label="私有照片与视频"
                      className={`link-picker-box${dragOverMedia ? " drag-over" : ""}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverMedia(true);
                      }}
                      onDragLeave={() => setDragOverMedia(false)}
                      onDrop={(e) => handleDropMedia(activeEntry.id, e)}
                    >
                      <div className="pane-bar">
                        <span className="kicker">
                          <Sparkles size={12} aria-hidden="true" /> 私有照片与视频（
                          {activeEntry.photos.length}）
                        </span>
                        <label className="btn" style={{ cursor: "pointer" }}>
                          <ImagePlus size={14} />
                          {uploadingMediaText ?? "添加照片 / 视频"}
                          <input
                            type="file"
                            multiple
                            accept={JOURNAL_MEDIA_ACCEPT}
                            aria-label="上传私密照片"
                            style={{ display: "none" }}
                            disabled={!!uploadingMediaText}
                            onChange={(e) => handleUploadPhoto(activeEntry.id, e)}
                          />
                        </label>
                      </div>

                      {activeEntry.photos.length === 0 ? (
                        <p className="hint mt-2">
                          支持多选或直接拖入照片（PNG / JPEG / WebP / AVIF，≤ 50 MiB）与视频（MP4 /
                          WebM / MOV，≤ 200 MiB）；照片按原比例保存并支持灯箱读取 EXIF。
                        </p>
                      ) : (
                        <div className="journal-photos">
                          {activeEntry.photos.map((photo, idx) => {
                            const video = isVideoMime(photo.mediaType);
                            const mediaUrl = `/api/journal/files/${encodeURIComponent(photo.id)}?inline=1`;
                            const entryLightboxItems: LightboxItem[] = activeEntry.photos.map((m) => ({
                              media: m,
                              entryId: activeEntry.id,
                              entryDate: activeEntry.localDate,
                              entryMood: activeEntry.mood,
                            }));
                            return (
                              <figure
                                key={photo.id}
                                className={`journal-photo-card${video ? " is-video" : ""}`}
                              >
                                {video ? (
                                  <video
                                    src={mediaUrl}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className="journal-video"
                                  >
                                    <track kind="captions" />
                                  </video>
                                ) : (
                                  <button
                                    type="button"
                                    className="photo-trigger"
                                    aria-label={`放大查看 ${photo.originalName}`}
                                    onClick={() =>
                                      setLightbox({ items: entryLightboxItems, index: idx })
                                    }
                                  >
                                    <img
                                      src={mediaUrl}
                                      alt={photo.originalName}
                                      loading="lazy"
                                    />
                                  </button>
                                )}
                                <figcaption>
                                  <span className="excerpt" title={photo.originalName}>
                                    {video && <Film size={12} aria-hidden="true" />}{" "}
                                    {photo.originalName}
                                  </span>
                                  <span className="mono media-size">{formatBytes(photo.byteSize)}</span>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label={`灯箱查看 ${photo.originalName}`}
                                    title="灯箱查看"
                                    onClick={() =>
                                      setLightbox({ items: entryLightboxItems, index: idx })
                                    }
                                  >
                                    <Maximize2 size={13} />
                                  </button>
                                  <a
                                    href={`/api/journal/files/${encodeURIComponent(photo.id)}`}
                                    download={photo.originalName}
                                    className="icon-btn"
                                    aria-label={`下载 ${photo.originalName}`}
                                    title="下载原件"
                                  >
                                    <Download size={13} />
                                  </a>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label={`移除照片 ${photo.originalName}`}
                                    onClick={() => void handleDeletePhoto(photo.id)}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </figcaption>
                              </figure>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </section>
          )}
        </section>
        )}

        <footer className="site-footer">
          <span>EVANTHE SPACE · JOURNAL</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>独立私密空间 · 摄影集 · 未来信件</span>
        </footer>
      </main>

      <div role="status" className="message">
        {notice && <div>{notice}</div>}
      </div>

      {(modal?.kind === "newDiary" || modal?.kind === "editDiary") && (
        <DiaryEditorModal
          entry={modal.kind === "editDiary" ? modal.entry : null}
          defaultDate={today}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSaved={async (saved) => {
            await refresh();
            setTab("diary");
            setSelectedId(saved.id);
            setNotice(modal.kind === "editDiary" ? "已更新日记" : "已保存日记");
          }}
        />
      )}

      {(modal?.kind === "newIdea" || modal?.kind === "editIdea") && (
        <IdeaEditorModal
          entry={modal.kind === "editIdea" ? modal.entry : null}
          defaultDate={today}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSaved={async (saved) => {
            await refresh();
            setTab("idea");
            setSelectedId(saved.id);
            setNotice(modal.kind === "editIdea" ? "已更新灵感" : "已保存灵感");
          }}
        />
      )}

      {modal?.kind === "newLetter" && (
        <FutureLetterModal
          today={today}
          timeZone={timeZone}
          close={() => setModal(null)}
          onUnauthorized={handleUnauthorized}
          onSealed={async (sealed) => {
            await refresh();
            setTab("letter");
            setSelectedId(sealed.id);
            setNotice("信件已封存，将在约定服务器时刻开启");
          }}
        />
      )}
      {lightbox && (
        <PhotoLightbox
          items={lightbox.items}
          index={lightbox.index}
          onChangeIndex={(next) => setLightbox((prev) => (prev ? { ...prev, index: next } : null))}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}

function PendingMediaPicker({
  files,
  onAdd,
  onRemove,
}: {
  files: File[];
  onAdd: (list: FileList | null) => void;
  onRemove: (index: number) => void;
}) {
  const [previews, setPreviews] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : ""));
    setPreviews(urls);
    return () => {
      for (const u of urls) {
        if (u) URL.revokeObjectURL(u);
      }
    };
  }, [files]);

  return (
    <div className="settings-field">
      <span>照片 / 视频（可选，可一次多选）</span>
      <label className="upload-dropzone">
        <ImagePlus size={15} aria-hidden="true" />
        <span>选择照片（JPG / PNG / WebP / AVIF）或视频（MP4 / WebM / MOV）</span>
        <input
          type="file"
          multiple
          accept={JOURNAL_MEDIA_ACCEPT}
          aria-label="选择日记照片或视频"
          style={{ display: "none" }}
          onChange={(e) => {
            onAdd(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <div className="pending-media-strip">
          {files.map((f, idx) => (
            <div key={`${f.name}-${idx}`} className="pending-media-chip">
              {previews[idx] ? (
                <img src={previews[idx]} alt={f.name} className="pending-thumb" />
              ) : (
                <span className="pending-thumb video-placeholder">
                  <Film size={16} aria-hidden="true" />
                </span>
              )}
              <div className="pending-media-info">
                <span className="excerpt">{f.name}</span>
                <span className="mono">{formatBytes(f.size)}</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={`移除待上传 ${f.name}`}
                onClick={() => onRemove(idx)}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DiaryEditorModal({
  entry,
  defaultDate,
  close,
  onUnauthorized,
  onSaved,
}: {
  entry: JournalEntryDto | null;
  defaultDate: string;
  close: () => void;
  onUnauthorized: () => void;
  onSaved: (entry: JournalEntryDto) => Promise<void>;
}) {
  const [localDate, setLocalDate] = useState(entry?.localDate ?? defaultDate);
  const [mood, setMood] = useState(entry?.mood ?? "");
  const [musicTitle, setMusicTitle] = useState(entry?.musicTitle ?? "");
  const [musicArtist, setMusicArtist] = useState(entry?.musicArtist ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [pendingMedia, setPendingMedia] = useState<File[]>([]);
  const [savedEntry, setSavedEntry] = useState<JournalEntryDto | null>(entry);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setStatusText("保存日记…");
    setError(null);
    try {
      const target = savedEntry;
      const url = target
        ? `/api/journal/entries/${encodeURIComponent(target.id)}`
        : "/api/journal/entries";
      const method = target ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "diary",
          localDate,
          body: body.trim(),
          mood: mood.trim() || null,
          musicTitle: musicTitle.trim() || null,
          musicArtist: musicArtist.trim() || null,
          expectedUpdatedAt: target?.updatedAt,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        entry?: JournalEntryDto;
        error?: string;
      };
      if (!res.ok || !data.entry) {
        setError(data.error || "保存日记失败");
        return;
      }
      setSavedEntry(data.entry);
      if (pendingMedia.length > 0) {
        const failed: string[] = [];
        const remaining: File[] = [];
        for (let i = 0; i < pendingMedia.length; i++) {
          const f = pendingMedia[i];
          setStatusText(`校验上传媒体 ${i + 1}/${pendingMedia.length}…`);
          const form = new FormData();
          form.set("journalEntryId", data.entry.id);
          form.set("file", f);
          const up = await fetch("/api/journal/files", { method: "POST", body: form });
          if (up.status === 401) {
            onUnauthorized();
            return;
          }
          if (!up.ok) {
            const upData = (await up.json().catch(() => ({}))) as { error?: string };
            failed.push(`${f.name}(${upData.error || "失败"})`);
            remaining.push(f);
          }
        }
        setPendingMedia(remaining);
        if (failed.length > 0) {
          await onSaved(data.entry);
          setError(`日记已保存，但部分照片/视频未上传：${failed.join("、")}`);
          return;
        }
      }
      await onSaved(data.entry);
      close();
    } finally {
      setBusy(false);
      setStatusText(null);
    }
  }

  return (
    <Modal title={entry ? "编辑日记" : "写一篇日记"} close={close} dirty={!!body || pendingMedia.length > 0}>
      <form className="settings-form" onSubmit={submit}>
        <div className="settings-field">
          <span>日期</span>
          <DateField
            ariaLabel="日记日期"
            value={localDate}
            onChange={setLocalDate}
            required
          />
        </div>
        <div className="settings-field">
          <span>今日心情（可选）</span>
          <div className="mood-preset-row">
            {JOURNAL_MOOD_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                className={`mood-preset${mood === m ? " active" : ""}`}
                onClick={() => setMood((prev) => (prev === m ? "" : m))}
              >
                {m}
              </button>
            ))}
          </div>
          <input
            type="text"
            aria-label="心情标签"
            placeholder="或自定义此刻心情…"
            value={mood}
            onChange={(e) => setMood(e.target.value)}
          />
        </div>
        <div className="two-col-fields">
          <label className="settings-field">
            <span>在听的歌（曲名，可选）</span>
            <input
              type="text"
              aria-label="曲名"
              placeholder="手动记录，不调用外网"
              value={musicTitle}
              onChange={(e) => setMusicTitle(e.target.value)}
            />
          </label>
          <label className="settings-field">
            <span>艺人（可选）</span>
            <input
              type="text"
              aria-label="艺人"
              placeholder="歌手 / 作曲家"
              value={musicArtist}
              onChange={(e) => setMusicArtist(e.target.value)}
            />
          </label>
        </div>
        <label className="settings-field">
          <span>日记正文</span>
          <textarea
            aria-label="日记正文"
            rows={6}
            value={body}
            placeholder="写下今天发生的小事、情绪或普通但开心的下午…"
            onChange={(e) => setBody(e.target.value)}
            required
          />
        </label>
        <PendingMediaPicker
          files={pendingMedia}
          onAdd={(list) => {
            if (list && list.length > 0) {
              setPendingMedia((prev) => [...prev, ...Array.from(list)]);
            }
          }}
          onRemove={(idx) => setPendingMedia((prev) => prev.filter((_, i) => i !== idx))}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="settings-actions">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !body.trim()}>
            {statusText ?? (busy ? "保存中…" : "保存日记")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function IdeaEditorModal({
  entry,
  defaultDate,
  close,
  onUnauthorized,
  onSaved,
}: {
  entry: JournalEntryDto | null;
  defaultDate: string;
  close: () => void;
  onUnauthorized: () => void;
  onSaved: (entry: JournalEntryDto) => Promise<void>;
}) {
  const [localDate, setLocalDate] = useState(entry?.localDate ?? defaultDate);
  const [body, setBody] = useState(entry?.body ?? "");
  const [pendingMedia, setPendingMedia] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setStatusText("保存灵感…");
    setError(null);
    try {
      const url = entry
        ? `/api/journal/entries/${encodeURIComponent(entry.id)}`
        : "/api/journal/entries";
      const method = entry ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "idea",
          localDate,
          body: body.trim(),
          expectedUpdatedAt: entry?.updatedAt,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        entry?: JournalEntryDto;
        error?: string;
      };
      if (!res.ok || !data.entry) {
        setError(data.error || "保存灵感失败");
        return;
      }
      if (pendingMedia.length > 0) {
        for (let i = 0; i < pendingMedia.length; i++) {
          setStatusText(`校验上传媒体 ${i + 1}/${pendingMedia.length}…`);
          const form = new FormData();
          form.set("journalEntryId", data.entry.id);
          form.set("file", pendingMedia[i]);
          const up = await fetch("/api/journal/files", { method: "POST", body: form });
          if (up.status === 401) {
            onUnauthorized();
            return;
          }
        }
      }
      await onSaved(data.entry);
      close();
    } finally {
      setBusy(false);
      setStatusText(null);
    }
  }

  return (
    <Modal title={entry ? "编辑灵感" : "记一条灵感"} close={close} dirty={!!body || pendingMedia.length > 0}>
      <form className="settings-form" onSubmit={submit}>
        <div className="settings-field">
          <span>日期</span>
          <DateField
            ariaLabel="灵感日期"
            value={localDate}
            onChange={setLocalDate}
            required
          />
        </div>
        <label className="settings-field">
          <span>灵感内容</span>
          <textarea
            aria-label="灵感内容"
            rows={5}
            value={body}
            placeholder="闪过的念头、想尝试却还没开始的计划…"
            onChange={(e) => setBody(e.target.value)}
            required
          />
        </label>
        <PendingMediaPicker
          files={pendingMedia}
          onAdd={(list) => {
            if (list && list.length > 0) {
              setPendingMedia((prev) => [...prev, ...Array.from(list)]);
            }
          }}
          onRemove={(idx) => setPendingMedia((prev) => prev.filter((_, i) => i !== idx))}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="settings-actions">
          <button type="button" className="link-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy || !body.trim()}>
            {statusText ?? (busy ? "保存中…" : "保存灵感")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FutureLetterModal({
  today,
  timeZone,
  close,
  onUnauthorized,
  onSealed,
}: {
  today: string;
  timeZone: string;
  close: () => void;
  onUnauthorized: () => void;
  onSealed: (entry: JournalEntryDto) => Promise<void>;
}) {
  const nextYearDate = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  const [unlockLocalDate, setUnlockLocalDate] = useState(nextYearDate);
  const [unlockLocalTime, setUnlockLocalTime] = useState("09:00");
  const [body, setBody] = useState("");
  const [confirmStep, setConfirmStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function seal(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    if (!confirmStep) {
      setConfirmStep(true);
      setError(null);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/journal/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "letter",
          localDate: today,
          body: body.trim(),
          unlockLocalDate,
          unlockLocalTime,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        entry?: JournalEntryDto;
        error?: string;
      };
      if (!res.ok || !data.entry) {
        setError(data.error || "封存失败");
        setConfirmStep(false);
        return;
      }
      await onSealed(data.entry);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="写给未来的信（时间胶囊）" close={close} dirty={!!body}>
      <form className="settings-form" onSubmit={seal}>
        <div className="two-col-fields">
          <div className="settings-field">
            <span>约定开启日期（{timeZone}）</span>
            <DateField
              ariaLabel="开启日期"
              value={unlockLocalDate}
              disabled={confirmStep}
              onChange={setUnlockLocalDate}
              timeZone={timeZone}
              required
            />
          </div>
          <label className="settings-field">
            <span>开启时间</span>
            <input
              type="time"
              aria-label="开启时间"
              value={unlockLocalTime}
              disabled={confirmStep}
              onChange={(e) => setUnlockLocalTime(e.target.value)}
              required
            />
          </label>
        </div>

        <label className="settings-field">
          <span>写给未来自己的话</span>
          <textarea
            aria-label="未来信件正文"
            rows={6}
            value={body}
            disabled={confirmStep}
            placeholder="亲爱的未来的我…"
            onChange={(e) => setBody(e.target.value)}
            required
          />
        </label>

        {confirmStep && (
          <section className="conflict-box" aria-label="封存前确认">
            <div className="kicker">封存前确认 · 不可撤销</div>
            <p className="conflict-latest">
              此信件将于 <strong>{unlockLocalDate} {unlockLocalTime}</strong>（{timeZone}）按服务器时间启封。封存后在到期前无法提前查看、修改或删除正文；执行完整私有导出或灾备时仍会包含原文。
            </p>
          </section>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <div className="settings-actions">
          <button
            type="button"
            className="link-btn"
            onClick={() => (confirmStep ? setConfirmStep(false) : close())}
          >
            {confirmStep ? "返回修改" : "取消"}
          </button>
          <button type="submit" className="primary" disabled={busy || !body.trim()}>
            {busy ? "封存中…" : confirmStep ? "确认封存这封信" : "下一步：确认封存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
