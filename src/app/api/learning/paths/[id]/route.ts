import { NextResponse } from "next/server";
import {
  deleteLearningPath,
  updateLearningPath,
} from "@/features/learning/server/learning-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown; goal?: unknown; expectedUpdatedAt?: unknown };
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
  const result = await updateLearningPath(db, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    goal: body.goal === null ? null : typeof body.goal === "string" ? body.goal : undefined,
    expectedUpdatedAt:
      typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, latest: result.latest },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ path: result.path }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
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
  const result = await deleteLearningPath(db, id);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, stepCount: result.stepCount },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
