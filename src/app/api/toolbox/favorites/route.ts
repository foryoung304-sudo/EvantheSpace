import { NextResponse } from "next/server";
import { listToolFavorites, setToolFavorite } from "@/features/toolbox/server/favorites-service";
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
  const favorites = await listToolFavorites(db);
  return NextResponse.json({ favorites }, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}

export async function PUT(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: { toolKey?: unknown; favorited?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  if (typeof body.toolKey !== "string" || typeof body.favorited !== "boolean") {
    return NextResponse.json(
      { error: "缺少 toolKey 或 favorited 参数" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();
  const result = await setToolFavorite(db, body.toolKey.trim(), body.favorited);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { favorites: result.favorites },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
