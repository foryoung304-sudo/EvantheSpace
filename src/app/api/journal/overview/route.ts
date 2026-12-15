import { NextResponse } from "next/server";
import { getJournalOverview } from "@/features/journal/server/journal-service";
import { PRIVATE_NO_STORE_HEADERS, requireOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET() {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const overview = await getJournalOverview(db);
  return NextResponse.json(overview, { headers: PRIVATE_NO_STORE_HEADERS });
}
