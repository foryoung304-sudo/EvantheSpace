import { NextResponse } from "next/server";
import { createCapture, listCaptures } from "@/features/home/server/capture-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET(request: Request) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const archivedParam = url.searchParams.get("archived");
  const archived =
    archivedParam === "1" || archivedParam === "true"
      ? true
      : archivedParam === "0" || archivedParam === "false"
        ? false
        : undefined;

  const db = await getDb();
  const items = await listCaptures(db, { archived });
  return NextResponse.json({ captures: items }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { body?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await createCapture(db, { body: typeof body.body === "string" ? body.body : "" });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { capture: result.capture },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
