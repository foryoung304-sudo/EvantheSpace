export type ToolKey = "text-stats" | "json-explorer" | "time-converter";

export interface ToolManifestEntry {
  key: ToolKey;
  code: string;
  name: string;
  englishName: string;
  summary: string;
  privacyNote: string;
  tags: readonly string[];
}

export const TOOL_REGISTRY: readonly ToolManifestEntry[] = [
  {
    key: "text-stats",
    code: "T-01",
    name: "文本统计台",
    englishName: "Text Inspector",
    summary: "本地统计字符、中文字数、英文词数、行数、段落与 UTF-8 字节，可主动将摘要存入收件箱。",
    privacyNote: "所有统计完全在浏览器本地完成，原文绝不上传或留存；关闭页面即清空。",
    tags: ["本地计算", "中文/换行", "可存摘要"],
  },
  {
    key: "json-explorer",
    code: "T-02",
    name: "JSON 格式化",
    englishName: "JSON Workbench",
    summary: "本地校验、缩进美化或压缩 JSON 结构，统计键数与嵌套深度，支持将摘要存入收件箱。",
    privacyNote: "仅在浏览器内存解析，不上传任何载荷，离开即清空。",
    tags: ["结构校验", "美化/压缩", "零上传"],
  },
  {
    key: "time-converter",
    code: "T-03",
    name: "时间戳换算",
    englishName: "Epoch & Zone",
    summary: "在 Unix 秒/毫秒、ISO-8601 UTC 与你的所有者时区之间即时互转，支持将换算结果存入收件箱。",
    privacyNote: "全部换算使用本地时钟与 Intl API，无网络请求。",
    tags: ["Unix/ISO", "所有者时区", "离线可用"],
  },
] as const;

const VALID_TOOL_KEYS = new Set<string>(TOOL_REGISTRY.map((t) => t.key));

export function isValidToolKey(key: string): key is ToolKey {
  return VALID_TOOL_KEYS.has(key);
}

export interface TextStatsResult {
  chars: number;
  charsNoSpaces: number;
  cjkChars: number;
  latinWords: number;
  lines: number;
  nonEmptyLines: number;
  paragraphs: number;
  utf8Bytes: number;
}

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g;

export function analyzeText(input: string): TextStatsResult {
  if (!input) {
    return {
      chars: 0,
      charsNoSpaces: 0,
      cjkChars: 0,
      latinWords: 0,
      lines: 0,
      nonEmptyLines: 0,
      paragraphs: 0,
      utf8Bytes: 0,
    };
  }

  const normalized = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const chars = Array.from(normalized).length;
  const charsNoSpaces = Array.from(normalized.replace(/\s/g, "")).length;
  const cjkChars = normalized.match(CJK_RE)?.length ?? 0;
  const latinWords = normalized.match(LATIN_WORD_RE)?.length ?? 0;
  const rawLines = normalized.split("\n");
  const lines = rawLines.length;
  const nonEmptyLines = rawLines.filter((line) => line.trim().length > 0).length;
  const paragraphs = normalized
    .split(/\n{2,}/)
    .filter((block) => block.trim().length > 0).length;
  const utf8Bytes = new TextEncoder().encode(input).length;

  return {
    chars,
    charsNoSpaces,
    cjkChars,
    latinWords,
    lines,
    nonEmptyLines,
    paragraphs,
    utf8Bytes,
  };
}

export function formatTextStatsSummary(stats: TextStatsResult): string {
  return [
    "【文本统计摘要】",
    `总字符：${stats.chars}（不含空白：${stats.charsNoSpaces}）`,
    `汉字：${stats.cjkChars} · 英文/数字词：${stats.latinWords}`,
    `行数：${stats.lines}（非空行：${stats.nonEmptyLines}）· 段落：${stats.paragraphs}`,
    `UTF-8 字节：${stats.utf8Bytes} B`,
  ].join("\n");
}

export interface JsonInspectSuccess {
  ok: true;
  formatted: string;
  minified: string;
  topType: string;
  keyCount: number;
  maxDepth: number;
}

export interface JsonInspectFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
  snippet?: string;
}

function positionToLineCol(text: string, pos: number): { line: number; column: number } {
  const safePos = Math.max(0, Math.min(pos, text.length));
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < safePos; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastBreak = i;
    }
  }
  return { line, column: safePos - lastBreak };
}

function buildErrorSnippet(text: string, line: number, column: number): string {
  const lines = text.split("\n");
  const rawLine = lines[line - 1] ?? "";
  const caretCol = Math.max(1, Math.min(column, rawLine.length + 1));
  return `${line} | ${rawLine}\n${" ".repeat(String(line).length + 3 + caretCol - 1)}^`;
}

