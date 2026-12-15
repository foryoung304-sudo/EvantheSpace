import { NextResponse } from "next/server";
import {
  deleteFocusItem,
  getFocusItem,
  updateFocusItem,
} from "@/features/home/server/focus-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const item = await getFocusItem(db, id);
  if (!item) {
    return NextResponse.json(
      { error: "关注条目不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ item }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: {
    title?: unknown;
    localDate?: unknown;
    done?: unknown;
    expectedUpdatedAt?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const db = await getDb();
  const result = await updateFocusItem(db, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    localDate: typeof body.localDate === "string" ? body.localDate.trim() : undefined,
    done: typeof body.done === "boolean" ? body.done : undefined,
    expectedUpdatedAt:
      typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, latest: result.latest },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json({ item: result.item }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await deleteFocusItem(db, id);
  if (!deleted) {
    return NextResponse.json(
      { error: "关注条目不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
