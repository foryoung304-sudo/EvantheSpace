import { NextResponse } from "next/server";
import { deletePaper, updatePaper } from "@/features/research/server/research-service";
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const db = await getDb();
  const result = await updatePaper(db, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    authors: body.authors === null ? null : typeof body.authors === "string" ? body.authors : undefined,
    publishedYear:
      body.publishedYear === null
        ? null
        : typeof body.publishedYear === "number" || typeof body.publishedYear === "string"
          ? body.publishedYear
          : undefined,
    doi: body.doi === null ? null : typeof body.doi === "string" ? body.doi : undefined,
    notes: body.notes === null ? null : typeof body.notes === "string" ? body.notes : undefined,
    expectedUpdatedAt: typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, latest: result.latest, existingPaper: result.existingPaper },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ paper: result.paper }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await deletePaper(db, id);
  if (!deleted) {
    return NextResponse.json(
      { error: "论文不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
