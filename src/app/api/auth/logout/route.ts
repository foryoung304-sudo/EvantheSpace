import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  assertSameOrigin,
  clearSessionCookie,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/auth/guard";
import { logoutOwner } from "@/server/auth/service";
import { getSessionCookieName } from "@/server/config";
import { getDb } from "@/server/db";

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const cookieStore = await cookies();
  const token = cookieStore.get(getSessionCookieName())?.value;
  if (token) {
    try {
      const db = await getDb();
      await logoutOwner(db, token);
    } catch {
      // Still clear client cookie even if DB fails.
    }
  }

  const response = NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
  clearSessionCookie(response);
  return response;
}
