"use client";

import {
  BookOpen,
  Check,
  FlaskConical,
  FolderClosed,
  History,
  House,
  Lock,
  LogOut,
  Moon,
  Notebook,
  Settings,
  Sun,
  Wrench,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Modal } from "@/shared/ui/modal";
import { spaces, weekdays } from "./preview";

const icons = {
  tools: Wrench,
  learn: BookOpen,
  research: FlaskConical,
  projects: FolderClosed,
  journal: Notebook,
};

const spaceVars = {
  tools: "var(--toolbox)",
  learn: "var(--learning)",
  research: "var(--research)",
  projects: "var(--projects)",
  journal: "var(--journal)",
};

const COMMON_TIMEZONES = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Zurich",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
] as const;

const themes = { orbit: "轨道", haze: "余晖", quiet: "夜幕" };

function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" width={size} height={size} fill="none">
      <ellipse
        cx="16"
        cy="16"
        rx="13.2"
        ry="5.8"
        transform="rotate(-26 16 16)"
        stroke="var(--home)"
        strokeWidth="1.45"
      />
      <path
        d="M16 5.2L17.5 14.5L26.8 16L17.5 17.5L16 26.8L14.5 17.5L5.2 16L14.5 14.5Z"
        fill="var(--ink)"
      />
      <circle cx="24.8" cy="9.6" r="1.9" fill="var(--home)" />
    </svg>
  );
}

function formatInZone(now: number, timeZone: string) {
  const dateFmt = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" });
  const clockFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const isoDay = dateFmt.format(now);
  const [y, m, d] = isoDay.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return {
    isoDay,
    dateText: `${y}年${m}月${d}日`,
    weekName: `周${weekdays[wd]}`,
    time: clockFmt.format(now),
  };
}

function greetingFor(time: string) {
  if (!time) return "你好。";
  const hour = Number(time.slice(0, 2));
  if (hour < 6) return "夜深了。";
  if (hour < 11) return "早上好。";
  if (hour < 14) return "中午好。";
  if (hour < 18) return "下午好。";
  return "晚上好。";
}

type ActiveModal =
  | null
  | { kind: "settings" }
  | { kind: "scene" }
  | { kind: "space"; space: (typeof spaces)[number] };

