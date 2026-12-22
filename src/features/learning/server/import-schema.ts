import {
  isValidIsoDate,
  MAX_FOCUS_TITLE_LEN,
  normalizeFocusTitle,
} from "@/features/home/server/types";
import {
  MAX_LEARNING_BODY_LEN,
  MAX_NOTE_TITLE_LEN,
  MAX_PATH_GOAL_LEN,
  MAX_PATH_TITLE_LEN,
  MAX_STEP_TITLE_LEN,
  normalizeOptionalText,
  normalizeRequiredText,
} from "./types";

export const LEARNING_IMPORT_SCHEMA_VERSION = "evanthe.learning.sync.v1" as const;

export const MAX_IMPORT_RAW_CHARS = 120_000;
export const MAX_IMPORT_PATHS = 20;
export const MAX_IMPORT_STEPS_PER_PATH = 50;
export const MAX_IMPORT_LOGS = 30;
export const MAX_IMPORT_NOTES = 20;
export const MAX_IMPORT_FOCUS = 12;
export const MAX_IMPORT_SUMMARY_LEN = 300;

const ALLOWED_TOP_KEYS = new Set([
  "schemaVersion",
  "date",
  "summary",
  "paths",
  "logs",
  "notes",
  "dailyFocus",
]);

const ALLOWED_PATH_KEYS = new Set(["title", "goal", "steps"]);
const ALLOWED_STEP_KEYS = new Set(["title", "suggestedDone"]);
const ALLOWED_LOG_KEYS = new Set(["date", "pathTitle", "stepTitle", "body"]);
const ALLOWED_NOTE_KEYS = new Set(["title", "body", "pathTitle", "stepTitle"]);
const ALLOWED_FOCUS_KEYS = new Set(["date", "title"]);

/**
 * Keys that represent isolated/sensitive domains (especially Journal & auth).
 * Any occurrence anywhere in the payload is rejected immediately.
 */
const FORBIDDEN_DOMAIN_KEYS = new Set([
  "journal",
  "journals",
  "journalentries",
  "journal_entries",
  "diary",
  "diaries",
  "letter",
  "letters",
  "idea",
  "ideas",
  "owner",
  "owners",
  "password",
  "passwordhash",
  "password_hash",
  "session",
  "sessions",
  "files",
  "attachments",
  "secret",
  "secrets",
  "token",
  "tokens",
]);

export interface NormalizedImportStep {
  title: string;
  suggestedDone: boolean;
}

export interface NormalizedImportPath {
  title: string;
  goal: string | null;
  steps: NormalizedImportStep[];
}

export interface NormalizedImportLog {
  localDate: string;
  pathTitle: string | null;
  stepTitle: string | null;
  body: string;
}

export interface NormalizedImportNote {
  title: string;
  body: string;
  pathTitle: string | null;
  stepTitle: string | null;
}

export interface NormalizedImportFocus {
  localDate: string;
  title: string;
}

export interface NormalizedLearningImportPayload {
  schemaVersion: typeof LEARNING_IMPORT_SCHEMA_VERSION;
  date: string;
  summary: string | null;
  paths: NormalizedImportPath[];
  logs: NormalizedImportLog[];
  notes: NormalizedImportNote[];
  dailyFocus: NormalizedImportFocus[];
}

export type ParseImportResult =
  | { ok: true; payload: NormalizedLearningImportPayload }
  | { ok: false; error: string; issues: string[] };

export function normalizeMatchKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Accepts either raw JSON text or a ChatGPT reply containing a single fenced ```json ... ``` block.
 */
export function extractJsonFromText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function findForbiddenKeys(value: unknown, pathPrefix: string, found: string[]): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      findForbiddenKeys(value[i], `${pathPrefix}[${i}]`, found);
    }
    return;
  }
  if (!isPlainRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = key.trim().toLowerCase();
    const loc = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (FORBIDDEN_DOMAIN_KEYS.has(normalizedKey) || normalizedKey.includes("journal")) {
      found.push(loc);
    }
    findForbiddenKeys(child, loc, found);
  }
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  label: string,
  issues: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issues.push(`${label} 包含未允许的字段「${key}」`);
    }
  }
}

