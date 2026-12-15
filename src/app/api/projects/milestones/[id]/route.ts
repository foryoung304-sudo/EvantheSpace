import { NextResponse } from "next/server";
import { deleteMilestone, updateMilestone } from "@/features/projects/server/projects-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown; dueDate?: unknown; done?: unknown };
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
  const result = await updateMilestone(db, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    dueDate: body.dueDate === null ? null : typeof body.dueDate === "string" ? body.dueDate : undefined,
    done: typeof body.done === "boolean" ? body.done : undefined,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { milestone: result.milestone },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await deleteMilestone(db, id);
  if (!deleted) {
    return NextResponse.json(
      { error: "里程碑不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
