import { NextResponse } from "next/server";
import { formatIsoDateInZone } from "@/features/home/server/types";
import { previewLearningImport } from "@/features/learning/server/import-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { rawInput?: unknown; payload?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const input = body.rawInput !== undefined ? body.rawInput : body.payload;
  const today = formatIsoDateInZone(Date.now(), auth.owner.timeZone);
  const db = await getDb();
  const result = await previewLearningImport(db, input, today);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, issues: result.issues },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { preview: result.preview },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