export function HomeWorkspace({ initialTimeZone }: { initialTimeZone: string }) {
  const router = useRouter();
  const [timeZone, setTimeZone] = useState(initialTimeZone);
  const [tzInput, setTzInput] = useState(initialTimeZone);
  const [dark, setDark] = useState(false);
  const [atmosphere, setAtmosphere] = useState("orbit");
  const [modal, setModal] = useState<ActiveModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingTz, setSavingTz] = useState(false);
  const [tzError, setTzError] = useState<string | null>(null);
  const [currentPassphrase, setCurrentPassphrase] = useState("");
  const [newPassphrase, setNewPassphrase] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(id);
  }, [notice]);

  const formatted = now ? formatInZone(now, timeZone) : null;

  async function handleSaveTimeZone(event: FormEvent) {
    event.preventDefault();
    setSavingTz(true);
    setTzError(null);
    try {
      const res = await fetch("/api/owner/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeZone: tzInput.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        timeZone?: string;
        error?: string;
      };
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok || !data.ok || !data.timeZone) {
        setTzError(data.error || "时区更新失败");
        return;
      }
      setTimeZone(data.timeZone);
      setTzInput(data.timeZone);
      setNotice(`已更新时区为 ${data.timeZone}`);
      router.refresh();
    } finally {
      setSavingTz(false);
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setSavingPw(true);
    setPwError(null);
    try {
      const res = await fetch("/api/owner/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassphrase, newPassphrase }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPwError(data.error || "口令修改失败");
        return;
      }
      setCurrentPassphrase("");
      setNewPassphrase("");
      router.replace("/login");
      router.refresh();
    } finally {
      setSavingPw(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <div
      id="home"
      className="space-shell"
      data-theme={dark ? "night" : "day"}
      data-atmosphere={atmosphere}
    >
      <aside className="rail">
        <a href="#home" aria-label="Evanthe Space" className="mark" title="Evanthe Space">
          <BrandMark size={28} />
        </a>

        <nav aria-label="空间导航">
          <a href="#home" aria-current="page" title="首页" aria-label="首页">
            <House />
            <span>首页</span>
            <i />
          </a>
          {spaces.map((space) => {
            const Icon = icons[space.key];
            return (
              <button
                key={space.key}
                type="button"
                style={{ "--c": spaceVars[space.key] } as React.CSSProperties}
                onClick={() => setModal({ kind: "space", space })}
                aria-label={space.name}
                title={space.name}
              >
                <Icon />
                <span>{space.name}</span>
                <i />
              </button>
            );
          })}
          <button
            type="button"
            className="timeline-btn"
            aria-label="所有者设置"
            title="所有者设置"
            onClick={() => {
              setTzInput(timeZone);
              setTzError(null);
              setPwError(null);
              setModal({ kind: "settings" });
            }}
          >
            <Settings />
            <span>设置</span>
            <i />
          </button>
        </nav>

        <button
          type="button"
          className="theme-btn"
          aria-label={dark ? "切换浅色" : "切换深色"}
          title={dark ? "切换浅色" : "切换深色"}
          onClick={() => setDark(!dark)}
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <div className="ver" aria-hidden="true">
          EVANTHE SPACE · M1
        </div>
      </aside>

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

          <button
            type="button"
            className="badge"
            onClick={() => {
              setTzInput(timeZone);
              setModal({ kind: "settings" });
            }}
          >
            <Settings size={12} aria-hidden="true" /> {timeZone}
          </button>

          <button
            type="button"
            className="search-btn"
            aria-label="退出登录"
            title="退出登录"
            onClick={handleLogout}
          >
            <LogOut size={14} />
            <span>退出登录</span>
          </button>

          <div className="sp" />

          <div className="mast-clock">
            {formatted && (
              <span>
                {formatted.dateText} · {formatted.weekName}
              </span>
            )}
            <time dateTime={formatted?.time ?? ""}>{formatted?.time ?? "--:--"}</time>
            <span className="lock">
              <Lock size={12} aria-hidden="true" />
              已鉴权 · 单人空间
            </span>
          </div>
        </header>

        <section className="hero">
          <div className="hero-copy">
            <div className="kicker">
              HOME · 正式空白空间{formatted ? ` · ${formatted.weekName}` : ""}
            </div>
            <h1>
              <span className="greet">{greetingFor(formatted?.time ?? "")}</span>
              <span className="thin">
                私人边界已就绪，从<span className="accent">这里</span>开始。
              </span>
            </h1>

            <div className="planner m1-status-card">
              <div className="calendar-tools">
                <div className="kicker">MILESTONE 1 · PERSONAL DATA CORE</div>
                <span className="mono m1-tz-label">{timeZone}</span>
              </div>
              <p className="m1-blank-note">
                当前为已完成单所有者鉴权、PostgreSQL 持久化基座、私有附件与加密灾备边界的正式空白首页。每日关注、收件箱与时间线数据表将于
                Milestone 2 接入。
              </p>
            </div>
          </div>

          <section className="today" aria-label="今日关注">
            <div className="today-head">
              <h2>今日关注</h2>
              <span className="kicker">M2 接入落库</span>
            </div>
            <div className="focus-list">
              <div className="empty">
                <History size={15} aria-hidden="true" />
                <p>正式空白态：每日 1–3 项关注将在 Milestone 2 接入数据库持久化。</p>
              </div>
            </div>
            <div className="today-foot">
              <div className="progress" aria-hidden="true">
                <i style={{ width: "0%" }} />
              </div>
              <span className="mono">0 / 3 已完成</span>
            </div>
          </section>
        </section>

        <section className="strip">
          <div className="capture">
            <div className="capture-top">
              <div className="kicker">PRIVATE DATA CORE · 身份与时区</div>
              <button
                type="button"
                className="inbox-btn"
                onClick={() => {
                  setTzInput(timeZone);
                  setModal({ kind: "settings" });
                }}
              >
                <Settings size={14} />
                所有者设置
              </button>
            </div>
            <p className="m1-core-summary">
              当前会话仅存储 SHA-256 令牌摘要并受 12 小时闲置与 7 天绝对期限约束。所有写接口强制同源校验，所有私有响应禁止共享缓存。
            </p>
            <div className="capture-hint">
              维护命令（初始化、重置口令、加密导出与隔离恢复）仅限受控主机 CLI 执行。
            </div>
          </div>

          <section className="timer" aria-label="风景时钟入口">
            <div className="dial" aria-hidden="true">
              <svg aria-hidden="true" width="84" height="84" viewBox="0 0 84 84">
                <circle cx="42" cy="42" r="38" fill="none" stroke="var(--line)" strokeWidth="2.5" />
                <circle
                  cx="42"
                  cy="42"
                  r="38"
                  fill="none"
                  stroke="var(--home)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="170 240"
                />
              </svg>
              <div className="dial-orbit">
                <time dateTime={formatted?.time ?? ""}>{formatted?.time ?? "--:--"}</time>
              </div>
            </div>
            <div className="timer-copy">
              <h3>风景时钟</h3>
              <p>按你的时区显示当前时刻，在轨道、余晖与夜幕间安静片刻。</p>
              <div className="timer-btns">
                <button
                  type="button"
                  className="btn primary"
                  aria-label="展开风景时钟"
                  onClick={() => setModal({ kind: "scene" })}
                >
                  展开风景时钟
                </button>
              </div>
            </div>
          </section>
        </section>

        <footer className="site-footer">
          <span>EVANTHE SPACE · PERSONAL OPERATING SYSTEM</span>
          <span className="sp" />
          <span>MILESTONE 1 · 正式鉴权入口 · 无未认证预览</span>
        </footer>
      </main>

      <div role="status" className="message">
        {notice && <div>{notice}</div>}
      </div>

      {modal?.kind === "space" && (
        <Modal title={modal.space.name} close={() => setModal(null)}>
          <div className="scope" data-space={modal.space.key}>
            <div className="scope-head">
              <strong>{modal.space.title}</strong>
              <span className="phase-pill">{modal.space.phase}</span>
            </div>
            <p>{modal.space.scope}</p>
          </div>
          <p className="hint mt-5">{modal.space.phase} 规划中，当前阶段专注数据安全边界。</p>
        </Modal>
      )}

      {modal?.kind === "scene" && (
        <Modal title="风景时钟" close={() => setModal(null)}>
          <div className="scene">
            <div className="scene-core">
              <time dateTime={formatted?.time ?? ""}>
                {(formatted?.time ?? "--:--").slice(0, 2)}
                <span>:</span>
                {(formatted?.time ?? "--:--").slice(-2)}
              </time>
              <p>{formatted?.dateText ?? ""}</p>
            </div>
            <fieldset aria-label="时钟背景" className="moods">
              {Object.entries(themes).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={atmosphere === key}
                  onClick={() => setAtmosphere(key)}
                >
                  {atmosphere === key && <Check size={14} />}
                  {label}
                </button>
              ))}
            </fieldset>
          </div>
        </Modal>
      )}

      {modal?.kind === "settings" && (
        <Modal title="所有者设置" close={() => setModal(null)}>
          <form className="settings-form" onSubmit={handleSaveTimeZone}>
            <label className="settings-field">
              <span>显示时区（IANA）</span>
              <input
                type="text"
                list="common-timezones"
                aria-label="显示时区"
                value={tzInput}
                onChange={(e) => setTzInput(e.target.value)}
                required
              />
              <datalist id="common-timezones">
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </label>
            {tzError && (
              <p role="alert" className="error">
                {tzError}
              </p>
            )}
            <div className="settings-actions">
              <button type="submit" className="primary" disabled={savingTz}>
                {savingTz ? "保存中…" : "保存时区"}
              </button>
            </div>
          </form>

          <hr className="settings-sep" />

          <form className="settings-form" onSubmit={handleChangePassword}>
            <div className="kicker">修改所有者口令（修改后将撤销全部会话）</div>
            <label className="settings-field">
              <span>当前口令</span>
              <input
                type="password"
                aria-label="当前口令"
                autoComplete="current-password"
                value={currentPassphrase}
                onChange={(e) => setCurrentPassphrase(e.target.value)}
                required
              />
            </label>
            <label className="settings-field">
              <span>新口令（至少 10 位）</span>
              <input
                type="password"
                aria-label="新口令"
                autoComplete="new-password"
                value={newPassphrase}
                onChange={(e) => setNewPassphrase(e.target.value)}
                required
              />
            </label>
            {pwError && (
              <p role="alert" className="error">
                {pwError}
              </p>
            )}
            <div className="settings-actions">
              <button type="button" className="delete" onClick={handleLogout}>
                退出当前会话
              </button>
              <button
                type="submit"
                className="primary"
                disabled={savingPw || !currentPassphrase || !newPassphrase}
              >
                {savingPw ? "提交中…" : "更新口令"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
