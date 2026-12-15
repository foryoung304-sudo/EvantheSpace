import { redirect } from "next/navigation";
import { formatIsoDateInZone } from "@/features/home/server/types";
import { ProjectsWorkspace } from "@/features/projects/projects-workspace";
import { getProjectsOverview } from "@/features/projects/server/projects-service";
import { listExperiments } from "@/features/research/server/research-service";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string }>;
}) {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  const db = await getDb();
  const [overview, experiments] = await Promise.all([
    getProjectsOverview(db),
    listExperiments(db),
  ]);
  const today = formatIsoDateInZone(Date.now(), session.timeZone);

  return (
    <ProjectsWorkspace
      initialProjects={overview.projects}
      availableExperiments={experiments.map((e) => ({ id: e.id, title: e.title, state: e.state }))}
      timeZone={session.timeZone}
      today={today}
      initialProjectId={params.projectId ?? null}
    />
  );
}
