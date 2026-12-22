import { NextResponse } from "next/server";
import { formatIsoDateInZone } from "@/features/home/server/types";
import { getLearningImportContext } from "@/features/learning/server/import-service";
import { PRIVATE_NO_STORE_HEADERS, requireOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET() {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const today = formatIsoDateInZone(Date.now(), auth.owner.timeZone);
  const db = await getDb();
  const data = await getLearningImportContext(db, today, auth.owner.timeZone);
  return NextResponse.json(data, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
