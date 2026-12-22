import { NextResponse } from "next/server";
import { formatIsoDateInZone } from "@/features/home/server/types";
import { commitLearningImport } from "@/features/learning/server/import-service";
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

  let body: {
    rawInput?: unknown;
    payload?: unknown;
    selectedOpIds?: unknown;
    expectedPlanHash?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const input = body.rawInput !== undefined ? body.rawInput : body.payload;
  const selectedOpIds = Array.isArray(body.selectedOpIds)
    ? body.selectedOpIds.filter((x): x is string => typeof x === "string")
    : [];
  const expectedPlanHash =
    typeof body.expectedPlanHash === "string" ? body.expectedPlanHash : "";

  const today = formatIsoDateInZone(Date.now(), auth.owner.timeZone);
  const db = await getDb();
  const result = await commitLearningImport(db, {
    rawInput: input,
    defaultDate: today,
    selectedOpIds,
    expectedPlanHash,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        issues: result.issues,
        latestPreview: result.latestPreview,
      },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { result: result.result },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
