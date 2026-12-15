import { NextResponse } from "next/server";
import { createFocusItem } from "@/features/home/server/focus-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { localDate?: unknown; title?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const localDate = typeof body.localDate === "string" ? body.localDate.trim() : "";
  const title = typeof body.title === "string" ? body.title : "";

  const db = await getDb();
  const result = await createFocusItem(db, { localDate, title });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json({ item: result.item }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
