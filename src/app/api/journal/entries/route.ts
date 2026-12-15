import { NextResponse } from "next/server";
import { createJournalEntry, listJournalEntries } from "@/features/journal/server/journal-service";
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";
import type { JournalKind } from "@/server/db/schema";

export async function GET(request: Request) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") as JournalKind | null;
  const localDate = url.searchParams.get("localDate") ?? undefined;

  const db = await getDb();
  const entries = await listJournalEntries(db, {
    kind: kind ?? undefined,
    localDate,
  });
  return NextResponse.json({ entries }, { headers: PRIVATE_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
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

  const db = await getDb();
  const result = await createJournalEntry(
    db,
    {
      kind: payload.kind,
      localDate: payload.localDate,
      body: payload.body,
      mood: payload.mood,
      musicTitle: payload.musicTitle,
      musicArtist: payload.musicArtist,
      unlockAt: payload.unlockAt,
      unlockLocalDate: payload.unlockLocalDate,
      unlockLocalTime: payload.unlockLocalTime,
    },
    { timeZone: auth.owner.timeZone },
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { entry: result.entry },
    { status: 201, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
