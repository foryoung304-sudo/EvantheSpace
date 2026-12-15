import { NextResponse } from "next/server";
import {
  deleteNote,
  getNoteWithBacklinks,
  updateNote,
} from "@/features/learning/server/learning-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const note = await getNoteWithBacklinks(db, id);
  if (!note) {
    return NextResponse.json(
      { error: "知识笔记不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ note }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown; body?: unknown; stepId?: unknown; expectedUpdatedAt?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const db = await getDb();
  const result = await updateNote(db, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    body: typeof body.body === "string" ? body.body : undefined,
    stepId:
      body.stepId === null
        ? null
        : typeof body.stepId === "string"
          ? body.stepId.trim() || null
          : undefined,
    expectedUpdatedAt:
      typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, latest: result.latest },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ note: result.note }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await deleteNote(db, id);
  if (!deleted) {
    return NextResponse.json(
      { error: "知识笔记不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
