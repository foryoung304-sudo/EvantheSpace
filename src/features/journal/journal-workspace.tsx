"use client";

import {
  CalendarDays,
  ImagePlus,
  Lightbulb,
  Lock,
  LogOut,
  Mail,
  MailOpen,
  Music,
  Notebook,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from "react";
import { dayLabel, formatInZone } from "@/features/home/preview";
import {
  JOURNAL_MOOD_PRESETS,
  type JournalEntryDto,
  type JournalOverviewDto,
} from "@/features/journal/server/types";
import { Modal } from "@/shared/ui/modal";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";

type JournalTab = "diary" | "idea" | "letter";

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

export function JournalWorkspace({
  initialOverview,
  timeZone,
  today,
}: {
  initialOverview: JournalOverviewDto;
  timeZone: string;
  today: string;
}) {
  const [dark, setDark] = useState(false);
  const [tab, setTab] = useState<JournalTab>("diary");
  const [entries, setEntries] = useState(initialOverview.entries);
  const [moodCalendar, setMoodCalendar] = useState(initialOverview.moodCalendar);
  const [dateFilter, setDateFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialOverview.entries.find((e) => e.kind === "diary")?.id ?? null,
  );
  const [modal, setModal] = useState<JournalModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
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

  async function handleUploadPhoto(entryId: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingPhoto) return;
    setUploadingPhoto(true);
    try {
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
        setNotice(data.error || "照片上传失败");
        return;
      }
      await refresh();
      setNotice("已存入私有存储并通过校验");
    } finally {
      setUploadingPhoto(false);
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

  return (
    <div id="home" className="space-shell" data-theme={dark ? "night" : "day"}>
      <SpaceRail active="journal" dark={dark} onToggleDark={() => setDark((d) => !d)} />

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

          <Link href="/" className="search-btn">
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
            </div>

            <div className="room-bar-actions">
              {tab === "diary" && (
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

        {/* Mood Calendar Strip (inside Diary tab only) */}
        {tab === "diary" && (
          <section className="panel-card mood-strip" aria-label="心情日历">
            <div className="pane-bar">
              <span className="kicker" style={{ color: "var(--journal)" }}>
                <CalendarDays size={12} aria-hidden="true" /> MOOD CALENDAR · 心情日历
              </span>
              <div className="mood-filter-row">
                <input
                  type="date"
                  aria-label="按日期筛选日记"
                  className="compact-date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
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
            {moodCalendar.length === 0 ? (
              <p className="hint">
                写下第一篇带心情标签的日记后，这里会按日期留下属于你的色彩轨迹。
              </p>
            ) : (
              <div className="mood-cells">
                {moodCalendar.map((cell) => (
                  <button
                    key={cell.localDate}
                    type="button"
                    className={`mood-cell${dateFilter === cell.localDate ? " active" : ""}`}
                    onClick={() => {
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

        {/* Main Split View */}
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

                  {/* Private Photos (diary & idea only, never letter) */}
                  {activeEntry.kind !== "letter" && (
                    <div className="link-picker-box">
                      <div className="pane-bar">
                        <span className="kicker">
                          <Sparkles size={12} aria-hidden="true" /> 私有照片（{activeEntry.photos.length}）
                        </span>
                        <label className="btn" style={{ cursor: "pointer" }}>
                          <ImagePlus size={14} />
                          {uploadingPhoto ? "校验上传中…" : "添加私密照片"}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            aria-label="上传私密照片"
                            style={{ display: "none" }}
                            disabled={uploadingPhoto}
                            onChange={(e) => void handleUploadPhoto(activeEntry.id, e)}
                          />
                        </label>
                      </div>

                      {activeEntry.photos.length > 0 && (
                        <div className="journal-photos">
                          {activeEntry.photos.map((photo) => (
                            <figure key={photo.id} className="journal-photo-card">
                              <img
                                src={`/api/journal/files/${encodeURIComponent(photo.id)}?inline=1`}
                                alt={photo.originalName}
                                loading="lazy"
                              />
                              <figcaption>
                                <span className="excerpt">{photo.originalName}</span>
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
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </section>

        <footer className="site-footer">
          <span>EVANTHE SPACE · JOURNAL</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>MILESTONE 5 · 独立私密空间与未来信件</span>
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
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
          kind: "diary",
          localDate,
          body: body.trim(),
          mood: mood.trim() || null,
          musicTitle: musicTitle.trim() || null,
          musicArtist: musicArtist.trim() || null,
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
        setError(data.error || "保存日记失败");
        return;
      }
      await onSaved(data.entry);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={entry ? "编辑日记" : "写一篇日记"} close={close} dirty={!!body}>
      <form className="settings-form" onSubmit={submit}>
        <label className="settings-field">
          <span>日期</span>
          <input
            type="date"
            aria-label="日记日期"
            value={localDate}
            onChange={(e) => setLocalDate(e.target.value)}
            required
          />
        </label>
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
            {busy ? "保存中…" : "保存日记"}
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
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
      await onSaved(data.entry);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={entry ? "编辑灵感" : "记一条灵感"} close={close} dirty={!!body}>
      <form className="settings-form" onSubmit={submit}>
        <label className="settings-field">
          <span>日期</span>
          <input
            type="date"
            aria-label="灵感日期"
            value={localDate}
            onChange={(e) => setLocalDate(e.target.value)}
            required
          />
        </label>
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
            {busy ? "保存中…" : "保存灵感"}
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
          <label className="settings-field">
            <span>约定开启日期（{timeZone}）</span>
            <input
              type="date"
              aria-label="开启日期"
              value={unlockLocalDate}
              disabled={confirmStep}
              onChange={(e) => setUnlockLocalDate(e.target.value)}
              required
            />
          </label>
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
