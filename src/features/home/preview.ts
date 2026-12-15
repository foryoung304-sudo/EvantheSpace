import type { FocusDto } from "@/features/home/server/types";
import type { ItemKind, TimelineAction } from "@/server/db/schema";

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
export const MAX_FOCUS = 3;

export function timelineActionLabel(kind: ItemKind, action: TimelineAction): string {
  if (action === "created") {
    const createLabels: Partial<Record<ItemKind, string>> = {
      focus_items: "添加关注",
      captures: "快速记录",
      learning_paths: "新建路线",
      learning_logs: "学习日志",
      notes: "知识笔记",
      papers: "收录论文",
      research_questions: "研究问题",
      dataset_versions: "数据版本",
      model_versions: "模型版本",
      experiments: "新建实验",
      projects: "新建项目",
      architecture_records: "架构决策",
      development_logs: "开发日志",
      milestones: "新里程碑",
    };
    return createLabels[kind] ?? "新建记录";
  }
  if (kind === "learning_steps") {
    if (action === "completed") return "完成节点";
    if (action === "reopened") return "重开节点";
  }
  if (kind === "milestones") {
    if (action === "completed") return "达成里程碑";
    if (action === "reopened") return "重开里程碑";
  }
  const map: Record<Exclude<TimelineAction, "created">, string> = {
    completed: "完成关注",
    reopened: "重新关注",
    archived: "归档速记",
    restored: "恢复速记",
    running: "实验运行",
    succeeded: "实验成功",
    failed: "实验失败",
    cancelled: "实验取消",
  };
  return map[action];
}

export function timelineActionColor(kind: ItemKind, action: TimelineAction): string {
  if (
    kind === "learning_paths" ||
    kind === "learning_steps" ||
    kind === "learning_logs" ||
    kind === "notes"
  ) {
    return "var(--learning)";
  }
  if (
    kind === "papers" ||
    kind === "research_questions" ||
    kind === "dataset_versions" ||
    kind === "model_versions" ||
    kind === "experiments"
  ) {
    return "var(--research)";
  }
  if (
    kind === "projects" ||
    kind === "architecture_records" ||
    kind === "development_logs" ||
    kind === "milestones"
  ) {
    return "var(--projects)";
  }
  if (action === "completed" || action === "succeeded") return "var(--learning)";
  if (action === "archived" || action === "cancelled") return "var(--muted)";
  if (action === "restored") return "var(--toolbox)";
  if (action === "failed") return "var(--projects)";
  if (action === "running") return "var(--research)";
  if (kind === "captures") return "var(--journal)";
  return "var(--home)";
}

export function hasFocusSpace(focusItems: FocusDto[], day: string, exceptId?: string) {
  return focusItems.filter((item) => item.localDate === day && item.id !== exceptId).length < MAX_FOCUS;
}

export const weekdays = ["日", "一", "二", "三", "四", "五", "六"];

export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

export function shift(day: string, count: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
}

export function weekOf(day: string) {
  const monday = shift(day, -((weekday(day) + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => shift(monday, i));
}

export function dayLabel(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return `${year}年${month}月${date}日`;
}

export function formatInZone(input: number | string | Date, timeZone: string) {
  const value = typeof input === "string" ? new Date(input) : input;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(value)
      .map((p) => [p.type, p.value]),
  );
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  const isoDay = `${parts.year}-${parts.month}-${parts.day}`;
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return {
    isoDay,
    dateText: `${y}年${m}月${d}日`,
    shortDate: `${parts.month}-${parts.day}`,
    weekName: `周${weekdays[wd]}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}
