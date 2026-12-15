import { redirect } from "next/navigation";
import { formatIsoDateInZone } from "@/features/home/server/types";
import { JournalWorkspace } from "@/features/journal/journal-workspace";
import { getJournalOverview } from "@/features/journal/server/journal-service";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function JournalPage() {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const db = await getDb();
  const overview = await getJournalOverview(db);
  const today = formatIsoDateInZone(Date.now(), session.timeZone);

  return (
    <JournalWorkspace
      initialOverview={overview}
      timeZone={session.timeZone}
      today={today}
    />
  );
}
