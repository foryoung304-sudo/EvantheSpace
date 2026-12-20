import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Unauthenticated minimal liveness/readiness probe for Docker, Tailscale, and GCP Cloud Run.
 * Never exposes owner metadata, connection strings, or stack traces.
 */
export async function GET() {
  try {
    const db = await getDb();
    await db.execute(sql`SELECT 1`);
    return NextResponse.json({ ok: true, db: "ok" }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { ok: false, db: "unavailable" },
      { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
}
