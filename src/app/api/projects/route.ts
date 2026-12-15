import { NextResponse } from "next/server";
import { createProject, listProjects } from "@/features/projects/server/projects-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";
import type { ProjectState } from "@/server/db/schema";

export async function GET() {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;
  const db = await getDb();
  const projects = await listProjects(db);
  return NextResponse.json({ projects }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown; summary?: unknown; state?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await createProject(db, {
    title: typeof body.title === "string" ? body.title : "",
    summary: typeof body.summary === "string" ? body.summary : null,
    state: typeof body.state === "string" ? (body.state as ProjectState) : undefined,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { project: result.project },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
