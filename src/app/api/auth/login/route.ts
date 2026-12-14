import { NextResponse } from "next/server";
import {
  assertSameOrigin,
  attachSessionCookie,
  getClientSourceKey,
  PRIVATE_NO_STORE_HEADERS,
} from "@/server/auth/guard";
import { loginWithPassword } from "@/server/auth/service";
import { getDb } from "@/server/db";

export async function POST(request: Request) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 4096) {
    return NextResponse.json(
      { error: "请求体过大" },
      { status: 413, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  let body: { passphrase?: unknown };
  try {
    body = (await request.json()) as { passphrase?: unknown };
  } catch {
    return NextResponse.json(
      { error: "无效的请求格式" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const passphrase = typeof body.passphrase === "string" ? body.passphrase : "";
  try {
    const db = await getDb();
    const result = await loginWithPassword(db, passphrase, getClientSourceKey(request));
    if (!result.ok) {
      const headers: Record<string, string> = { ...PRIVATE_NO_STORE_HEADERS };
      if (result.retryAfterSeconds) {
        headers["Retry-After"] = String(result.retryAfterSeconds);
      }
      return NextResponse.json({ error: result.error }, { status: result.status, headers });
    }

    const response = NextResponse.json(
      { ok: true, timeZone: result.timeZone },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS },
    );
    attachSessionCookie(response, result.token);
    return response;
  } catch {
    return NextResponse.json(
      { error: "服务尚未初始化或数据库不可用" },
      { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
}
