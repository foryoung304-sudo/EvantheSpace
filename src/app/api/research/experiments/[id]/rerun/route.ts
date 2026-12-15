import { NextResponse } from "next/server";
import { rerunExperiment } from "@/features/research/server/research-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let title: string | undefined;
  try {
    const body = (await request.json()) as { title?: unknown };
    if (typeof body.title === "string") title = body.title;
  } catch {
    // Optional body
  }

  const { id } = await context.params;
  const db = await getDb();
  const result = await rerunExperiment(db, id, { title });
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
