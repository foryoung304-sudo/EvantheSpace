import { NextResponse } from "next/server";
import { listCaptures } from "@/features/home/server/capture-service";
import { listFocusByRange } from "@/features/home/server/focus-service";
import { listTimelineEvents } from "@/features/home/server/timeline-service";
import { formatIsoDateInZone, isValidIsoDate, shiftIsoDate } from "@/features/home/server/types";
import { PRIVATE_NO_STORE_HEADERS, requireOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET(request: Request) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const todayInZone = formatIsoDateInZone(Date.now(), auth.owner.timeZone);

  const fromParam = url.searchParams.get("from") ?? shiftIsoDate(todayInZone, -45);
  const toParam = url.searchParams.get("to") ?? shiftIsoDate(todayInZone, 45);
  if (!isValidIsoDate(fromParam) || !isValidIsoDate(toParam) || fromParam > toParam) {
    return NextResponse.json(
      { error: "无效的日期范围" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const [focusItems, activeCaptures, archivedCaptures, recent] = await Promise.all([
    listFocusByRange(db, fromParam, toParam),
    listCaptures(db, { archived: false }),
    listCaptures(db, { archived: true }),
    listTimelineEvents(db, { timeZone: auth.owner.timeZone, limit: 6 }),
  ]);

  return NextResponse.json(
    {
      timeZone: auth.owner.timeZone,
      today: todayInZone,
      focusItems,
      activeCaptures,
      archivedCaptures,
      recentEvents: recent.events,
    },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
