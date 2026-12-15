import { NextResponse } from "next/server";
import { createPaper, listPapers } from "@/features/research/server/research-service";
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
  const papers = await listPapers(db);
  return NextResponse.json({ papers }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: {
    title?: unknown;
    authors?: unknown;
    publishedYear?: unknown;
    doi?: unknown;
    notes?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await createPaper(db, {
    title: typeof body.title === "string" ? body.title : "",
    authors: typeof body.authors === "string" ? body.authors : null,
    publishedYear:
      typeof body.publishedYear === "number" || typeof body.publishedYear === "string"
        ? body.publishedYear
        : null,
    doi: typeof body.doi === "string" ? body.doi : null,
    notes: typeof body.notes === "string" ? body.notes : null,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, existingPaper: result.existingPaper },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ paper: result.paper }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
