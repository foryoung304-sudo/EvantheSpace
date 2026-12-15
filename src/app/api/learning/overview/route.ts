import { NextResponse } from "next/server";
import { getLearningOverview } from "@/features/learning/server/learning-service";
import { PRIVATE_NO_STORE_HEADERS, requireOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET() {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const overview = await getLearningOverview(db);
  return NextResponse.json(
    { timeZone: auth.owner.timeZone, ...overview },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