export function parseLearningImportInput(
  rawInput: unknown,
  defaultDate: string,
): ParseImportResult {
  if (!isValidIsoDate(defaultDate)) {
    return {
      ok: false,
      error: "服务端默认日期无效",
      issues: ["服务端默认日期无效"],
    };
  }

  let parsed: unknown;
  if (typeof rawInput === "string") {
    if (!rawInput.trim()) {
      return {
        ok: false,
        error: "请先粘贴 ChatGPT 生成的结构化 JSON",
        issues: ["输入为空"],
      };
    }
    if (rawInput.length > MAX_IMPORT_RAW_CHARS) {
      return {
        ok: false,
        error: `导入文本过长（超过 ${MAX_IMPORT_RAW_CHARS} 字符上限）`,
        issues: [`输入长度超过 ${MAX_IMPORT_RAW_CHARS} 字符`],
      };
    }
    const extracted = extractJsonFromText(rawInput);
    try {
      parsed = JSON.parse(extracted);
    } catch {
      return {
        ok: false,
        error: "JSON 格式解析失败，请确认已完整复制 ChatGPT 输出的 JSON 代码块",
        issues: ["无效 JSON 语法"],
      };
    }
  } else if (isPlainRecord(rawInput)) {
    parsed = rawInput;
  } else {
    return {
      ok: false,
      error: "导入载荷必须为 JSON 对象或 JSON 文本",
      issues: ["顶层类型无效"],
    };
  }

  if (!isPlainRecord(parsed)) {
    return {
      ok: false,
      error: "导入 JSON 顶层必须是一个对象（{ ... }）",
      issues: ["顶层不是 JSON 对象"],
    };
  }

  // Hard privacy boundary check BEFORE any field validation
  const forbidden: string[] = [];
  findForbiddenKeys(parsed, "", forbidden);
  if (forbidden.length > 0) {
    return {
      ok: false,
      error: `安全边界拒绝：检测到受隔离或敏感字段（${forbidden.slice(0, 4).join("、")}），Journal 与系统凭据永久禁止 AI 访问`,
      issues: forbidden.map((f) => `禁止字段：${f}`),
    };
  }

  const issues: string[] = [];
  checkAllowedKeys(parsed, ALLOWED_TOP_KEYS, "顶层", issues);

  if (parsed.schemaVersion !== LEARNING_IMPORT_SCHEMA_VERSION) {
    issues.push(
      `schemaVersion 必须为 "${LEARNING_IMPORT_SCHEMA_VERSION}"（当前为 ${JSON.stringify(parsed.schemaVersion ?? null)}）`,
    );
  }

  let payloadDate = defaultDate;
  if (parsed.date !== undefined && parsed.date !== null && parsed.date !== "") {
    if (typeof parsed.date !== "string" || !isValidIsoDate(parsed.date.trim())) {
      issues.push("顶层 date 必须为合法 YYYY-MM-DD 日期");
    } else {
      payloadDate = parsed.date.trim();
    }
  }

  let summary: string | null = null;
  if (parsed.summary !== undefined && parsed.summary !== null) {
    const summaryCheck = normalizeOptionalText(parsed.summary, "摘要 summary", MAX_IMPORT_SUMMARY_LEN);
    if (!summaryCheck.ok) {
      issues.push(summaryCheck.error);
    } else {
      summary = summaryCheck.value;
    }
  }

  // 1. paths
  const paths: NormalizedImportPath[] = [];
  const seenPathKeys = new Set<string>();
  if (parsed.paths !== undefined) {
    if (!Array.isArray(parsed.paths)) {
      issues.push("paths 必须为数组");
    } else if (parsed.paths.length > MAX_IMPORT_PATHS) {
      issues.push(`paths 单次最多导入 ${MAX_IMPORT_PATHS} 条路线`);
    } else {
      for (let i = 0; i < parsed.paths.length; i++) {
        const rawPath = parsed.paths[i];
        const label = `paths[${i}]`;
        if (!isPlainRecord(rawPath)) {
          issues.push(`${label} 必须为对象`);
          continue;
        }
        checkAllowedKeys(rawPath, ALLOWED_PATH_KEYS, label, issues);

        const titleCheck = normalizeRequiredText(rawPath.title, `${label}.title`, MAX_PATH_TITLE_LEN);
        if (!titleCheck.ok) {
          issues.push(titleCheck.error);
          continue;
        }
        const pathKey = normalizeMatchKey(titleCheck.value);
        if (seenPathKeys.has(pathKey)) {
          issues.push(`${label} 与前面的路线「${titleCheck.value}」重名，请合并后再导入`);
          continue;
        }
        seenPathKeys.add(pathKey);

        const goalCheck = normalizeOptionalText(rawPath.goal, `${label}.goal`, MAX_PATH_GOAL_LEN);
        if (!goalCheck.ok) {
          issues.push(goalCheck.error);
        }

        const steps: NormalizedImportStep[] = [];
        const seenStepKeys = new Set<string>();
        if (rawPath.steps !== undefined) {
          if (!Array.isArray(rawPath.steps)) {
            issues.push(`${label}.steps 必须为数组`);
          } else if (rawPath.steps.length > MAX_IMPORT_STEPS_PER_PATH) {
            issues.push(`${label}.steps 单条路线最多包含 ${MAX_IMPORT_STEPS_PER_PATH} 个节点`);
          } else {
            for (let j = 0; j < rawPath.steps.length; j++) {
              const rawStep = rawPath.steps[j];
              const stepLabel = `${label}.steps[${j}]`;
              if (!isPlainRecord(rawStep)) {
                issues.push(`${stepLabel} 必须为对象`);
                continue;
              }
              checkAllowedKeys(rawStep, ALLOWED_STEP_KEYS, stepLabel, issues);
              const stepTitleCheck = normalizeRequiredText(
                rawStep.title,
                `${stepLabel}.title`,
                MAX_STEP_TITLE_LEN,
              );
              if (!stepTitleCheck.ok) {
                issues.push(stepTitleCheck.error);
                continue;
              }
              const stepKey = normalizeMatchKey(stepTitleCheck.value);
              if (seenStepKeys.has(stepKey)) {
                issues.push(`${stepLabel} 在同一路线内重复出现「${stepTitleCheck.value}」`);
                continue;
              }
              seenStepKeys.add(stepKey);

              if (
                rawStep.suggestedDone !== undefined &&
                typeof rawStep.suggestedDone !== "boolean"
              ) {
                issues.push(`${stepLabel}.suggestedDone 必须为布尔值 true/false`);
                continue;
              }
              steps.push({
                title: stepTitleCheck.value,
                suggestedDone: rawStep.suggestedDone === true,
              });
            }
          }
        }

        paths.push({
          title: titleCheck.value,
          goal: goalCheck.ok ? goalCheck.value : null,
          steps,
        });
      }
    }
  }

  // 2. logs
  const logs: NormalizedImportLog[] = [];
  if (parsed.logs !== undefined) {
    if (!Array.isArray(parsed.logs)) {
      issues.push("logs 必须为数组");
    } else if (parsed.logs.length > MAX_IMPORT_LOGS) {
      issues.push(`logs 单次最多导入 ${MAX_IMPORT_LOGS} 条日志`);
    } else {
      for (let i = 0; i < parsed.logs.length; i++) {
        const rawLog = parsed.logs[i];
        const label = `logs[${i}]`;
        if (!isPlainRecord(rawLog)) {
          issues.push(`${label} 必须为对象`);
          continue;
        }
        checkAllowedKeys(rawLog, ALLOWED_LOG_KEYS, label, issues);

        let logDate = payloadDate;
        if (rawLog.date !== undefined && rawLog.date !== null && rawLog.date !== "") {
          if (typeof rawLog.date !== "string" || !isValidIsoDate(rawLog.date.trim())) {
            issues.push(`${label}.date 必须为合法 YYYY-MM-DD 日期`);
            continue;
          }
          logDate = rawLog.date.trim();
        }

        const bodyCheck = normalizeRequiredText(rawLog.body, `${label}.body`, MAX_LEARNING_BODY_LEN);
        if (!bodyCheck.ok) {
          issues.push(bodyCheck.error);
          continue;
        }

        const pathTitleCheck = normalizeOptionalText(
          rawLog.pathTitle,
          `${label}.pathTitle`,
          MAX_PATH_TITLE_LEN,
        );
        const stepTitleCheck = normalizeOptionalText(
          rawLog.stepTitle,
          `${label}.stepTitle`,
          MAX_STEP_TITLE_LEN,
        );
        if (!pathTitleCheck.ok) issues.push(pathTitleCheck.error);
        if (!stepTitleCheck.ok) issues.push(stepTitleCheck.error);

        const pathTitle = pathTitleCheck.ok ? pathTitleCheck.value : null;
        const stepTitle = stepTitleCheck.ok ? stepTitleCheck.value : null;
        if (stepTitle && !pathTitle) {
          issues.push(`${label} 指定了 stepTitle 时必须同时指定 pathTitle，避免误挂其他路线`);
          continue;
        }

        logs.push({
          localDate: logDate,
          pathTitle,
          stepTitle,
          body: bodyCheck.value,
        });
      }
    }
  }

  // 3. notes
  const notes: NormalizedImportNote[] = [];
  const seenNoteKeys = new Set<string>();
  if (parsed.notes !== undefined) {
    if (!Array.isArray(parsed.notes)) {
      issues.push("notes 必须为数组");
    } else if (parsed.notes.length > MAX_IMPORT_NOTES) {
      issues.push(`notes 单次最多导入 ${MAX_IMPORT_NOTES} 篇笔记`);
    } else {
      for (let i = 0; i < parsed.notes.length; i++) {
        const rawNote = parsed.notes[i];
        const label = `notes[${i}]`;
        if (!isPlainRecord(rawNote)) {
          issues.push(`${label} 必须为对象`);
          continue;
        }
        checkAllowedKeys(rawNote, ALLOWED_NOTE_KEYS, label, issues);

        const titleCheck = normalizeRequiredText(rawNote.title, `${label}.title`, MAX_NOTE_TITLE_LEN);
        const bodyCheck = normalizeRequiredText(rawNote.body, `${label}.body`, MAX_LEARNING_BODY_LEN);
        if (!titleCheck.ok) issues.push(titleCheck.error);
        if (!bodyCheck.ok) issues.push(bodyCheck.error);
        if (!titleCheck.ok || !bodyCheck.ok) continue;

        const noteKey = normalizeMatchKey(titleCheck.value);
        if (seenNoteKeys.has(noteKey)) {
          issues.push(`${label} 与前面的笔记「${titleCheck.value}」重名`);
          continue;
        }
        seenNoteKeys.add(noteKey);

        const pathTitleCheck = normalizeOptionalText(
          rawNote.pathTitle,
          `${label}.pathTitle`,
          MAX_PATH_TITLE_LEN,
        );
        const stepTitleCheck = normalizeOptionalText(
          rawNote.stepTitle,
          `${label}.stepTitle`,
          MAX_STEP_TITLE_LEN,
        );
        if (!pathTitleCheck.ok) issues.push(pathTitleCheck.error);
        if (!stepTitleCheck.ok) issues.push(stepTitleCheck.error);

        const pathTitle = pathTitleCheck.ok ? pathTitleCheck.value : null;
        const stepTitle = stepTitleCheck.ok ? stepTitleCheck.value : null;
        if (stepTitle && !pathTitle) {
          issues.push(`${label} 指定了 stepTitle 时必须同时指定 pathTitle，避免误挂其他路线`);
          continue;
        }

        notes.push({
          title: titleCheck.value,
          body: bodyCheck.value,
          pathTitle,
          stepTitle,
        });
      }
    }
  }

  // 4. dailyFocus
  const dailyFocus: NormalizedImportFocus[] = [];
  if (parsed.dailyFocus !== undefined) {
    if (!Array.isArray(parsed.dailyFocus)) {
      issues.push("dailyFocus 必须为数组");
    } else if (parsed.dailyFocus.length > MAX_IMPORT_FOCUS) {
      issues.push(`dailyFocus 单次最多导入 ${MAX_IMPORT_FOCUS} 条每日关注`);
    } else {
      for (let i = 0; i < parsed.dailyFocus.length; i++) {
        const rawFocus = parsed.dailyFocus[i];
        const label = `dailyFocus[${i}]`;
        if (!isPlainRecord(rawFocus)) {
          issues.push(`${label} 必须为对象`);
          continue;
        }
        checkAllowedKeys(rawFocus, ALLOWED_FOCUS_KEYS, label, issues);

        let focusDate = payloadDate;
        if (rawFocus.date !== undefined && rawFocus.date !== null && rawFocus.date !== "") {
          if (typeof rawFocus.date !== "string" || !isValidIsoDate(rawFocus.date.trim())) {
            issues.push(`${label}.date 必须为合法 YYYY-MM-DD 日期`);
            continue;
          }
          focusDate = rawFocus.date.trim();
        }

        const titleCheck = normalizeFocusTitle(rawFocus.title);
        if (!titleCheck.ok) {
          issues.push(`${label}.title: ${titleCheck.error}（上限 ${MAX_FOCUS_TITLE_LEN} 字）`);
          continue;
        }

        dailyFocus.push({
          localDate: focusDate,
          title: titleCheck.title,
        });
      }
    }
  }

  if (
    issues.length === 0 &&
    paths.length === 0 &&
    logs.length === 0 &&
    notes.length === 0 &&
    dailyFocus.length === 0
  ) {
    issues.push("导入内容为空：至少需要包含 paths、logs、notes 或 dailyFocus 中的一项");
  }

  if (issues.length > 0) {
    return {
      ok: false,
      error: issues[0],
      issues,
    };
  }

  return {
    ok: true,
    payload: {
      schemaVersion: LEARNING_IMPORT_SCHEMA_VERSION,
      date: payloadDate,
      summary,
      paths,
      logs,
      notes,
      dailyFocus,
    },
  };
}

