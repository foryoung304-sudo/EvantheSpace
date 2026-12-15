import type { ExperimentState, ProjectState } from "@/server/db/schema";

export const MAX_PROJECT_TITLE_LEN = 160;
export const MAX_PROJECT_BODY_LEN = 20_000;

export interface ArchitectureRecordDto {
  id: string;
  projectId: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface DevelopmentLogDto {
  id: string;
  projectId: string;
  localDate: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface MilestoneDto {
  id: string;
  projectId: string;
  title: string;
  dueDate: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectLinkedExperimentDto {
  id: string;
  title: string;
  state: ExperimentState;
  questionId: string;
}

export interface ProjectHomeBacklinkDto {
  id: string;
  kind: "focus_items" | "captures";
  summary: string;
  localDate?: string;
}

export interface ProjectDto {
  id: string;
  title: string;
  summary: string | null;
  state: ProjectState;
  architectureRecords: ArchitectureRecordDto[];
  developmentLogs: DevelopmentLogDto[];
  milestones: MilestoneDto[];
  linkedExperiments: ProjectLinkedExperimentDto[];
  homeBacklinks: ProjectHomeBacklinkDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectsOverviewDto {
  projects: ProjectDto[];
}