function translateJsonError(rawMsg: string): string {
  if (/Unexpected end of JSON input/i.test(rawMsg)) {
    return "JSON 内容意外提前结束（可能缺少闭合括号或引号）";
  }
  if (/Expected property name or '}'/i.test(rawMsg)) {
    return "期望双引号包裹的属性名或闭合花括号 `}`（注意不能有多余尾逗号或单引号）";
  }
  if (/Expected double-quoted property name/i.test(rawMsg)) {
    return "属性名必须使用双引号";
  }
  if (/Expected ',' or '}'/i.test(rawMsg)) {
    return "对象成员之间缺少逗号 `,` 或闭合花括号 `}`";
  }
  if (/Expected ',' or ']'/i.test(rawMsg)) {
    return "数组元素之间缺少逗号 `,` 或闭合方括号 `]`";
  }
  if (/Expected ':' after property name/i.test(rawMsg)) {
    return "属性名后缺少冒号 `:`";
  }
  if (/Unterminated string/i.test(rawMsg)) {
    return "字符串缺少闭合双引号";
  }
  if (/Bad control character/i.test(rawMsg)) {
    return "字符串内包含未转义的控制字符或裸换行";
  }
  if (/Unexpected non-whitespace character after JSON/i.test(rawMsg)) {
    return "JSON 根对象之后存在多余字符";
  }
  const tokenMatch = /Unexpected token '?([^',\s]+)'?/i.exec(rawMsg);
  if (tokenMatch) {
    return `遇到意外字符「${tokenMatch[1]}」`;
  }
  return "JSON 语法无效，请检查引号、逗号与括号配对";
}

export function formatJsonSummary(result: JsonInspectSuccess): string {
  const preview =
    result.formatted.length > 600 ? `${result.formatted.slice(0, 600)}\n…` : result.formatted;
  return [
    "【JSON 结构摘要】",
    `类型：${result.topType} · 键总数：${result.keyCount} · 最大深度：${result.maxDepth}`,
    preview,
  ].join("\n");
}

export function formatTimestampSummary(
  result: {
    unixSeconds: number;
    unixMillis: number;
    utcIso: string;
    localFormatted: string;
  },
  timeZone: string,
): string {
  return [
    `【时间戳换算（${timeZone}）】`,
    `本地时间：${result.localFormatted}`,
    `ISO UTC：${result.utcIso}`,
    `Unix 秒：${result.unixSeconds} · 毫秒：${result.unixMillis}`,
  ].join("\n");
}

export function inspectJsonLocal(
  input: string,
  indent = 2,
): JsonInspectSuccess | JsonInspectFailure {
  const normalized = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized.trim()) {
    return { ok: false, error: "请粘贴 JSON 文本" };
  }
  try {
    const parsed: unknown = JSON.parse(normalized);
    let keyCount = 0;
    const walk = (node: unknown, depth: number): number => {
      if (Array.isArray(node)) {
        if (node.length === 0) return depth;
        return Math.max(...node.map((el) => walk(el, depth + 1)));
      }
      if (node && typeof node === "object") {
        const entries = Object.entries(node as Record<string, unknown>);
        keyCount += entries.length;
        if (entries.length === 0) return depth;
        return Math.max(...entries.map(([, v]) => walk(v, depth + 1)));
      }
      return depth;
    };
    const maxDepth = walk(parsed, 1);
    const topType = Array.isArray(parsed) ? `Array(${parsed.length})` : parsed === null ? "null" : typeof parsed;
    return {
      ok: true,
      formatted: JSON.stringify(parsed, null, indent),
      minified: JSON.stringify(parsed),
      topType,
      keyCount,
      maxDepth,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "";
    const reason = translateJsonError(rawMsg);
    const lcMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(rawMsg);
    const posMatch = /position\s+(\d+)/i.exec(rawMsg);
    let line: number | undefined;
    let column: number | undefined;
    if (lcMatch) {
      line = Number(lcMatch[1]);
      column = Number(lcMatch[2]);
    } else if (posMatch) {
      const lc = positionToLineCol(normalized, Number(posMatch[1]));
      line = lc.line;
      column = lc.column;
    } else if (/Unexpected end of JSON input/i.test(rawMsg)) {
      const lc = positionToLineCol(normalized, normalized.length);
      line = lc.line;
      column = lc.column;
    }

    if (line !== undefined && column !== undefined) {
      return {
        ok: false,
        error: `第 ${line} 行第 ${column} 列：${reason}`,
        line,
        column,
        snippet: buildErrorSnippet(normalized, line, column),
      };
    }
    return { ok: false, error: reason };
  }
}

export function convertTimestampLocal(
  raw: string,
  timeZone: string,
):
  | {
      ok: true;
      unixSeconds: number;
      unixMillis: number;
      utcIso: string;
      localFormatted: string;
    }
  | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "请输入时间戳或 ISO 日期时间" };

  let date: Date;
  if (/^-?\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return { ok: false, error: "时间戳超出范围" };
    // Treat 13+ digits (or >= 1e11) as milliseconds, shorter integers as seconds
    const ms = Math.abs(num) >= 1e11 ? num : num * 1000;
    date = new Date(ms);
  } else {
    date = new Date(trimmed);
  }

  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: "无法解析的时间格式，请输入 Unix 秒/毫秒或 ISO-8601 字符串" };
  }

  const localFormatted = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).format(date);

  return {
    ok: true,
    unixSeconds: Math.floor(date.getTime() / 1000),
    unixMillis: date.getTime(),
    utcIso: date.toISOString(),
    localFormatted,
  };
}
