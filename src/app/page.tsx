import { redirect } from "next/navigation";
import { HomeWorkspace } from "@/features/home/home-workspace";
import { listCaptures } from "@/features/home/server/capture-service";
import { listFocusByRange } from "@/features/home/server/focus-service";
import { listTimelineEvents } from "@/features/home/server/timeline-service";
import { formatIsoDateInZone, shiftIsoDate } from "@/features/home/server/types";
import { listLearningPaths, listNotes } from "@/features/learning/server/learning-service";
import { listProjects } from "@/features/projects/server/projects-service";
import { listExperiments, listPapers } from "@/features/research/server/research-service";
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
    learningNotes,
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
    listNotes(db),
    listPapers(db),
    listExperiments(db),
    listProjects(db),
  ]);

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
        learningNoteCount: learningNotes.length,
        researchPaperCount: paperList.length,
        researchExperimentCount: experimentList.length,
        projectCount: projectList.length,
        openTimelineInitially: params.open === "timeline",
      }}
    />
  );
}
