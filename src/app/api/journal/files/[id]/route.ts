import { NextResponse } from "next/server";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getPrivateStorageDir } from "@/server/config";
import { getDb } from "@/server/db";
import { INLINE_PREVIEW_TYPES, PrivateFileStore } from "@/server/storage/files";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const store = new PrivateFileStore(getPrivateStorageDir());
  const loaded = await store.readReadyJournalFile(db, id);
  if (!loaded) {
    return NextResponse.json(
      { error: "文件不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const url = new URL(request.url);
  const wantInline =
    url.searchParams.get("inline") === "1" && INLINE_PREVIEW_TYPES.has(loaded.file.mediaType);
  const encodedName = encodeURIComponent(loaded.file.originalName);
  const disposition = wantInline
    ? `inline; filename*=UTF-8''${encodedName}`
    : `attachment; filename*=UTF-8''${encodedName}`;

  return new NextResponse(new Uint8Array(loaded.bytes), {
    status: 200,
    headers: {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": loaded.file.mediaType,
      "Content-Length": String(loaded.file.byteSize),
      "Content-Disposition": disposition,
      "X-Content-Type-Options": "nosniff",
    },
  });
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
  const result = await store.deleteJournalFile(db, id);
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
