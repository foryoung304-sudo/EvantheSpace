import { redirect } from "next/navigation";
import { HomeWorkspace } from "@/features/home/home-workspace";
import { listCaptures } from "@/features/home/server/capture-service";
import { listFocusByRange } from "@/features/home/server/focus-service";
import { listTimelineEvents } from "@/features/home/server/timeline-service";
import { formatIsoDateInZone, shiftIsoDate } from "@/features/home/server/types";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const today = formatIsoDateInZone(Date.now(), session.timeZone);
  const from = shiftIsoDate(today, -45);
  const to = shiftIsoDate(today, 45);

  const db = await getDb();
  const [focusItems, activeCaptures, archivedCaptures, recent] = await Promise.all([
    listFocusByRange(db, from, to),
    listCaptures(db, { archived: false }),
    listCaptures(db, { archived: true }),
    listTimelineEvents(db, { timeZone: session.timeZone, limit: 6 }),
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
      }}
    />
  );
}
