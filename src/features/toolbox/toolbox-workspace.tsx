"use client";

import {
  Check,
  Clock,
  Copy,
  Eraser,
  House,
  Inbox,
  Lock,
  LogOut,
  ShieldCheck,
  Star,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dayLabel, formatInZone, type Space } from "@/features/home/preview";
import {
  analyzeText,
  convertTimestampLocal,
  formatJsonSummary,
  formatTextStatsSummary,
  formatTimestampSummary,
  inspectJsonLocal,
  TOOL_REGISTRY,
  type ToolKey,
} from "@/features/toolbox/registry";
import { Modal } from "@/shared/ui/modal";
import { BrandMark, SpaceRail } from "@/shared/ui/space-rail";
import { useSpaceTheme } from "@/shared/ui/theme-provider";

export function ToolboxWorkspace({
  initialFavorites,
  timeZone,
}: {
  initialFavorites: ToolKey[];
  timeZone: string;
}) {
  const router = useRouter();
  const { dark, toggleDark } = useSpaceTheme();
  const [favorites, setFavorites] = useState<ToolKey[]>(initialFavorites);
  const [filter, setFilter] = useState<"all" | "favorites">("all");
  const [activeKey, setActiveKey] = useState<ToolKey>("text-stats");
  const [busyFav, setBusyFav] = useState<string | null>(null);
  const [plannedModal, setPlannedModal] = useState<Space | null>(null);
  const [saveConfirmText, setSaveConfirmText] = useState<string | null>(null);
  const [savingToInbox, setSavingToInbox] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

  // Ephemeral local tool state: always reset on switch/close/reload, never uploaded while typing.
  const [textInput, setTextInput] = useState("");
  const [jsonInput, setJsonInput] = useState("");
  const [timeInput, setTimeInput] = useState("");

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(id);
  }, [notice]);

  const formatted = now !== null ? formatInZone(now, timeZone) : null;
  const favSet = new Set<ToolKey>(favorites);
  const visibleTools =
    filter === "favorites" ? TOOL_REGISTRY.filter((t) => favSet.has(t.key)) : TOOL_REGISTRY;
  const activeTool =
    visibleTools.find((t) => t.key === activeKey) ?? visibleTools[0] ?? null;
  const displayedKey = activeTool?.key ?? null;

  function selectTool(key: ToolKey) {
    // Switching tools clears ephemeral inputs to guarantee zero hidden retention.
    if (key !== activeKey) {
      setTextInput("");
      setJsonInput("");
      setTimeInput("");
    }
    setActiveKey(key);
  }

  async function toggleFavorite(key: ToolKey) {
    if (busyFav) return;
    const nextFav = !favSet.has(key);
    setBusyFav(key);
    try {
      const res = await fetch("/api/toolbox/favorites", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toolKey: key, favorited: nextFav }),
      });
      if (res.status === 401) {
        router.replace("/login");
        router.refresh();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        favorites?: ToolKey[];
        error?: string;
      };
      if (!res.ok || !data.favorites) {
        setNotice(data.error || "收藏状态更新失败");
        return;
      }
      setFavorites(data.favorites);
      setNotice(nextFav ? "已加入工具收藏" : "已取消收藏");
    } finally {
      setBusyFav(null);
    }
  }

  async function confirmSaveToInbox() {
    if (!saveConfirmText || savingToInbox) return;
    setSavingToInbox(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/home/captures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: saveConfirmText }),
      });
      if (res.status === 401) {
        router.replace("/login");
        router.refresh();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSaveError(data.error || "存入收件箱失败，请重试");
        return;
      }
      setSaveConfirmText(null);
      setNotice("已将统计结果存入首页收件箱");
    } catch {
      setSaveError("网络异常，未能写入收件箱");
    } finally {
      setSavingToInbox(false);
    }
  }

  async function copyText(content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setNotice("结果已复制到剪贴板");
    } catch {
      setNotice("当前环境不支持自动复制，请手动选择结果");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const textStats = analyzeText(textInput);
  const textSummary = formatTextStatsSummary(textStats);
  const jsonResult = jsonInput.trim() ? inspectJsonLocal(jsonInput) : null;
  const timeResult = timeInput.trim() ? convertTimestampLocal(timeInput, timeZone) : null;

  return (
    <div id="home" className="space-shell" data-theme={dark ? "night" : "day"}>
      <SpaceRail
        active="toolbox"
        dark={dark}
        timeZone={timeZone}
        onToggleDark={toggleDark}
        onOpenSpace={setPlannedModal}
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

          <span className="badge" style={{ borderColor: "var(--toolbox)", color: "var(--toolbox)" }}>
            <Wrench size={12} aria-hidden="true" />
            <span>TOOLBOX · 本地工具台</span>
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
              零上传处理
            </span>
          </div>
        </header>

        <section className="room-hero room-toolbox">
          <div className="kicker" style={{ color: "var(--toolbox)" }}>
            02 · TOOLBOX · 可扩展本地工具平台
          </div>
          <h1>
            <span className="greet">Toolbox_</span>
            <span className="thin">
              按需打开，<span style={{ color: "var(--toolbox)" }}>用完即清</span>。
            </span>
          </h1>
          <p className="room-lead">
            所有工具由统一代码清单声明并在浏览器本地运行。原文绝不上传或留存，仅在你明确确认后将选定结果写入首页收件箱。
          </p>

          <div className="room-bar">
            <div className="seg-tabs" role="tablist" aria-label="工具目录筛选">
              <button
                type="button"
                role="tab"
                aria-selected={filter === "all"}
                onClick={() => setFilter("all")}
              >
                全部工具 ({TOOL_REGISTRY.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === "favorites"}
                onClick={() => setFilter("favorites")}
              >
                已收藏 ({favorites.length})
              </button>
            </div>
            <span className="privacy-pill">
              <ShieldCheck size={14} aria-hidden="true" />
              纯本地计算 · 不记录输入历史
            </span>
          </div>
        </section>

        {/* Tool Catalog */}
        <section className="tool-catalog" aria-label="工具清单">
          {visibleTools.length === 0 ? (
            <div className="panel-card empty-card">
              <p>还没有收藏的工具。点击任意工具卡片右上角的星标即可置顶收藏。</p>
              <button type="button" className="btn" onClick={() => setFilter("all")}>
                查看全部工具
              </button>
            </div>
          ) : (
            <div className="tool-cards">
              {visibleTools.map((tool) => {
                const isFav = favSet.has(tool.key);
                const selected = tool.key === displayedKey;
                return (
                  <div
                    key={tool.key}
                    className={`tool-card${selected ? " active" : ""}`}
                    data-selected={selected}
                  >
                    <div className="tool-card-top">
                      <span className="tool-code">{tool.code}</span>
                      <button
                        type="button"
                        className={`fav-btn${isFav ? " on" : ""}`}
                        aria-label={isFav ? `取消收藏${tool.name}` : `收藏${tool.name}`}
                        aria-pressed={isFav}
                        disabled={busyFav === tool.key}
                        onClick={() => void toggleFavorite(tool.key)}
                      >
                        <Star size={15} fill={isFav ? "currentColor" : "none"} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className="tool-card-body"
                      onClick={() => selectTool(tool.key)}
                    >
                      <h2>{tool.name}</h2>
                      <span className="tool-en">{tool.englishName}</span>
                      <p>{tool.summary}</p>
                      <div className="tool-tags">
                        {tool.tags.map((tag) => (
                          <span key={tag}>{tag}</span>
                        ))}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Local Tool Workbench (hidden when current filter has zero tools) */}
        {activeTool && (
        <section className="workbench" aria-label={`${activeTool.name}工作台`}>
          <div className="workbench-head">
            <div>
              <div className="kicker" style={{ color: "var(--toolbox)" }}>
                {activeTool.code} · {activeTool.englishName.toUpperCase()}
              </div>
              <h2>{activeTool.name}</h2>
            </div>
            <p className="hint">{activeTool.privacyNote}</p>
          </div>

          {displayedKey === "text-stats" && (
            <div className="workbench-grid">
              <div className="workbench-pane">
                <div className="pane-bar">
                  <label htmlFor="text-stats-input" className="kicker">
                    INPUT · 本地输入（关闭或切换即清空）
                  </label>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={!textInput}
                    onClick={() => setTextInput("")}
                  >
                    <Eraser size={14} />
                    清空
                  </button>
                </div>
                <textarea
                  id="text-stats-input"
                  aria-label="待统计文本"
                  rows={10}
                  value={textInput}
                  placeholder="粘贴或输入需要统计的中文、英文、代码或换行文本…"
                  onChange={(e) => setTextInput(e.target.value)}
                />
              </div>

              <div className="workbench-pane">
                <div className="pane-bar">
                  <span className="kicker">METRICS · 实时读数</span>
                </div>
                <div className="stat-grid" aria-live="polite">
                  <div className="stat-box">
                    <span>总字符</span>
                    <b data-testid="stat-chars">{textStats.chars}</b>
                    <small>不含空白 {textStats.charsNoSpaces}</small>
                  </div>
                  <div className="stat-box">
                    <span>汉字</span>
                    <b data-testid="stat-cjk">{textStats.cjkChars}</b>
                    <small>CJK 统一汉字</small>
                  </div>
                  <div className="stat-box">
                    <span>英文 / 数字词</span>
                    <b data-testid="stat-words">{textStats.latinWords}</b>
                    <small>按词元切分</small>
                  </div>
                  <div className="stat-box">
                    <span>行数</span>
                    <b data-testid="stat-lines">{textStats.lines}</b>
                    <small>非空行 {textStats.nonEmptyLines}</small>
                  </div>
                  <div className="stat-box">
                    <span>段落</span>
                    <b data-testid="stat-paragraphs">{textStats.paragraphs}</b>
                    <small>空行分隔</small>
                  </div>
                  <div className="stat-box">
                    <span>UTF-8 字节</span>
                    <b data-testid="stat-bytes">{textStats.utf8Bytes}</b>
                    <small>原始编码体积</small>
                  </div>
                </div>

                <div className="workbench-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={!textInput}
                    onClick={() => void copyText(textSummary)}
                  >
                    <Copy size={14} />
                    复制结果
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!textInput}
                    onClick={() => {
                      setSaveError(null);
                      setSaveConfirmText(textSummary);
                    }}
                  >
                    <Inbox size={14} />
                    存入收件箱
                  </button>
                </div>
              </div>
            </div>
          )}

          {displayedKey === "json-explorer" && (
            <div className="workbench-grid">
              <div className="workbench-pane">
                <div className="pane-bar">
                  <label htmlFor="json-input" className="kicker">
                    RAW JSON · 本地输入
                  </label>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={!jsonInput}
                    onClick={() => setJsonInput("")}
                  >
                    <Eraser size={14} />
                    清空
                  </button>
                </div>
                <textarea
                  id="json-input"
                  aria-label="JSON 原文"
                  rows={10}
                  value={jsonInput}
                  placeholder='{"space": "Evanthe", "mode": "local"}'
                  onChange={(e) => setJsonInput(e.target.value)}
                />
              </div>

              <div className="workbench-pane">
                <div className="pane-bar">
                  <span className="kicker">FORMATTED · 解析结果</span>
                </div>
                {!jsonResult ? (
                  <p className="muted py-6">输入 JSON 后即时校验并格式化。</p>
                ) : !jsonResult.ok ? (
                  <div role="alert" className="json-error-box">
                    <p className="error">{jsonResult.error}</p>
                    {jsonResult.snippet && <pre className="code-out error-snippet">{jsonResult.snippet}</pre>}
                  </div>
                ) : (
                  <>
                    <div className="json-meta">
                      <span>类型：{jsonResult.topType}</span>
                      <span>键总数：{jsonResult.keyCount}</span>
                      <span>最大深度：{jsonResult.maxDepth}</span>
                    </div>
                    <pre className="code-out">{jsonResult.formatted}</pre>
                    <div className="workbench-actions">
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void copyText(jsonResult.formatted)}
                      >
                        <Copy size={14} />
                        复制格式化
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void copyText(jsonResult.minified)}
                      >
                        复制压缩版
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => {
                          setSaveError(null);
                          setSaveConfirmText(formatJsonSummary(jsonResult));
                        }}
                      >
                        <Inbox size={14} />
                        存入收件箱
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {displayedKey === "time-converter" && (
            <div className="workbench-grid">
              <div className="workbench-pane">
                <div className="pane-bar">
                  <label htmlFor="time-input" className="kicker">
                    TIMESTAMP / ISO · 输入
                  </label>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setTimeInput(String(Math.floor(Date.now() / 1000)))}
                  >
                    <Clock size={14} />
                    填入当前秒
                  </button>
                </div>
                <input
                  id="time-input"
                  type="text"
                  aria-label="时间戳或 ISO 字符串"
                  value={timeInput}
                  placeholder="例如 1797330000 或 2026-12-15T04:30:00Z"
                  onChange={(e) => setTimeInput(e.target.value)}
                />
                <div className="mt-3">
                  <button
                    type="button"
                    className="link-btn"
                    disabled={!timeInput}
                    onClick={() => setTimeInput("")}
                  >
                    <Eraser size={14} />
                    清空
                  </button>
                </div>
              </div>

              <div className="workbench-pane">
                <div className="pane-bar">
                  <span className="kicker">CONVERTED · 换算结果（{timeZone}）</span>
                </div>
                {!timeResult ? (
                  <p className="muted py-6">支持 Unix 秒、毫秒或标准 ISO-8601 字符串。</p>
                ) : !timeResult.ok ? (
                  <p role="alert" className="error">
                    {timeResult.error}
                  </p>
                ) : (
                  <>
                    <div className="stat-grid">
                      <div className="stat-box">
                        <span>所有者时区</span>
                        <b className="small-val">{timeResult.localFormatted}</b>
                      </div>
                      <div className="stat-box">
                        <span>ISO UTC</span>
                        <b className="small-val">{timeResult.utcIso}</b>
                      </div>
                      <div className="stat-box">
                        <span>Unix 秒</span>
                        <b className="small-val">{timeResult.unixSeconds}</b>
                      </div>
                      <div className="stat-box">
                        <span>Unix 毫秒</span>
                        <b className="small-val">{timeResult.unixMillis}</b>
                      </div>
                    </div>
                    <div className="workbench-actions">
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void copyText(
                            `${timeResult.localFormatted} | ${timeResult.utcIso} | ${timeResult.unixSeconds}`,
                          )
                        }
                      >
                        <Copy size={14} />
                        复制换算
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => {
                          setSaveError(null);
                          setSaveConfirmText(formatTimestampSummary(timeResult, timeZone));
                        }}
                      >
                        <Inbox size={14} />
                        存入收件箱
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
        )}

        <footer className="site-footer">
          <span>EVANTHE SPACE · TOOLBOX</span>
          <span className="sp" />
          <span className="m1-tz-label">{timeZone}</span>
          <span>本地工具台 · 零上传</span>
        </footer>
      </main>

      <div role="status" className="message">
        {notice && <div>{notice}</div>}
      </div>

      {saveConfirmText && (
        <Modal
          title="确认将结果存入收件箱"
          close={() => setSaveConfirmText(null)}
          dirty={savingToInbox}
        >
          <p className="hint mb-3">
            以下摘要将作为一条新的快速记录保存到首页收件箱，原始输入文本不会被上传或保存：
          </p>
          <pre className="code-out">{saveConfirmText}</pre>
          {saveError && (
            <p role="alert" className="error">
              {saveError}
            </p>
          )}
          <div className="mt-5 flex items-center justify-end gap-3">
            <button
              type="button"
              className="link-btn"
              onClick={() => setSaveConfirmText(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={savingToInbox}
              onClick={() => void confirmSaveToInbox()}
            >
              <Check size={14} />
              {savingToInbox ? "写入中…" : "确认存入收件箱"}
            </button>
          </div>
        </Modal>
      )}

      {plannedModal && (
        <Modal title={plannedModal.name} close={() => setPlannedModal(null)}>
          <div className="scope" data-space={plannedModal.key}>
            <div className="scope-head">
              <strong>{plannedModal.title}</strong>
              <span className="phase-pill">{plannedModal.phase}</span>
            </div>
            <p>{plannedModal.scope}</p>
          </div>
          <p className="hint mt-5">{plannedModal.phase} 规划中，此入口展示设计范围与数据边界。</p>
        </Modal>
      )}
    </div>
  );
}
