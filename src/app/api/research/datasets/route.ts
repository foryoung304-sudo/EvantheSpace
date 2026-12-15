import { NextResponse } from "next/server";
import { createDataset, listDatasets } from "@/features/research/server/research-service";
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
  const datasets = await listDatasets(db);
  return NextResponse.json({ datasets }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { name?: unknown; description?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await createDataset(db, {
    name: typeof body.name === "string" ? body.name : "",
    description: typeof body.description === "string" ? body.description : null,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { dataset: result.dataset },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
