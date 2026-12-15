import { NextResponse } from "next/server";
import { deleteExperiment, updateExperiment } from "@/features/research/server/research-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";
import type { ExperimentState } from "@/server/db/schema";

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
  const result = await updateExperiment(db, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    protocol: typeof body.protocol === "string" ? body.protocol : undefined,
    parameters:
      body.parameters !== undefined
        ? (body.parameters as Record<string, unknown> | string | null)
        : undefined,
    datasetVersionIds: Array.isArray(body.datasetVersionIds)
      ? body.datasetVersionIds.filter((x): x is string => typeof x === "string")
      : undefined,
    modelVersionIds: Array.isArray(body.modelVersionIds)
      ? body.modelVersionIds.filter((x): x is string => typeof x === "string")
      : undefined,
    state: typeof body.state === "string" ? (body.state as ExperimentState) : undefined,
    result: body.result === null ? null : typeof body.result === "string" ? body.result : undefined,
    expectedUpdatedAt: typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, latest: result.latest },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { experiment: result.experiment },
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
  const deleted = await deleteExperiment(db, id);
  if (!deleted) {
    return NextResponse.json(
      { error: "实验不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
