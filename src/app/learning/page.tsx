import { redirect } from "next/navigation";
import { formatIsoDateInZone } from "@/features/home/server/types";
import { LearningWorkspace } from "@/features/learning/learning-workspace";
import { getLearningOverview } from "@/features/learning/server/learning-service";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function LearningPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; pathId?: string; logId?: string; noteId?: string }>;
}) {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  const db = await getDb();
  const overview = await getLearningOverview(db);
  const today = formatIsoDateInZone(Date.now(), session.timeZone);

  const initialTab =
    params.tab === "logs" || params.tab === "notes" || params.tab === "paths"
      ? params.tab
      : params.noteId
        ? "notes"
        : params.logId
          ? "logs"
          : "paths";

  return (
    <LearningWorkspace
      initialOverview={overview}
      timeZone={session.timeZone}
      today={today}
      initialTab={initialTab}
      initialPathId={params.pathId ?? null}
      initialNoteId={params.noteId ?? null}
    />
  );
}
