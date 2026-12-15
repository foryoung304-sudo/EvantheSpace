import { NextResponse } from "next/server";
import {
  deleteJournalEntry,
  getJournalEntry,
  updateJournalEntry,
} from "@/features/journal/server/journal-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getPrivateStorageDir } from "@/server/config";
import { getDb } from "@/server/db";
import { PrivateFileStore } from "@/server/storage/files";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = await getDb();
  const entry = await getJournalEntry(db, id);
  if (!entry) {
    return NextResponse.json(
      { error: "记录不存在" },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ entry }, { headers: PRIVATE_NO_STORE_HEADERS });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "请求体格式无效" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const db = await getDb();
  const result = await updateJournalEntry(db, id, {
    localDate: payload.localDate,
    body: payload.body,
    mood: payload.mood,
    musicTitle: payload.musicTitle,
    musicArtist: payload.musicArtist,
    expectedUpdatedAt: payload.expectedUpdatedAt,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, latest: result.latest },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ entry: result.entry }, { headers: PRIVATE_NO_STORE_HEADERS });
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
  const result = await deleteJournalEntry(db, id, store);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  return NextResponse.json({ ok: true }, { headers: PRIVATE_NO_STORE_HEADERS });
}
