"use client";

import {
  ArrowUpRight,
  BookOpen,
  Check,
  FlaskConical,
  FolderClosed,
  History,
  House,
  Inbox,
  Lock,
  Moon,
  Notebook,
  Pin,
  Search,
  Sun,
  Undo2,
  Wrench,
} from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import { Calendar } from "./calendar";
import { Focus } from "./focus";
import { ActivityList, Overlay, type Panel } from "./overlay";
import {
  calendarDay,
  clockTime,
  dayLabel,
  hasSpace,
  spaces,
  updatePreview,
  weekday,
  weekdays,
} from "./preview";
import { usePaperDrag } from "./use-paper-drag";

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

const themes = { orbit: "轨道", haze: "余晖", quiet: "夜幕" };

const swatches = [
  { name: "Home", hex: "#C05F1E", note: "黄昏橙", color: "var(--home)" },
  { name: "Toolbox", hex: "#0E7C86", note: "青瓷蓝", color: "var(--toolbox)" },
  { name: "Learning", hex: "#557C2E", note: "苔绿", color: "var(--learning)" },
  { name: "Research", hex: "#4F46A8", note: "靛蓝", color: "var(--research)" },
  { name: "Projects", hex: "#B23A48", note: "砖红", color: "var(--projects)" },
  { name: "Journal", hex: "#B94A78", note: "梅紫", color: "var(--journal)" },
];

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

function greetingFor(time: string) {
  if (!time) return "你好。";
  const hour = Number(time.slice(0, 2));
  if (hour < 6) return "夜深了。";
  if (hour < 11) return "早上好。";
  if (hour < 14) return "中午好。";
  if (hour < 18) return "下午好。";
  return "晚上好。";
}

function useClock() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow((previous) =>
        previous && Math.floor(current / 60000) === Math.floor(previous / 60000)
          ? previous
          : current,
      );
    }, 1000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return now;
}

