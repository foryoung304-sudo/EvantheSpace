import type { ExperimentState, ResearchQuestionState } from "@/server/db/schema";

export const MAX_RESEARCH_TITLE_LEN = 200;
export const MAX_RESEARCH_TEXT_LEN = 20_000;
export const MAX_VERSION_LABEL_LEN = 80;

export function normalizeDoi(raw: unknown): { doi: string | null; normalizedDoi: string | null } {
  if (typeof raw !== "string") return { doi: null, normalizedDoi: null };
  const trimmed = raw.trim();
  if (!trimmed) return { doi: null, normalizedDoi: null };
  const cleaned = trimmed
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .trim();
  if (!cleaned) return { doi: null, normalizedDoi: null };
  return { doi: cleaned, normalizedDoi: cleaned.toLowerCase() };
}

export interface PaperBacklinkDto {
  id: string;
  kind: "notes" | "research_questions";
  summary: string;
}

export interface PaperDto {
  id: string;
  title: string;
  authors: string | null;
  publishedYear: number | null;
  doi: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  backlinks: PaperBacklinkDto[];
}

export interface QuestionLinkedPaperDto {
  id: string;
  title: string;
  doi: string | null;
}

export interface QuestionHomeBacklinkDto {
  id: string;
  kind: "focus_items" | "captures";
  summary: string;
  localDate?: string;
}

export interface ResearchQuestionDto {
  id: string;
  title: string;
  description: string | null;
  state: ResearchQuestionState;
  conclusion: string | null;
  experimentCount: number;
  linkedPapers: QuestionLinkedPaperDto[];
  homeBacklinks: QuestionHomeBacklinkDto[];
  createdAt: string;
  updatedAt: string;
}

export interface DatasetVersionDto {
  id: string;
  datasetId: string;
  datasetName: string;
  versionLabel: string;
  source: string | null;
  description: string | null;
  lockedByCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DatasetDto {
  id: string;
  name: string;
  description: string | null;
  versions: DatasetVersionDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ModelVersionDto {
  id: string;
  modelId: string;
  modelName: string;
  versionLabel: string;
  source: string | null;
  description: string | null;
  lockedByCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ModelDto {
  id: string;
  name: string;
  description: string | null;
  versions: ModelVersionDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ExperimentBoundVersionDto {
  id: string;
  assetName: string;
  versionLabel: string;
}

export interface ExperimentLinkedProjectDto {
  id: string;
  title: string;
}

export interface ExperimentDto {
  id: string;
  questionId: string;
  questionTitle: string;
  title: string;
  state: ExperimentState;
  protocol: string;
  parameters: Record<string, unknown> | null;
  result: string | null;
  startedAt: string | null;
  endedAt: string | null;
  datasetVersions: ExperimentBoundVersionDto[];
  modelVersions: ExperimentBoundVersionDto[];
  linkedProjects: ExperimentLinkedProjectDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ResearchOverviewDto {
  papers: PaperDto[];
  questions: ResearchQuestionDto[];
  datasets: DatasetDto[];
  models: ModelDto[];
  experiments: ExperimentDto[];
}
