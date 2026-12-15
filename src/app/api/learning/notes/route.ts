import { NextResponse } from "next/server";
import { createNote, listNotes } from "@/features/learning/server/learning-service";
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
  const stepId = url.searchParams.get("stepId") ?? undefined;
  const includeBacklinks = url.searchParams.get("backlinks") === "1";

  const db = await getDb();
  const noteList = await listNotes(db, { stepId, includeBacklinks });
  return NextResponse.json({ notes: noteList }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown; body?: unknown; stepId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await createNote(db, {
    title: typeof body.title === "string" ? body.title : "",
    body: typeof body.body === "string" ? body.body : "",
    stepId: typeof body.stepId === "string" && body.stepId.trim() ? body.stepId.trim() : null,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ note: result.note }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
