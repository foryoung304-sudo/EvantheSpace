import { NextResponse } from "next/server";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getPrivateStorageDir } from "@/server/config";
import { getDb } from "@/server/db";
import { PrivateFileStore } from "@/server/storage/files";
import { buildPrivateFileResponse } from "@/server/storage/http-stream";

async function serveFile(
  request: Request,
  context: { params: Promise<{ id: string }> },
  method: "GET" | "HEAD",
) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const store = new PrivateFileStore(getPrivateStorageDir());
  const located = await store.locateReadyFile(db, id);
  if (!located) {
    return NextResponse.json(
      { error: "文件不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return buildPrivateFileResponse(request, located.file, located.filePath, method);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return serveFile(request, context, "GET");
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return serveFile(request, context, "HEAD");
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
  const store = new PrivateFileStore(getPrivateStorageDir());
  const result = await store.deleteFile(db, id);
  if (!result.deleted) {
    return NextResponse.json(
      { error: "文件不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { ok: true, physicalRemoved: result.physicalRemoved },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
