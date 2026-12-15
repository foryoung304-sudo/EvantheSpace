import { NextResponse } from "next/server";
import { searchHomeItems } from "@/features/home/server/timeline-service";
import { PRIVATE_NO_STORE_HEADERS, requireOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET(request: Request) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";

  const db = await getDb();
  const matches = await searchHomeItems(db, q, auth.owner.timeZone);
  return NextResponse.json({ matches }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