export interface LearningPromptContext {
  today: string;
  timeZone: string;
  paths: Array<{
    title: string;
    goal: string | null;
    steps: Array<{ title: string; done: boolean }>;
  }>;
  upcomingFocusSlots: Array<{
    date: string;
    used: number;
    remaining: number;
    titles: string[];
  }>;
}

/**
 * Generates a ready-to-paste ChatGPT Plus Project / Custom GPT instruction block
 * containing ONLY non-sensitive Learning paths/steps & Focus slot availability (zero Journal data).
 */
export function buildChatGptSyncPrompt(context: LearningPromptContext): string {
  const pathLines =
    context.paths.length === 0
      ? "- （当前尚无既有学习路线，可按需新建 paths）"
      : context.paths
          .map((p) => {
            const stepSummary =
              p.steps.length === 0
                ? "无节点"
                : p.steps.map((s) => `${s.done ? "[已完成]" : "[未完成]"} ${s.title}`).join("；");
            return `- 路线「${p.title}」${p.goal ? `（目标：${p.goal}）` : ""}：${stepSummary}`;
          })
          .join("\n");

  const focusLines = context.upcomingFocusSlots
    .map(
      (f) =>
        `- ${f.date}：已占 ${f.used}/3 槽，剩余 ${f.remaining} 槽${f.titles.length > 0 ? `（已有：${f.titles.join(" / ")}）` : ""}`,
    )
    .join("\n");

  return [
    "你是我的个人学习与毕设协作助手。平时按正常对话和我讨论、学习、拆解问题；每当我说「整理今天的学习记录」或「导出 Evanthe 同步 JSON」时，请根据我们今天的真实讨论进度，只输出一个严格符合下方契约的 ```json 代码块，供我粘贴导入 Evanthe Space（由我在页面上预览 Diff 并手动确认后入库）。",
    "",
    "【严格约束】",
    `1. schemaVersion 必须固定为 "${LEARNING_IMPORT_SCHEMA_VERSION}"，时区为 ${context.timeZone}，基准日期为 ${context.today}。`,
    "2. 只能输出白名单顶层字段：schemaVersion、date、summary、paths、logs、notes、dailyFocus；严禁包含任何 Journal、日记、心情、私人照片或未定义字段。",
    "3. 优先复用下方已有的路线名称（pathTitle）和节点名称（stepTitle），不要随意改写已有标题；确实需要拆新步骤时再加新节点。",
    "4. 仅在对话中我明确表示某节点已掌握/完成时，才为该节点标记 suggestedDone: true（系统默认不自动勾选，仍由我人工确认）。",
    "5. dailyFocus 每天最多 3 项，请结合下方剩余槽位安排今天或明天的核心学习计划（每条 <= 100 字）。",
    "6. 如今日无某类产出，可省略该数组或留空数组 []；不要编造未讨论过的内容。",
    "",
    "【当前学习路线快照（仅标题，不含隐私内容）】",
    pathLines,
    "",
    "【近期每日关注槽位】",
    focusLines,
    "",
    "【输出 JSON 模板】",
    "```json",
    JSON.stringify(
      {
        schemaVersion: LEARNING_IMPORT_SCHEMA_VERSION,
        date: context.today,
        summary: "一句话概括今日学习进展与明日重点",
        paths: [
          {
            title: "既有或新建路线名称",
            goal: "可选：仅新建路线时填写",
            steps: [
              { title: "既有或新建节点名称", suggestedDone: false },
            ],
          },
        ],
        logs: [
          {
            date: context.today,
            pathTitle: "可选：所属路线名称",
            stepTitle: "可选：关联节点名称（填此项必须同时填 pathTitle）",
            body: "今天实际学懂了什么、卡在哪里、得出了什么结论",
          },
        ],
        notes: [
          {
            title: "可选：值得长期沉淀的新笔记标题（不与既有笔记重名）",
            pathTitle: "可选：所属路线名称",
            stepTitle: "可选：关联节点名称",
            body: "结构化知识要点",
          },
        ],
        dailyFocus: [
          {
            date: context.today,
            title: "可选：今日/明日最核心的 1-3 项学习计划",
          },
        ],
      },
      null,
      2,
    ),
    "```",
  ].join("\n");
}
