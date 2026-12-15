import { NextResponse } from "next/server";
import {
  createItemLink,
  deleteItemLink,
  listHydratedItemLinks,
} from "@/features/home/server/timeline-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";

export async function GET(request: Request) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const itemId = url.searchParams.get("itemId") ?? "";
  if (!itemId) {
    return NextResponse.json(
      { error: "缺少 itemId 参数" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const links = await listHydratedItemLinks(db, itemId);
  return NextResponse.json(links, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { sourceId?: unknown; targetId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const sourceId = typeof body.sourceId === "string" ? body.sourceId.trim() : "";
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";

  const db = await getDb();
  const result = await createItemLink(db, sourceId, targetId);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const links = await listHydratedItemLinks(db, sourceId);
  return NextResponse.json({ ok: true, ...links }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function DELETE(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const sourceId = url.searchParams.get("sourceId") ?? "";
  const targetId = url.searchParams.get("targetId") ?? "";

  const db = await getDb();
  await deleteItemLink(db, sourceId, targetId);
  const links = await listHydratedItemLinks(db, sourceId);
  return NextResponse.json({ ok: true, ...links }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
