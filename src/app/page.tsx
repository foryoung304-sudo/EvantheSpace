import { redirect } from "next/navigation";
import { HomeWorkspace } from "@/features/home/home-workspace";
import { listCaptures } from "@/features/home/server/capture-service";
import { listFocusByRange } from "@/features/home/server/focus-service";
import { listTimelineEvents } from "@/features/home/server/timeline-service";
import { formatIsoDateInZone, shiftIsoDate } from "@/features/home/server/types";
import {
  listLearningLogs,
  listLearningPaths,
  listNotes,
} from "@/features/learning/server/learning-service";
import { listProjects } from "@/features/projects/server/projects-service";
import {
  listExperiments,
  listPapers,
  listResearchQuestions,
} from "@/features/research/server/research-service";
import { listToolFavorites } from "@/features/toolbox/server/favorites-service";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string }>;
}) {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  const today = formatIsoDateInZone(Date.now(), session.timeZone);
  const from = shiftIsoDate(today, -45);
  const to = shiftIsoDate(today, 45);

  const db = await getDb();
  const [
    focusItems,
    activeCaptures,
    archivedCaptures,
    recent,
    toolFavorites,
    learningPaths,
    learningLogs,
    learningNotes,
    questionList,
    paperList,
    experimentList,
    projectList,
  ] = await Promise.all([
    listFocusByRange(db, from, to),
    listCaptures(db, { archived: false }),
    listCaptures(db, { archived: true }),
    listTimelineEvents(db, { timeZone: session.timeZone, limit: 6 }),
    listToolFavorites(db),
    listLearningPaths(db),
    listLearningLogs(db),
    listNotes(db),
    listResearchQuestions(db),
    listPapers(db),
    listExperiments(db),
    listProjects(db),
  ]);

  const learningStepTotal = learningPaths.reduce((acc, p) => acc + p.steps.length, 0);
  const learningStepDone = learningPaths.reduce(
    (acc, p) => acc + p.steps.filter((s) => Boolean(s.completedAt)).length,
    0,
  );
  const researchResolvedCount = questionList.filter((q) => q.state === "resolved").length;
  const researchExperimentSucceededCount = experimentList.filter(
    (e) => e.state === "succeeded",
  ).length;
  const projectActiveCount = projectList.filter((p) => p.state === "active").length;
  const projectAdrCount = projectList.reduce((acc, p) => acc + p.architectureRecords.length, 0);
  const projectMilestoneTotal = projectList.reduce((acc, p) => acc + p.milestones.length, 0);
  const projectMilestoneDone = projectList.reduce(
    (acc, p) => acc + p.milestones.filter((m) => Boolean(m.completedAt)).length,
    0,
  );

  return (
    <HomeWorkspace
      initialOverview={{
        timeZone: session.timeZone,
        today,
        from,
        to,
        focusItems,
        activeCaptures,
        archivedCaptures,
        recentEvents: recent.events,
        toolboxFavoriteCount: toolFavorites.length,
        learningPathCount: learningPaths.length,
        learningStepTotal,
        learningStepDone,
        learningLogCount: learningLogs.length,
        learningNoteCount: learningNotes.length,
        researchQuestionCount: questionList.length,
        researchResolvedCount,
        researchPaperCount: paperList.length,
        researchExperimentCount: experimentList.length,
        researchExperimentSucceededCount,
        projectCount: projectList.length,
        projectActiveCount,
        projectAdrCount,
        projectMilestoneTotal,
        projectMilestoneDone,
        openTimelineInitially: params.open === "timeline",
      }}
    />
  );
}
