import { ArrowRight, Compass } from "lucide-react";
import { useRef, useState } from "react";
import { Modal } from "@/shared/ui/modal";
import {
  type Activity,
  calendarDay,
  clockTime,
  dayLabel,
  hasSpace,
  type Preview,
  type Space,
} from "./preview";

export type Panel =
  | { kind: "timeline" | "search" | "inbox" | "about" | "scene" }
  | { kind: "space"; space: Space }
  | { kind: "new"; day: string; source?: string; keepDraft?: boolean }
  | { kind: "edit"; id: number };

interface OverlayProps {
  panel: Panel;
  open: (panel: Panel) => void;
  close: () => void;
  state: Preview;
  remove: (id: number) => void;
  save: (text: string, day: string) => void;
  pin: (text: string) => void;
  clockOptions: React.ReactNode;
  time: string;
  today: string;
}

const actionColor: Record<Activity["action"], string> = {
  添加关注: "var(--home)",
  完成关注: "var(--learning)",
  重新关注: "var(--home)",
  快速记录: "var(--journal)",
  调整日期: "var(--research)",
};

export function ActivityList({
  state,
  edit,
  limit,
}: {
  state: Preview;
  edit: (id: number) => void;
  limit?: number;
}) {
  if (!state.events.length)
    return (
      <div className="empty">
        <Compass size={15} aria-hidden="true" />
        <p>还没有动态</p>
      </div>
    );
  const index = new Map(state.entries.map((entry) => [entry.id, entry]));
  return (
    <ul className="tl">
      {state.events.slice(0, limit).map((event) => (
        <li
          key={`${event.time}-${event.target}-${event.action}`}
          style={{ "--c": actionColor[event.action] } as React.CSSProperties}
        >
          <span className="dot" aria-hidden="true" />
          <button type="button" className="entry" onClick={() => edit(event.target)}>
            <span className="when">
              {calendarDay(event.time).slice(5)} {clockTime(event.time)}
            </span>
            <span className="excerpt">{index.get(event.target)?.text}</span>
            <span className="tag">{event.action}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Overlay({
  panel,
  open,
  close,
  state,
  remove,
  save,
  pin,
  clockOptions,
  today,
  time,
}: OverlayProps) {
  const entry = panel.kind === "edit" ? state.entries.find((e) => e.id === panel.id) : undefined;
  const source = panel.kind === "new" ? panel.source : undefined;
  const initial = entry?.text ?? source?.split(/\r?\n/)[0].slice(0, 100) ?? "";
  const firstDate = entry?.day ?? (panel.kind === "new" ? panel.day : today);
  const [date, setDate] = useState(firstDate);
  const [value, setValue] = useState(initial);
  const available = !!date && hasSpace(state.entries, date, entry?.id);
  const [confirm, setConfirm] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const edit = (id: number) => open({ kind: "edit", id });
  if (panel.kind === "space") {
    const { space } = panel;
    return (
      <Modal title={space.name} close={close}>
        <div className="scope" data-space={space.key}>
          <div className="scope-head">
            <strong>{space.title}</strong>
            <span className="phase-pill">{space.phase}</span>
          </div>
          <p>{space.scope}</p>
        </div>
        <p className="hint mt-5">{space.phase} 规划中，此入口仅展示设计范围。</p>
      </Modal>
    );
  }
  if (panel.kind === "about")
    return (
      <Modal title="Evanthe Space" close={close}>
        <p>
          这是 Milestone 0
          的本地预览。可以试用每日关注、快速记录和当前页面的动态。五个空间入口只展示规划。
        </p>
        <p className="mt-3">尚未启用登录或数据库。请使用测试文字，刷新或关闭页面后内容即清空。</p>
        <p className="hint mt-5">
          拖动速记的图钉或关注项的把手到日期上，也可以点击它们选日期。周历支持横滑和方向键，点击月份可展开月历。时间按上海时区显示。Ctrl
          / ⌘ + K 搜索，Ctrl / ⌘ + Enter 快速记录。
        </p>
      </Modal>
    );
  if (panel.kind === "scene")
    return (
      <Modal title="风景时钟" close={close}>
        <div className="scene">
          <div className="scene-core">
            <time dateTime={time}>
              {time.slice(0, 2)}
              <span>:</span>
              {time.slice(-2)}
            </time>
            <p>{today && dayLabel(today)}</p>
          </div>
          {clockOptions}
        </div>
      </Modal>
    );
  if (panel.kind === "timeline")
    return (
      <Modal title="时间线" close={close}>
        <p className="hint mb-3">仅显示本次预览中的首页动态</p>
        <ActivityList state={state} edit={edit} />
      </Modal>
    );
  if (panel.kind === "inbox" || panel.kind === "search") {
    const search = panel.kind === "search";
    const matches = state.entries.filter((e) =>
      search ? e.text.toLowerCase().includes(value.trim().toLowerCase()) : e.type === "capture",
    );
    return (
      <Modal title={search ? "搜索本页" : "收件箱"} close={close}>
        {search && (
          <input
            aria-label="搜索本页"
            value={value}
            type="search"
            placeholder="搜索关注和快速记录"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="mb-3"
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        <div className="dialog-list">
          {matches.map((e) => (
            <button
              type="button"
              key={e.id}
              className="entry"
              style={
                {
                  "--c": e.type === "focus" ? "var(--home)" : "var(--journal)",
                } as React.CSSProperties
              }
              onClick={() => edit(e.id)}
            >
              <span className="tag">{e.type === "focus" ? "关注" : "速记"}</span>
              <span className="excerpt">{e.text}</span>
              <span className="when">{e.day.slice(5)}</span>
              <ArrowRight size={14} className="entry-arrow" />
            </button>
          ))}
        </div>
        {!matches.length && (
          <p className="muted py-6">{value ? "没有匹配内容" : "这里还没有记录"}</p>
        )}
      </Modal>
    );
  }

  const isCapture = entry?.type === "capture";
  const title = isCapture ? "快速记录" : entry ? "编辑关注" : source ? "钉到日历" : "添加关注";
  return (
    <Modal title={title} close={close} dirty={value !== initial || date !== firstDate || confirm}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm && entry) remove(entry.id);
          else if (value.trim() && (isCapture || available)) save(value.trim(), date);
          else return;
          close();
        }}
      >
        {confirm ? (
          <p>删除后，相关的预览动态也会一并移除。此操作无法撤销。</p>
        ) : (
          <>
            <p className="hint mb-3">
              {source
                ? panel.kind === "new" && panel.keepDraft
                  ? "原文将同时放进临时收件箱，可单独修改关注标题。"
                  : "原文留在收件箱，可单独修改关注标题。"
                : "本地预览，刷新后清空"}
            </p>
            {!isCapture && (
              <label className="schedule-date">
                日期
                <input
                  type="date"
                  value={date}
                  aria-label="日期"
                  min="0001-01-01"
                  max="9999-12-31"
                  required
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            )}
            {!isCapture && !available && (
              <p role="alert" className="error">
                {date ? "这天已有 3 项关注，请另选一天。" : "请先选择日期。"}
              </p>
            )}
            {isCapture ? (
              <textarea
                aria-label="记录内容"
                rows={6}
                maxLength={2000}
                value={value}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setValue(e.target.value)}
              />
            ) : (
              <input
                type="text"
                aria-label="关注内容"
                placeholder="写下一件重要的事"
                maxLength={100}
                value={value}
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </>
        )}
        <div className="mt-5 flex items-center justify-end gap-3">
          {entry && !confirm && (
            <button
              type="button"
              className="delete mr-auto"
              onClick={() => {
                cancelButton.current?.focus();
                setConfirm(true);
              }}
            >
              删除
            </button>
          )}
          <button
            ref={cancelButton}
            type="button"
            className="link-btn"
            onClick={() => (confirm ? setConfirm(false) : close())}
          >
            取消
          </button>
          {isCapture && !confirm && (
            <button
              type="button"
              className="link-btn"
              disabled={value !== initial}
              title="修改后请先保存"
              onClick={() => pin(value)}
            >
              钉到日历
            </button>
          )}
          <button
            type="submit"
            formNoValidate={confirm}
            disabled={!confirm && (!value.trim() || (!isCapture && !available))}
            className="primary"
          >
            {confirm ? "确认删除" : entry ? "保存" : "添加"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
