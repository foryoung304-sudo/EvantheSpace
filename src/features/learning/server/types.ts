export const MAX_PATH_TITLE_LEN = 120;
export const MAX_PATH_GOAL_LEN = 500;
export const MAX_STEP_TITLE_LEN = 120;
export const MAX_NOTE_TITLE_LEN = 160;
export const MAX_LEARNING_BODY_LEN = 20_000;

export interface LearningStepDto {
  id: string;
  pathId: string;
  position: number;
  title: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LearningPathDto {
  id: string;
  title: string;
  goal: string | null;
  steps: LearningStepDto[];
  totalSteps: number;
  completedSteps: number;
  progressPercent: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface LearningLogDto {
  id: string;
  stepId: string | null;
  stepTitle: string | null;
  pathId: string | null;
  pathTitle: string | null;
  localDate: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface NoteBacklinkDto {
  id: string;
  kind: "focus_items" | "captures";
  summary: string;
  localDate?: string;
}

export interface NoteDto {
  id: string;
  stepId: string | null;
  stepTitle: string | null;
  pathId: string | null;
  pathTitle: string | null;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  backlinks?: NoteBacklinkDto[];
}

export interface LearningOverviewDto {
  paths: LearningPathDto[];
  logs: LearningLogDto[];
  notes: NoteDto[];
}

export function normalizeRequiredText(
  raw: unknown,
  label: string,
  maxLen: number,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: `${label}不能为空` };
  const value = raw.trim();
  if (!value) return { ok: false, error: `${label}不能为空` };
  if (value.length > maxLen) {
    return { ok: false, error: `${label}不能超过 ${maxLen} 个字符` };
  }
  return { ok: true, value };
}

export function normalizeOptionalText(
  raw: unknown,
  label: string,
  maxLen: number,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: `${label}格式无效` };
  const value = raw.trim();
  if (!value) return { ok: true, value: null };
  if (value.length > maxLen) {
    return { ok: false, error: `${label}不能超过 ${maxLen} 个字符` };
  }
  return { ok: true, value };
}
