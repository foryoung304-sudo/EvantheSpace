import { NextResponse } from "next/server";
import { createLearningPath, listLearningPaths } from "@/features/learning/server/learning-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET() {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const paths = await listLearningPaths(db);
  return NextResponse.json({ paths }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown; goal?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await createLearningPath(db, {
    title: typeof body.title === "string" ? body.title : "",
    goal: typeof body.goal === "string" ? body.goal : null,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ path: result.path }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
