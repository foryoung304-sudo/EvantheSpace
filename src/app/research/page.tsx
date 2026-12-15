import { redirect } from "next/navigation";
import { ResearchWorkspace } from "@/features/research/research-workspace";
import { getResearchOverview } from "@/features/research/server/research-service";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function ResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; paperId?: string; questionId?: string; experimentId?: string }>;
}) {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  const db = await getDb();
  const overview = await getResearchOverview(db);

  const initialTab =
    params.tab === "papers" ||
    params.tab === "questions" ||
    params.tab === "experiments" ||
    params.tab === "assets"
      ? params.tab
      : params.paperId
        ? "papers"
        : params.experimentId
          ? "experiments"
          : "questions";

  return (
    <ResearchWorkspace
      initialOverview={overview}
      timeZone={session.timeZone}
      initialTab={initialTab}
      initialPaperId={params.paperId ?? null}
      initialQuestionId={params.questionId ?? null}
      initialExperimentId={params.experimentId ?? null}
    />
  );
}
