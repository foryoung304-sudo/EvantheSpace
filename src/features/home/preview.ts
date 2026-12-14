export const spaces = [
  {
    key: "tools",
    name: "工具箱",
    title: "Toolbox",
    phase: "M3",
    scope: "收藏常用工具，在本地处理文本。只有你主动选择的结果才会进入收件箱。",
  },
  {
    key: "learn",
    name: "学习",
    title: "Learning",
    phase: "M3",
    scope: "把知识路线拆成节点，写下学习日志，整理可以反复查阅的知识笔记。",
  },
  {
    key: "research",
    name: "科研",
    title: "Research",
    phase: "M4",
    scope: "从研究问题回看论文、实验过程、数据集和模型的版本。",
  },
  {
    key: "projects",
    name: "项目",
    title: "Projects",
    phase: "M4",
    scope: "收藏项目档案，记录架构决策、开发日志和里程碑。",
  },
  {
    key: "journal",
    name: "日记",
    title: "Journal",
    phase: "M5",
    scope:
      "记录心情、照片、音乐和灵感，给未来写信。私人内容只在日记内查看，不会进入首页、搜索或时间线。",
  },
] as const;

export type Space = (typeof spaces)[number];
export type Entry = {
  id: number;
  text: string;
  day: string;
} & ({ type: "focus"; done: boolean } | { type: "capture" });
export type Activity = {
  target: number;
  action: "添加关注" | "完成关注" | "重新关注" | "快速记录" | "调整日期";
  time: number;
};

export type Preview = { entries: Entry[]; events: Activity[] };
export const MAX_FOCUS = 3;
type Change =
  | { kind: "add"; entry: Entry }
  | { kind: "toggle" | "remove"; id: number }
  | { kind: "edit"; id: number; text: string; day?: string };

export function hasSpace(entries: Entry[], day: string, except?: number) {
  return (
    entries.filter((e) => e.type === "focus" && e.day === day && e.id !== except).length < MAX_FOCUS
  );
}

export function updatePreview(state: Preview, change: Change & { time: number }): Preview {
  const { entries, events } = state;
  if (change.kind === "remove") {
    return {
      entries: entries.filter((e) => e.id !== change.id),
      events: events.filter((e) => e.target !== change.id),
    };
  }
  if (change.kind === "add") {
    const entry = change.entry;
    if (entry.type === "focus" && !hasSpace(entries, entry.day)) return state;
    return {
      entries: [entry, ...entries],
      events: [
        {
          target: entry.id,
          time: change.time,
          action: entry.type === "capture" ? "快速记录" : "添加关注",
        },
        ...events,
      ],
    };
  }
  const current = entries.find((e) => e.id === change.id);
  if (!current) return state;
  if (change.kind === "edit") {
    const day = current.type === "focus" && change.day ? change.day : current.day;
    const moved = day !== current.day;
    if (moved && !hasSpace(entries, day)) return state;
    return {
      entries: entries.map((e) => (e === current ? { ...e, text: change.text, day } : e)),
      events: moved
        ? [{ target: current.id, time: change.time, action: "调整日期" }, ...events]
        : events,
    };
  }
  if (current.type !== "focus") return state;
  return {
    entries: entries.map((e) => (e === current ? { ...current, done: !current.done } : e)),
    events: [
      { target: current.id, action: current.done ? "重新关注" : "完成关注", time: change.time },
      ...events,
    ],
  };
}

// Use UTC arithmetic only on calendar keys. This keeps the week independent of device time zone.
const zone = "Asia/Shanghai";
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short" });
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const calendarDay = (time: number) => calendar.format(time);
export const clockTime = (time: number) => clock.format(time);
export const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
export const weekday = (day: string) => new Date(day).getUTCDay();

export function shift(day: string, count: number) {
  return new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);
}

export function weekOf(day: string) {
  const monday = shift(day, -((weekday(day) + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => shift(monday, i));
}

export function dayLabel(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return `${year}年${month}月${date}日`;
}
