import { NextResponse } from "next/server";
import {
  assertSameOrigin,
  clearSessionCookie,
  PRIVATE_NO_STORE_HEADERS,
  requireOwnerSession,
} from "@/server/auth/guard";
import { changeOwnerPassword, updateOwnerTimeZone } from "@/server/auth/service";
import { getDb } from "@/server/db";

export async function GET() {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  return NextResponse.json(
    {
      timeZone: auth.owner.timeZone,
      sessionExpiresAt: auth.owner.sessionExpiresAt.toISOString(),
    },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
  );
}

export async function PATCH(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  let body: {
    timeZone?: unknown;
    currentPassphrase?: unknown;
    newPassphrase?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const db = await getDb();

  if (typeof body.currentPassphrase === "string" || typeof body.newPassphrase === "string") {
    const current = typeof body.currentPassphrase === "string" ? body.currentPassphrase : "";
    const next = typeof body.newPassphrase === "string" ? body.newPassphrase : "";
    const changed = await changeOwnerPassword(db, current, next);
    if (!changed.ok) {
      return NextResponse.json(
        { error: changed.error },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    const response = NextResponse.json(
      { ok: true, reauthRequired: true },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
    );
    clearSessionCookie(response);
    return response;
  }

  if (typeof body.timeZone === "string") {
    const updated = await updateOwnerTimeZone(db, body.timeZone.trim());
    if (!updated.ok) {
      return NextResponse.json(
        { error: updated.error },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, timeZone: updated.timeZone },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { error: "缺少可更新字段" },
    { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
  );
}