export function HomePreview() {
  const [state, dispatch] = useReducer(updatePreview, { entries: [], events: [] });
  const nextId = useRef(1);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [dark, setDark] = useState(false);
  const [atmosphere, setAtmosphere] = useState("orbit");
  const [draft, setDraft] = useState("");
  const [selection, setSelection] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const now = useClock();
  const today = now === null ? "" : calendarDay(now);
  const time = now === null ? "" : clockTime(now);
  const day = selection || today;
  const captures = state.entries.filter((e) => e.type === "capture");
  const todayFocusCount = state.entries.filter((e) => e.type === "focus" && e.day === day).length;
  const hasDraft = !!draft.trim();
  const timeline = () => setPanel({ kind: "timeline" });
  const edit = (id: number) => setPanel({ kind: "edit", id });
  const byKey = Object.fromEntries(spaces.map((s) => [s.key, s])) as Record<
    (typeof spaces)[number]["key"],
    (typeof spaces)[number]
  >;

  function closePanel() {
    setPanel(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.querySelector<HTMLButtonElement>('.week [aria-pressed="true"]')?.focus();
      }
    });
  }

  useEffect(() => {
    function search(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!panel) setPanel({ kind: "search" });
      }
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, [panel]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), notice.undo ? 6000 : 3000);
    return () => clearTimeout(id);
  }, [notice]);

  function select(date: string) {
    setSelection(date === today ? null : date);
  }

  function capture() {
    if (!draft.trim()) return;
    const timestamp = Date.now();
    dispatch({
      kind: "add",
      time: timestamp,
      entry: {
        type: "capture",
        id: nextId.current++,
        text: draft.trim(),
        day: calendarDay(timestamp),
      },
    });
    setDraft("");
    setNotice({ text: "已放入临时收件箱" });
  }

  function move(id: number, text: string, date: string) {
    setNotice(null);
    const entry = state.entries.find((item) => item.id === id);
    if (!entry) return;
    if (entry.type === "focus" && entry.day !== date) {
      if (!hasSpace(state.entries, date)) {
        setNotice({ text: "这天已有 3 项关注，原日期未变" });
        return;
      }
      select(date);
      setNotice({
        text: `已移至 ${dayLabel(date)}`,
        undo: () => {
          if (!hasSpace(state.entries, entry.day)) {
            setNotice({ text: "原日期已满，无法撤销" });
            return;
          }
          dispatch({ kind: "edit", time: Date.now(), id, text, day: entry.day });
          select(entry.day);
        },
      });
    }
    dispatch({ kind: "edit", time: Date.now(), id, text, day: date });
  }

  function addFocus(text: string, date: string, keepDraft = false) {
    setNotice(null);
    if (keepDraft) capture();
    const id = nextId.current++;
    dispatch({
      kind: "add",
      time: Date.now(),
      entry: { id, type: "focus", day: date, text, done: false },
    });
    select(date);
    if (keepDraft)
      setNotice({
        text: "已添加关注，原文留在收件箱",
        undo: () => dispatch({ kind: "remove", time: Date.now(), id }),
      });
  }

  function pinDraft(date: string) {
    const text = draft.trim();
    if (!text) {
      editor.current?.focus();
      setNotice({ text: "写下想法后，拖动图钉到日期上" });
      return;
    }
    setPanel({ kind: "new", day: date, source: text, keepDraft: true });
  }

  const drag = usePaperDrag((paper, date) => {
    if (paper.id !== undefined) {
      if (date !== day) move(paper.id, paper.text, date);
      return;
    }
    if (paper.text.length > 100 || /[\r\n]/.test(paper.text) || !hasSpace(state.entries, date)) {
      pinDraft(date);
      return;
    }
    addFocus(paper.text, date, true);
  });

  const weekName = today ? `周${weekdays[weekday(today)]}` : "";

  return (
    <div
      id="home"
      className="space-shell"
      data-theme={dark ? "night" : "day"}
      data-atmosphere={atmosphere}
    >
      {/* Left Frosted Rail with Custom Observatory Star-Orbit Emblem */}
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
                onClick={() => setPanel({ kind: "space", space })}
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
            aria-label="时间线"
            title="时间线"
            onClick={timeline}
          >
            <History />
            <span>时间线</span>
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
          EVANTHE SPACE · M0
        </div>
      </aside>

      <main>
        {/* Editorial Masthead */}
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
            aria-label="本地预览"
            title="本地预览与操作说明"
            onClick={() => setPanel({ kind: "about" })}
          >
            MILESTONE 0 · 本地预览
          </button>

          <button
            type="button"
            className="search-btn"
            aria-label="搜索"
            title="搜索 (Ctrl / ⌘ + K)"
            onClick={() => setPanel({ kind: "search" })}
          >
            <Search size={14} />
            <span>搜索</span>
            <kbd>⌘K</kbd>
          </button>

          <div className="sp" />

          <div className="mast-clock">
            {today && (
              <span>
                {dayLabel(today)} · {weekName}
              </span>
            )}
            <time dateTime={time}>{time || "--:--"}</time>
            <span className="lock">
              <Lock size={12} aria-hidden="true" />
              私人 · 单人空间
            </span>
          </div>
        </header>

        {/* Asymmetric Editorial Hero + Almanac + Rainbow-Striped Today Focus Ticket */}
        <section className="hero">
          <div className="hero-copy">
            <div className="kicker">
              HOME · 每日控制台{weekName ? ` · ${weekName}` : ""}
            </div>
            <h1>
              <span className="greet">{greetingFor(time)}</span>
              <span className="thin">
                学到什么，就往<span className="accent">这里</span>加什么。
              </span>
            </h1>

            <Calendar
              entries={state.entries}
              day={day}
              today={today}
              select={select}
              target={drag.target}
              dragging={!!drag.active}
            />
          </div>

          <Focus
            day={day}
            today={today}
            entries={state.entries}
            edit={edit}
            handle={drag.handle}
            add={() => setPanel({ kind: "new", day })}
            toggle={(id) => dispatch({ kind: "toggle", id, time: Date.now() })}
          />
        </section>

        {/* Inverted High-Contrast Quick Capture + Observatory Scenic Clock Strip */}
        <section className="strip">
          <div className="capture" data-ready={hasDraft}>
            <div className="capture-top">
              <div className="kicker">QUICK CAPTURE · 快速记录</div>
              <div className="capture-actions">
                <button
                  type="button"
                  className="inbox-btn"
                  onClick={() => setPanel({ kind: "inbox" })}
                >
                  <Inbox size={14} />
                  收件箱
                  {captures.length > 0 && (
                    <span className="counter" key={captures.length}>
                      {captures.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  title="拖到日期上，或点击选择日期"
                  aria-label="钉到日历"
                  className="pin"
                  data-ready={hasDraft}
                  {...drag.handle({ text: draft.trim() }, () => pinDraft(day))}
                >
                  <Pin size={14} />
                </button>
              </div>
            </div>

            <div className="capture-row">
              <textarea
                ref={editor}
                rows={2}
                aria-label="快速记录"
                value={draft}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={2000}
                placeholder="记下此刻的想法…"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    !e.nativeEvent.isComposing &&
                    e.key === "Enter" &&
                    (e.ctrlKey || e.metaKey)
                  ) {
                    e.preventDefault();
                    capture();
                  }
                }}
              />
              <button
                type="button"
                className="go"
                disabled={!hasDraft}
                onClick={capture}
              >
                记录
              </button>
            </div>

            <div className="capture-hint">
              {hasDraft ? "拖动右上图钉，直接安排到某一天" : "预览版仅在本次打开期间保留，刷新后清空"}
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
                <time dateTime={time}>{time || "--:--"}</time>
              </div>
            </div>
            <div className="timer-copy">
              <h3>风景时钟</h3>
              <p>在轨道、余晖与夜幕之间，留出一小段安静时间。</p>
              <div className="timer-btns">
                <button
                  type="button"
                  className="btn primary"
                  aria-label="展开风景时钟"
                  title="展开风景时钟"
                  onClick={() => setPanel({ kind: "scene" })}
                >
                  展开风景时钟
                </button>
              </div>
            </div>
          </section>
        </section>

        {/* Six Rooms Editorial Mosaic */}
        <div className="sec-head">
          <h2>六个房间</h2>
          <span className="en">six rooms, one house</span>
          <p>每个模块保留自己的视觉性格，共享同一套骨架。点任意房间，查看其规划边界。</p>
        </div>

        <section className="mosaic" aria-label="空间一览">
          <a href="#home" className="mod m-home">
            <div className="top">
              <span className="idx">01</span>
              <span className="zh">每日控制台</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Home</h3>
            <p className="desc">
              进门第一眼：定下今天最重要的三件事、随手记一句话、沿时间线回看来源。
            </p>
            <div className="dial-row">
              <div>
                <b>{todayFocusCount}</b>
                <span>当日关注</span>
              </div>
              <div>
                <b>{captures.length}</b>
                <span>收件箱</span>
              </div>
              <div>
                <b>{state.events.length}</b>
                <span>本页动态</span>
              </div>
            </div>
            <div className="foot">
              <span>今日关注</span>
              <span>快速记录</span>
              <span>风景时钟</span>
            </div>
          </a>

          <button
            type="button"
            className="mod m-toolbox"
            aria-label="查看工具箱规划"
            onClick={() => setPanel({ kind: "space", space: byKey.tools })}
          >
            <div className="top">
              <span className="idx">02</span>
              <span className="zh">个人工具台</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Toolbox_</h3>
            <p className="desc">{byKey.tools.scope}</p>
            <div className="tool-grid" aria-hidden="true">
              <div className="tool">
                <span>M3</span>
                <b>文本统计台</b>
              </div>
              <div className="tool">
                <span>LOCAL</span>
                <b>零上传处理</b>
              </div>
              <div className="tool">
                <span>INBOX</span>
                <b>主动存结果</b>
              </div>
            </div>
            <div className="foot">
              <span>可扩展清单</span>
              <span>本地优先</span>
              <span>独立入口</span>
            </div>
          </button>

          <button
            type="button"
            className="mod m-learning"
            aria-label="查看学习规划"
            onClick={() => setPanel({ kind: "space", space: byKey.learn })}
          >
            <div className="top">
              <span className="idx">03</span>
              <span className="zh">知识路线</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Learning</h3>
            <p className="desc">{byKey.learn.scope}</p>
            <div className="route" aria-hidden="true">
              <svg aria-hidden="true" viewBox="0 0 640 68" preserveAspectRatio="none">
                <path
                  d="M28 48 C 130 14, 210 60, 320 36 S 520 12, 612 32"
                  fill="none"
                  stroke="var(--learning)"
                  strokeWidth="2.4"
                  strokeDasharray="1 8"
                  strokeLinecap="round"
                />
                <circle cx="28" cy="48" r="6.5" fill="var(--learning)" />
                <circle cx="228" cy="46" r="6.5" fill="var(--panel)" stroke="var(--learning)" strokeWidth="2.8" />
                <circle cx="428" cy="25" r="6.5" fill="var(--panel)" stroke="var(--learning)" strokeWidth="2.8" />
                <circle cx="612" cy="32" r="6.5" fill="var(--panel)" stroke="var(--muted)" strokeWidth="2" strokeDasharray="3 3" />
              </svg>
              <div className="nodes">
                <span>
                  <b>NODE 01</b>路线规划
                </span>
                <span>
                  <b>NODE 02</b>过程日志
                </span>
                <span>
                  <b>NODE 03</b>知识笔记
                </span>
                <span>
                  <b>LINK</b>关联文献
                </span>
              </div>
            </div>
            <div className="foot">
              <span>路线图</span>
              <span>学习日志</span>
              <span>知识笔记</span>
            </div>
          </button>

          <button
            type="button"
            className="mod m-research"
            aria-label="查看科研规划"
            onClick={() => setPanel({ kind: "space", space: byKey.research })}
          >
            <div className="top">
              <span className="idx">04</span>
              <span className="zh">科研实验室</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Research</h3>
            <p className="desc">{byKey.research.scope}</p>
            <div className="paper" aria-hidden="true">
              <div className="pt">研究问题 → 文献依据 → 锁定参数与数据版本的实验档案</div>
              <div className="pm">M4 规划 · 论文 DOI 去重 · 实验运行即锁版本</div>
              <div className="bar">
                <i />
              </div>
            </div>
            <div className="foot">
              <span>论文库</span>
              <span>实验记录</span>
              <span>数据集 · 模型</span>
            </div>
          </button>

          <button
            type="button"
            className="mod m-projects"
            aria-label="查看项目规划"
            onClick={() => setPanel({ kind: "space", space: byKey.projects })}
          >
            <div className="top">
              <span className="idx">05</span>
              <span className="zh">项目档案</span>
              <span className="arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </div>
            <h3>Projects</h3>
            <p className="desc">{byKey.projects.scope}</p>
            <div className="proj" aria-hidden="true">
              <div>
                <span className="st">ADR</span>
                <b>架构决策记录</b>
                <span>约束 · 选择 · 后果</span>
              </div>
              <div>
                <span className="st">LOG</span>
                <b>开发过程日志</b>
                <span>跨实验双向回溯</span>
              </div>
              <div>
                <span className="st">M4</span>
                <b>可检查里程碑</b>
                <span>独立控制完成态</span>
              </div>
            </div>
            <div className="foot">
              <span>技术架构</span>
              <span>开发日志</span>
              <span>里程碑</span>
            </div>
          </button>

          <button
            type="button"
            className="mod m-journal"
            aria-label="查看日记规划"
            onClick={() => setPanel({ kind: "space", space: byKey.journal })}
          >
            <div className="veil" aria-hidden="true" />
            <div className="inner">
              <div className="top">
                <span className="idx">06</span>
                <span className="zh">生活记录</span>
                <span className="arrow" aria-hidden="true">
                  <ArrowUpRight size={15} />
                </span>
              </div>
              <h3>Journal</h3>
              <p className="cap">{byKey.journal.scope}</p>
              <div className="song" aria-hidden="true">
                <span>M5 独立私密空间 · 未来信件按服务端时间启封 · 永不泄漏至首页与时间线</span>
              </div>
            </div>
          </button>
        </section>

        {/* Bottom Vertical-Spine Recent Activity + Shared Design Tokens */}
        <div className="sec-head">
          <h2>一条线，串起所有房间</h2>
          <span className="en">timeline &amp; tokens</span>
          <p>左侧按时间倒序承接本页动态，右侧是六个房间共用的色彩与字体骨架。</p>
        </div>

        <section className="bottom">
          <section className="timeline-card recent">
            <div className="section-bar">
              <div>
                <div className="kicker">TIMELINE · 最近动态</div>
                <h2 className="card-title">最近动态</h2>
              </div>
              <button type="button" className="link-btn" onClick={timeline}>
                查看全部
                <ArrowUpRight size={15} />
              </button>
            </div>
            <ActivityList state={state} edit={edit} limit={4} />
          </section>

          <aside className="tokens" aria-label="设计 Token 骨架">
            <div className="kicker">DESIGN TOKENS · 同一骨架</div>
            <div className="swatches">
              {swatches.map((s) => (
                <div
                  key={s.name}
                  className="sw"
                  style={{ "--c": s.color } as React.CSSProperties}
                >
                  <i />
                  <span>{s.name}</span>
                  <small>
                    {s.hex} · {s.note}
                  </small>
                </div>
              ))}
            </div>
            <div className="type-spec">
              <div>
                <span className="aa serif">档案</span>
                <p>
                  <b>思源宋体 &amp; Cormorant</b>
                  展示标题、历书日期与风景时钟的文学纸面感
                </p>
              </div>
              <div>
                <span className="aa sans">空间</span>
                <p>
                  <b>DM Sans &amp; 思源黑体</b>
                  关注清单、快速记录与日常交互的清晰度
                </p>
              </div>
              <div>
                <span className="aa monof">0x2A</span>
                <p>
                  <b>IBM Plex Mono</b>
                  眉题、时间戳、计数与工具台的精确仪器感
                </p>
              </div>
            </div>
          </aside>
        </section>

        <footer className="site-footer">
          <span>EVANTHE SPACE · PERSONAL OPERATING SYSTEM</span>
          <span className="sp" />
          <span>MILESTONE 0 · 仅本页预览 · 刷新清空</span>
        </footer>
      </main>

      <div ref={drag.ghost} aria-hidden="true" className="ghost" hidden={!drag.active}>
        <Pin size={13} />
        <span>{drag.active?.text}</span>
      </div>

      <div role="status" className="message">
        {notice && !panel && (
          <div>
            {notice.text}
            {notice.undo && (
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  notice.undo?.();
                }}
              >
                <Undo2 size={14} />
                撤销
              </button>
            )}
          </div>
        )}
      </div>

      {panel && (
        <Overlay
          key={panel.kind}
          panel={panel}
          open={setPanel}
          close={closePanel}
          state={state}
          time={time}
          today={today}
          remove={(id) => {
            setNotice(null);
            dispatch({ kind: "remove", time: Date.now(), id });
          }}
          pin={(source) => setPanel({ kind: "new", source, day })}
          clockOptions={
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
          }
          save={(text, date) => {
            if (panel.kind === "new") addFocus(text, date, panel.keepDraft);
            if (panel.kind === "edit") move(panel.id, text, date);
          }}
        />
      )}
    </div>
  );
}
