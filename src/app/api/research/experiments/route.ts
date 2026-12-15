import { NextResponse } from "next/server";
import { createExperiment, listExperiments } from "@/features/research/server/research-service";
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
  const experiments = await listExperiments(db);
  return NextResponse.json({ experiments }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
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

  const db = await getDb();
  const result = await createExperiment(db, {
    questionId: typeof body.questionId === "string" ? body.questionId : "",
    title: typeof body.title === "string" ? body.title : "",
    protocol: typeof body.protocol === "string" ? body.protocol : "",
    parameters:
      body.parameters === null || typeof body.parameters === "string" || typeof body.parameters === "object"
        ? (body.parameters as Record<string, unknown> | string | null)
        : null,
    datasetVersionIds: Array.isArray(body.datasetVersionIds)
      ? body.datasetVersionIds.filter((x): x is string => typeof x === "string")
      : [],
    modelVersionIds: Array.isArray(body.modelVersionIds)
      ? body.modelVersionIds.filter((x): x is string => typeof x === "string")
      : [],
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { experiment: result.experiment },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
